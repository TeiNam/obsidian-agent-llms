// P.A.R.A 환경 설정 — 볼트 루트의 노트를 P.A.R.A 폴더로 정리하는 모듈
//
// 두 단계로 나눈다. planParaMoves 는 분류만 해서 이동을 제안하고 파일은 건드리지 않는다.
// applyParaMoves 는 사용자가 승인한 제안만 옮긴다. 예전에는 분류와 이동을 한 번에 해서
// 버튼 한 번에 하위 폴더 노트까지 옮겨지고 빈 폴더가 지워졌다.

import { TFile } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import { getErrorMessage } from "./error-utils";

/** P.A.R.A 폴더 정의 */
const PARA_FOLDERS = [
  "01. Projects",
  "02. Areas",
  "03. Resources",
  "04. Archives",
] as const;

/** LLM 분류 결과 타입 */
type ParaCategory = "projects" | "areas" | "resources" | "archives";

/** 허용 카테고리 목록 (응답 검증용) */
const PARA_CATEGORIES: readonly ParaCategory[] = [
  "projects",
  "areas",
  "resources",
  "archives",
] as const;

/**
 * 분류 응답 최대 토큰.
 * 카테고리 한 단어만 필요하지만, 추론 모델은 사고 토큰을 함께 소비하므로
 * 20토큰으로는 응답이 잘려 분류가 실패한다. 여유를 둔다.
 */
const CLASSIFY_MAX_TOKENS = 256;

/**
 * 한 번의 P.A.R.A 정리에서 허용하는 최대 LLM 분류 호출 수.
 * 노트당 1회 호출이므로 상한이 없으면 대형 볼트에서 비용이 폭증한다.
 * 초과분은 건너뛰고 사용자에게 알려 다시 실행하도록 안내한다.
 */
export const PARA_MAX_CLASSIFICATIONS = 200;

/**
 * 호출이 연속으로 예외를 던지는 것을 허용하는 횟수.
 * 자격증명 오류·네트워크 단절이면 남은 파일도 전부 실패하므로, 상한까지 호출을
 * 소진하지 말고 즉시 중단해 비용과 시간을 아낀다.
 *
 * 주의: "형식 불일치(분류 불가)"는 여기에 세지 않는다. 특정 노트가 항상 분류
 * 불가여도 그건 그 노트의 문제이므로, 중단하면 정렬상 뒤에 있는 정상 노트가
 * 매 실행마다 처리되지 않는다(굶주림).
 */
const MAX_CONSECUTIVE_ERRORS = 10;

/** 노트 하나의 이동 제안. 경로는 볼트 기준이다. */
export interface ParaProposal {
  from: string;
  to: string;
}

/** 분류 결과. 이 시점에는 파일이 하나도 바뀌지 않았다. */
export interface ParaPlan {
  proposals: ParaProposal[];
  /** 대상 폴더에 같은 이름이 있어 제안하지 못한 노트 */
  skipped: string[];
  errors: string[];
}

/** 승인한 제안을 반영한 결과 */
export interface ParaApplyResult {
  moved: ParaProposal[];
  /** 검토하는 사이 원본이 사라졌거나 대상 이름이 생겨 옮기지 않은 노트 */
  skipped: string[];
}

/**
 * P.A.R.A 폴더 4개 중 없는 것을 볼트 루트에 만든다.
 *
 * @returns 새로 만든 폴더 경로
 */
export async function ensureParaFolders(app: App): Promise<string[]> {
  const created: string[] = [];
  for (const folder of PARA_FOLDERS) {
    const existing = app.vault.getAbstractFileByPath(folder);
    if (!existing) {
      await app.vault.createFolder(folder);
      created.push(folder);
    }
  }
  return created;
}

/**
 * 볼트 루트에 바로 있는 노트 목록.
 * 하위 폴더의 노트는 사용자가 이미 정리해 둔 것이라 대상에서 뺀다. P.A.R.A 폴더 안의
 * 노트와 설정 폴더도 루트가 아니므로 자연히 빠진다.
 */
export function listRootNotes(app: App): TFile[] {
  return app.vault.getMarkdownFiles().filter((file) => !file.path.includes("/"));
}

/**
 * LLM 응답에서 P.A.R.A 카테고리를 추출한다 — 순수 함수.
 *
 * 프롬프트는 카테고리 한 단어만 요구하지만, 추론 모델은 서두나 설명을 붙이는 경우가
 * 있어 마지막 줄을 우선 확인한다. 단순 `includes` 매칭은 위험하다 —
 * "cannot choose projects, areas, resources, or archives" 같은 **실패 응답**도
 * 첫 카테고리로 오판해 노트를 임의 폴더로 옮기기 때문이다.
 * 따라서 카테고리 단어가 단독(또는 최소한의 구두점과 함께) 등장할 때만 인정한다.
 *
 * @returns 판별된 카테고리, 판별 불가 시 null(호출부가 건너뛴다)
 */
