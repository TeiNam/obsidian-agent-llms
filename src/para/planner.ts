// ============================================
// P.A.R.A 재배치 계획 — 폴더 → 자리 없는 노트 → 의심 노트
// ============================================
// 항목마다 LLM 을 한 번 부른다. 파일은 건드리지 않고, 사용자가 승인할 계획만 만든다.

import type { App, TFile } from "obsidian";
import { isAbortError, throwIfAborted } from "../abort-utils";
import { getErrorMessage } from "../error-utils";
import type { GeminiAssistantSettings, IAiClient, VaultIndexEntry } from "../types";
import type { ParaMoveProposal } from "./apply";
import { type FolderItem, type ParaScope, topLevelFolderItems, unplacedNotes } from "./candidates";
import {
  askJudge,
  categoryOptions,
  folderPrompt,
  groupOptions,
  type JudgeOption,
  type JudgeReply,
  noteExcerpt,
  notePrompt,
  rootOptions,
} from "./judge";
import { buildNeighborPool, findSuspects, neighborCandidates, noteVectorFor, type NeighborPool, type Suspect } from "./neighbors";
import { isPathTaken, isWithinFolder, pathKey, protectionDisplay, type ProtectionDisplay, type VaultPaths, vaultPathsOf } from "./protection";
import { type ProtectionScan, scanProtectedPaths } from "./protection-scan";
import {
  detectParaRoots,
  type DuplicateRoot,
  listTopLevelFolders,
  missingRootNames,
  PLACEMENT_CATEGORIES,
  type ParaCategory,
  type ParaRoots,
} from "./roots";

/** 실행당 LLM 호출 상한 */
export const PARA_MAX_CLASSIFICATIONS = 200;
/** 이만큼 연속으로 예외가 나면 멈춘다 */
export const MAX_CONSECUTIVE_ERRORS = 10;

export interface ParaHost {
  app: App;
  settings: GeminiAssistantSettings;
  manifest: { id: string };
  indexer: { getEntries(): VaultIndexEntry[] };
  aiClient: Pick<IAiClient, "converseLight">;
}

export type ParaPhase = "neighbors" | "folders" | "notes";
export interface ParaProgress {
  phase: ParaPhase;
  done: number;
  total: number;
}
export interface ParaSkipCounts {
  noVector: number;
  smallGroup: number;
  nameTaken: number;
  llmFailed: number;
  overLimit: number;
}
export interface ParaRunPlan {
  proposals: ParaMoveProposal[]; // 폴더 → 자리 없는 노트 → 의심 노트(표 많은 순) 순서
  missingRoots: string[];
  protection: ProtectionDisplay;
  unreadablePlugins: number;
  skipped: ParaSkipCounts;
  kept: number;
  backendStop: { unchecked: number } | null;
  errors: string[]; // "<경로>: <오류 문구>"
}
export type ParaRunResult =
  | { kind: "duplicate-roots"; duplicates: DuplicateRoot[] }
  | { kind: "plan"; plan: ParaRunPlan };

interface ParaRunOptions {
  signal: AbortSignal;
  onProgress?: (progress: ParaProgress) => void;
}

/** 판단할 항목 하나. 본문은 묻기 직전에 읽는다. */
interface JudgeItem {
  phase: "folders" | "notes";
  kind: "folder" | "note";
  from: string;
  name: string;
  /** 묻기 직전에 본문을 읽고 고를 값을 정한다. 판단하는 항목만 비용을 낸다. */
  prepare(): Promise<{ prompt: string; options: JudgeOption[] }>;
}

interface RunState {
  proposals: readonly ParaMoveProposal[];
  targets: readonly string[]; // 이번 실행에서 제안한 대상(NFC·소문자)
  errors: readonly string[];
  nameTaken: number;
  llmFailed: number;
  overLimit: number;
  kept: number;
  calls: number;
  consecutiveErrors: number;
  backendStop: { unchecked: number } | null;
}

const INITIAL_STATE: RunState = {
  proposals: [],
  targets: [],
  errors: [],
  nameTaken: 0,
  llmFailed: 0,
  overLimit: 0,
  kept: 0,
  calls: 0,
  consecutiveErrors: 0,
  backendStop: null,
};

type Outcome = { kind: "reply"; reply: JudgeReply } | { kind: "error"; message: string };

function folderItem(folder: FolderItem, roots: ParaRoots): JudgeItem {
  return {
    phase: "folders",
    kind: "folder",
    from: folder.path,
    name: folder.name,
    prepare: async () => {
      const options = categoryOptions(roots);
      return { prompt: folderPrompt(folder, options), options };
    },
  };
}