export function parseCategory(responseText: string): ParaCategory | null {
  const text = String(responseText ?? "").toLowerCase();
  // 마지막 비어있지 않은 줄을 최종 답으로 본다(사고 과정 뒤 결론을 쓰는 패턴 대응).
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // 뒤에서부터 훑되, 실제 내용이 있는 첫 줄에서 판정을 끝낸다. 계속 거슬러 올라가면
  // "projects\nCorrection: I cannot classify this note." 처럼 마지막에 철회한 응답에서
  // 앞선 후보를 채택해 노트를 잘못 옮긴다. 구분선(`---`)처럼 글자가 없는 줄만 건너뛴다.
  for (let i = lines.length - 1; i >= 0; i--) {
    // 구두점·따옴표·마크다운 강조를 제거한 순수 토큰만 남긴다.
    const token = lines[i].replace(/[^a-z]/g, "");
    if (token === "") continue;
    return PARA_CATEGORIES.find((c) => c === token) ?? null;
  }

  // 어느 줄도 단독 카테고리가 아니면 분류 실패로 본다.
  return null;
}

/**
 * LLM을 사용하여 노트를 P.A.R.A 카테고리로 분류.
 *
 * @returns 카테고리, 응답을 카테고리로 판별할 수 없으면 null
 * @throws 백엔드 호출이 실패하면 그대로 전파한다(호출부가 중단 여부를 판단)
 */
async function classifyNote(
  plugin: GeminiAssistantPlugin,
  title: string,
  excerpt: string
): Promise<ParaCategory | null> {
  const systemPrompt = `You are a note classifier. Classify the given note into exactly one P.A.R.A category.

P.A.R.A categories:
- projects: Active tasks or initiatives with a clear goal and deadline. Work-in-progress items.
- areas: Ongoing responsibilities or standards to maintain over time (health, finances, career, etc.)
- resources: Topics of interest, reference materials, useful information for future use.
- archives: Completed projects, inactive items, or anything no longer actively relevant.

Respond with ONLY one word: projects, areas, resources, or archives. No explanation.`;

  const prompt = `Title: ${title}\nContent preview: ${excerpt.slice(0, 500)}`;

  // 호출 예외는 삼키지 않고 그대로 던진다. 호출부가 "백엔드 장애(예외)"와
  // "응답 형식 불일치(null)"를 구분해야 한다 — 전자는 남은 파일도 전부 실패하므로
  // 중단이 맞고, 후자는 그 노트만의 문제이므로 계속 진행해야 한다.
  const result = await plugin.aiClient.converseLight(prompt, systemPrompt, CLASSIFY_MAX_TOKENS);
  return parseCategory(result.text);
}

/** 카테고리 → 폴더 매핑 */
const CATEGORY_FOLDER: Record<ParaCategory, string> = {
  projects: "01. Projects",
  areas: "02. Areas",
  resources: "03. Resources",
  archives: "04. Archives",
};

/** 분류 결과에 적는 오류 문구. 검토 창에 그대로 보이므로 사용자 언어로 받는다. */
export interface ParaPlanText {
  paraPlanUnclassified: (path: string) => string;
  paraPlanBackendFailed: (count: number) => string;
  paraPlanCancelled: (deferred: number) => string;
  paraPlanBudgetReached: (limit: number, deferred: number) => string;
}

/**
 * 볼트 루트의 노트를 LLM으로 분류해 이동을 제안한다. 파일은 바꾸지 않는다.
 *
 * LLM "호출 수"에 상한을 둔다(파일 수가 아니다). 호출 없이 건너뛴 파일이 상한을
 * 차지하면, 재실행할 때마다 같은 파일들이 앞자리를 차지해 나머지가 영구히 처리되지
 * 않는다(굶주림).
 *
 * shortcut: 승인하지 않은 노트는 루트에 남아 다음 실행에서 다시 분류된다. 루트 노트가
 * 상한(200)보다 많고 대부분을 거절하면 뒤쪽 노트까지 닿지 않는다. 그런 볼트가 흔해지면
 * 거절한 노트를 기억해 뒤로 미룬다.
 *
 * @param signal 중단되면 남은 노트는 분류하지 않는다(모달을 닫았을 때)
 */