function noteItem(app: App, file: TFile, optionsOf: () => JudgeOption[]): JudgeItem {
  return {
    phase: "notes",
    kind: "note",
    from: file.path,
    name: file.name,
    prepare: async () => {
      const excerpt = noteExcerpt(await app.vault.cachedRead(file));
      const options = optionsOf();
      return { prompt: notePrompt({ path: file.path, title: file.basename, excerpt }, options), options };
    },
  };
}

/** 노트가 P·A·R 루트 바로 안에 있을 때의 그 분류 */
function ownRootOf(path: string, roots: ParaRoots): ParaCategory | undefined {
  const slash = path.lastIndexOf("/");
  const parent = slash < 0 ? "" : path.slice(0, slash);
  return PLACEMENT_CATEGORIES.find((category) => roots[category] === parent);
}

interface Plannable {
  roots: ParaRoots;
  pool: NeighborPool;
  entries: ReadonlyMap<string, VaultIndexEntry>;
  isCandidateGroup(group: string): boolean;
}

// shortcut: 이웃 계산은 노트 하나에 풀 전체를 훑는다(O(N·d)). 판단하는 항목만 LLM 호출 사이에서 치르므로
//           화면이 멈추지 않는다. 풀이 아주 커져 한 번이 느려지면 근사 이웃 색인으로 바꾼다.
function unplacedOptions(file: TFile, ctx: Plannable): JudgeOption[] {
  const own = ownRootOf(file.path, ctx.roots);
  const vector = noteVectorFor(ctx.entries.get(file.path), ctx.pool.dimension);
  if (vector === null || ctx.pool.notes.length === 0) return categoryOptions(ctx.roots, own);
  const groups = neighborCandidates(vector, ctx.pool, (group) => ctx.isCandidateGroup(group));
  return [...groupOptions(groups), ...rootOptions(ctx.roots, own)];
}

/** 한 항목을 묻는다. 읽기·호출 실패는 결과로 돌려주고, 중지만 던진다. */
async function judgeItem(host: ParaHost, item: JudgeItem, signal: AbortSignal): Promise<Outcome> {
  try {
    const { prompt, options } = await item.prepare();
    // 노트를 읽는 동안 중지됐으면 본문을 보내지 않는다
    throwIfAborted(signal);
    // 백엔드를 바꾸면 aiClient 가 다시 할당되므로 호출할 때 읽는다
    const reply = await askJudge(host.aiClient, prompt, options, host.settings.language);
    return { kind: "reply", reply };
  } catch (error) {
    // 중지와 겹친 다른 오류도 중지로 끝낸다
    throwIfAborted(signal);
    if (isAbortError(error)) throw error;
    return { kind: "error", message: getErrorMessage(error) };
  }
}

/** 판단 결과를 새 상태로 합친다. */
function mergeOutcome(state: RunState, item: JudgeItem, outcome: Outcome, paths: VaultPaths): RunState {
  const called = { ...state, calls: state.calls + 1 };
  if (outcome.kind === "error") {
    return {
      ...called,
      llmFailed: state.llmFailed + 1,
      consecutiveErrors: state.consecutiveErrors + 1,
      errors: [...state.errors, `${item.from}: ${outcome.message}`],
    };
  }
  const answered = { ...called, consecutiveErrors: 0 };
  const { reply } = outcome;
  if (reply.kind === "keep") return { ...answered, kept: state.kept + 1 };
  if (reply.kind === "invalid") return { ...answered, llmFailed: state.llmFailed + 1 };
  const to = `${reply.option.folder}/${item.name}`;
  const key = pathKey(to);
  if (isPathTaken(paths, to) || state.targets.includes(key)) return { ...answered, nameTaken: state.nameTaken + 1 };
  const proposal: ParaMoveProposal = { kind: item.kind, from: item.from, to, reason: reply.reason };
  return { ...answered, proposals: [...state.proposals, proposal], targets: [...state.targets, key] };
}