export async function planParaMoves(
  app: App,
  plugin: GeminiAssistantPlugin,
  text: ParaPlanText,
  onProgress?: (current: number, total: number, fileName: string) => void,
  signal?: AbortSignal
): Promise<ParaPlan> {
  const plan: ParaPlan = { proposals: [], skipped: [], errors: [] };
  const rootFiles = listRootNotes(app);

  let calls = 0;
  let consecutiveErrors = 0;
  let deferred = 0;
  let aborted = false;

  for (let i = 0; i < rootFiles.length; i++) {
    const file = rootFiles[i];

    if (calls >= PARA_MAX_CLASSIFICATIONS || aborted || signal?.aborted) {
      deferred++;
      continue;
    }

    // 네 폴더 모두에 같은 이름이 있으면 어떤 분류가 나와도 옮길 수 없다.
    // 이런 파일에 호출을 쓰면 매 실행마다 예산만 소진한다. 호출 전에 걸러낸다.
    if (isUnmovable(app, file.name)) {
      plan.skipped.push(file.path);
      continue;
    }

    onProgress?.(i + 1, rootFiles.length, file.name);
    calls++;

    try {
      const proposal = await proposeMove(app, plugin, file, text);
      if ("error" in proposal) plan.errors.push(proposal.error);
      else if ("skipped" in proposal) plan.skipped.push(proposal.skipped);
      else plan.proposals.push(proposal);
    } catch (e: unknown) {
      // 예외는 백엔드 장애 신호로 본다(자격증명·네트워크·쓰로틀링).
      consecutiveErrors++;
      plan.errors.push(`${file.path}: ${getErrorMessage(e)}`);
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        aborted = true;
        plan.errors.push(text.paraPlanBackendFailed(MAX_CONSECUTIVE_ERRORS));
      }
      continue;
    }
    consecutiveErrors = 0;
  }

  // 처리하지 못한 파일을 알린다(조용한 누락 방지).
  if (deferred > 0) {
    plan.errors.push(
      aborted || signal?.aborted
        ? text.paraPlanCancelled(deferred)
        : text.paraPlanBudgetReached(PARA_MAX_CLASSIFICATIONS, deferred)
    );
  }

  return plan;
}

/**
 * 노트 하나를 분류해 이동 제안을 만든다.
 *
 * @throws 백엔드 호출이 실패하면 그대로 전파한다(호출부가 중단 여부를 판단)
 */
async function proposeMove(
  app: App,
  plugin: GeminiAssistantPlugin,
  file: TFile,
  text: ParaPlanText
): Promise<ParaProposal | { error: string } | { skipped: string }> {
  const content = await app.vault.cachedRead(file);
  const category = await classifyNote(plugin, file.basename, content.slice(0, 1000));
  // 분류 실패(형식 불일치)는 제안하지 않는다. 과거에는 무조건 resources로 옮겨
  // 사용자 폴더 구조를 임의로 바꿨다. "이름 중복으로 건너뜀"과 구분해 오류로 보고한다.
  if (category === null) return { error: text.paraPlanUnclassified(file.path) };

  const to = `${CATEGORY_FOLDER[category]}/${file.name}`;
  if (app.vault.getAbstractFileByPath(to)) return { skipped: file.path };
  return { from: file.path, to };
}

/**
 * 승인한 제안만 옮긴다.
 *
 * 분류와 승인 사이에 시간이 흐르므로 옮기기 직전에 다시 확인한다. 원본이 사라졌거나
 * 대상에 같은 이름이 생겼으면 건너뛴다. 링크는 fileManager.renameFile 이 사용자 설정에
 * 따라 고친다.
 */
export async function applyParaMoves(
  app: App,
  proposals: readonly ParaProposal[]
): Promise<ParaApplyResult> {
  // 검토하는 동안 사용자가 폴더를 지웠을 수 있다.
  await ensureParaFolders(app);

  const moved: ParaProposal[] = [];
  const skipped: string[] = [];
  for (const proposal of proposals) {
    const file = app.vault.getAbstractFileByPath(proposal.from);
    if (!(file instanceof TFile) || app.vault.getAbstractFileByPath(proposal.to)) {
      skipped.push(proposal.from);
      continue;
    }
    await app.fileManager.renameFile(file, proposal.to);
    moved.push(proposal);
  }
  return { moved, skipped };
}

/**
 * 파일 이름이 네 P.A.R.A 폴더 모두에서 이미 사용 중인지 확인한다.
 * 그렇다면 어떤 분류 결과가 나와도 이동 대상이 충돌하므로 LLM 호출이 낭비다.
 */
function isUnmovable(app: App, fileName: string): boolean {
  // truthy 검사를 쓴다. `!== null`로 비교하면 undefined를 반환하는 구현에서
  // 모든 파일이 "충돌"로 판정되어 아무것도 정리되지 않는다.
  return PARA_FOLDERS.every((folder) => Boolean(app.vault.getAbstractFileByPath(`${folder}/${fileName}`)));
}