/** 세 목록이 호출 수와 오류 수를 함께 쓴다. */
async function judgeAll(host: ParaHost, items: readonly JudgeItem[], paths: VaultPaths, options: ParaRunOptions): Promise<RunState> {
  const { signal, onProgress } = options;
  const totals = { folders: 0, notes: 0 };
  for (const item of items) totals[item.phase] += 1;
  const done = { folders: 0, notes: 0 };
  let state = INITIAL_STATE;
  for (const [index, item] of items.entries()) {
    throwIfAborted(signal);
    const remaining = items.length - index;
    if (state.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) return { ...state, backendStop: { unchecked: remaining } };
    if (state.calls >= PARA_MAX_CLASSIFICATIONS) return { ...state, overLimit: remaining };
    onProgress?.({ phase: item.phase, done: done[item.phase], total: totals[item.phase] });
    state = mergeOutcome(state, item, await judgeItem(host, item, signal), paths);
    done[item.phase] += 1;
  }
  throwIfAborted(signal);
  return state;
}

function buildJudgeItems(
  app: App,
  scope: ParaScope,
  suspects: readonly Suspect[],
  ctx: Plannable
): JudgeItem[] {
  const byPath = new Map(app.vault.getMarkdownFiles().map((file) => [file.path, file]));
  // 표가 많은 의심 노트부터, 같으면 코드 단위 경로순(기기마다 같은 순서)
  const topVotes = (suspect: Suspect): number => suspect.candidates[0]?.votes ?? 0;
  const suspectItems = [...suspects]
    .sort((a, b) => topVotes(b) - topVotes(a) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .flatMap((suspect) => {
      const file = byPath.get(suspect.path);
      return file ? [noteItem(app, file, () => groupOptions(suspect.candidates))] : [];
    });
  // shortcut: 한도(200)를 폴더와 자리 없는 노트가 먼저 쓴다. 이 둘만으로 200을 넘으면 뒤쪽이 매번 같은 곳에서 잘린다.
  //           판단한 항목을 기억해 다음 실행에서 이어 가는 방식은 그런 볼트가 실제로 나오면 도입한다.
  return [
    ...topLevelFolderItems(app, scope).map((folder) => folderItem(folder, ctx.roots)),
    ...unplacedNotes(app, scope).map((file) => noteItem(app, file, () => unplacedOptions(file, ctx))),
    ...suspectItems,
  ];
}

function toRunPlan(
  state: RunState,
  scan: ProtectionScan,
  pool: NeighborPool,
  smallGroup: number,
  roots: ParaRoots
): ParaRunPlan {
  return {
    proposals: [...state.proposals],
    missingRoots: missingRootNames(roots),
    protection: protectionDisplay(scan.index),
    unreadablePlugins: scan.unreadablePlugins,
    skipped: {
      noVector: pool.noVector,
      smallGroup,
      nameTaken: state.nameTaken,
      llmFailed: state.llmFailed,
      overLimit: state.overLimit,
    },
    kept: state.kept,
    backendStop: state.backendStop,
    errors: [...state.errors],
  };
}

export async function planParaReorganize(host: ParaHost, options: ParaRunOptions): Promise<ParaRunResult> {
  const { app } = host;
  const { signal, onProgress } = options;
  const detection = detectParaRoots(listTopLevelFolders(app).map((folder) => folder.name));
  if (!detection.ok) return { kind: "duplicate-roots", duplicates: detection.duplicates };
  const { roots } = detection;

  const scan = await scanProtectedPaths(app, { ownSettings: host.settings, selfPluginId: host.manifest.id, roots });
  const { index, newNoteFolder } = scan;
  const entries = host.indexer.getEntries();
  const pool = buildNeighborPool({
    notes: app.vault.getMarkdownFiles().map((file) => ({ path: file.path, title: file.basename })),
    entries,
    roots,
    isLocked: (path) => index.isLocked(path),
    newNoteFolder,
  });
  const isCandidateGroup = (group: string): boolean =>
    !index.isLocked(group) && (newNoteFolder === null || !isWithinFolder(group, newNoteFolder));

  const found = await findSuspects(pool, {
    isCandidateGroup,
    isLocked: (path) => index.isLocked(path),
    signal,
    onProgress: (done, total) => onProgress?.({ phase: "neighbors", done, total }),
  });
  // 마지막 진행 알림 중에 중지됐으면 findSuspects 가 정상 반환할 수 있다
  throwIfAborted(signal);

  const ctx: Plannable = { roots, pool, entries: new Map(entries.map((entry) => [entry.path, entry])), isCandidateGroup };
  const items = buildJudgeItems(app, { roots, protection: index, newNoteFolder }, found.suspects, ctx);
  const state = await judgeAll(host, items, vaultPathsOf(app), options);
  return { kind: "plan", plan: toRunPlan(state, scan, pool, found.smallGroup, roots) };
}
