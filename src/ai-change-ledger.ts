import { App, TAbstractFile, TFile, TFolder, arrayBufferToBase64, base64ToArrayBuffer, normalizePath } from "obsidian";
import { contentHash } from "./content-hash";
import type { Locale } from "./types";

/** 되돌리기 실패 문구. 되돌리기 Notice 로 사용자에게 보인다. */
export const AI_CHANGE_LEDGER_I18N = {
  en: { missingSnapshot: (path: string) => `The record has no saved content to restore: ${path}` },
  ko: { missingSnapshot: (path: string) => `되돌릴 내용이 기록에 없습니다: ${path}` },
  ja: { missingSnapshot: (path: string) => `元に戻す内容が記録にありません: ${path}` },
};

/** 기록에 내용이 없는 스냅샷. 문구는 언어를 아는 원장이 붙인다. */
class MissingSnapshotError extends Error {
  constructor(readonly path: string) {
    super(AI_CHANGE_LEDGER_I18N.en.missingSnapshot(path));
  }
}

export const AI_CHANGE_LEDGER_LIMIT = 20;
/**
 * 되돌리기용으로 미리 읽어 둘 파일 크기의 상한. 넘으면 기록 없이 작업만 한다.
 * 작업 전에는 무엇이 바뀔지 몰라 대상 전체를 메모리에 읽어 두어야 한다.
 */
export const AI_CHANGE_SNAPSHOT_MAX_BYTES = 20 * 1024 * 1024;

export type AiPathSnapshot =
  | { path: string; kind: "missing" }
  /** 비교는 hash 로 한다. data 는 되돌릴 때 내용을 다시 써야 하는 파일에만 있다. */
  | { path: string; kind: "file"; hash: string; data?: string }
  | { path: string; kind: "folder"; children: AiPathSnapshot[] };

type FileSnapshot = Extract<AiPathSnapshot, { kind: "file" }>;
type FolderSnapshot = Extract<AiPathSnapshot, { kind: "folder" }>;

/** 작업 중 일어난 이름 바꾸기. 거꾸로 바꿔 되돌리면 옵시디언이 다른 노트의 링크도 다시 고친다. */
export interface AiPathMove {
  from: string;
  to: string;
}

export interface AiChangeRecord {
  id: string;
  label: string;
  createdAt: number;
  before: AiPathSnapshot[];
  after: AiPathSnapshot[];
  moves: AiPathMove[];
}

export interface UndoResult {
  ok: boolean;
  reason?: "empty" | "conflict";
  record?: AiChangeRecord;
}

// 저장된 기록. 0.8 까지의 기록은 hash 없이 data 만 있고 moves 가 없다.
type StoredSnapshot =
  | { path: string; kind: "missing" }
  | { path: string; kind: "file"; hash?: string; data?: string }
  | { path: string; kind: "folder"; children: StoredSnapshot[] };

interface StoredRecord {
  id: string;
  label: string;
  createdAt: number;
  before: StoredSnapshot[];
  after: StoredSnapshot[];
  moves?: AiPathMove[];
}

function isSafeVaultPath(path: string): boolean {
  return (
    path !== "" &&
    !path.startsWith("/") &&
    !path.split("/").some((part) => part === ".." || part === "")
  );
}

const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === "string";

function isSnapshot(value: unknown, parent?: string): value is StoredSnapshot {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (typeof item.path !== "string" || !isSafeVaultPath(item.path)) return false;
  if (parent !== undefined && !item.path.startsWith(`${parent}/`)) return false;
  if (item.kind === "missing") return true;
  if (item.kind === "file") {
    return isOptionalString(item.hash) && isOptionalString(item.data) && (item.hash !== undefined || item.data !== undefined);
  }
  return (
    item.kind === "folder" &&
    Array.isArray(item.children) &&
    item.children.every((child) => isSnapshot(child, item.path as string))
  );
}

/** unknown 이 스냅샷 배열인지 확인한다(Array.isArray 만으로는 원소 타입이 any 로 남는다). */
function isSnapshotArray(value: unknown): value is StoredSnapshot[] {
  return Array.isArray(value) && value.every((item) => isSnapshot(item));
}

function isMove(value: unknown): value is AiPathMove {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.from === "string" && isSafeVaultPath(item.from) && typeof item.to === "string" && isSafeVaultPath(item.to);
}

function isRecord(value: unknown): value is StoredRecord {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.label !== "string" ||
    typeof item.createdAt !== "number" ||
    !isSnapshotArray(item.before) ||
    !isSnapshotArray(item.after) ||
    !(item.moves === undefined || (Array.isArray(item.moves) && item.moves.every(isMove)))
  ) {
    return false;
  }
  const beforePaths = item.before.map((snapshot) => snapshot.path).sort();
  const afterPaths = item.after.map((snapshot) => snapshot.path).sort();
  return JSON.stringify(beforePaths) === JSON.stringify(afterPaths);
}

/** 파일 내용 비교용 SHA-256(base64). 원장에는 내용 대신 이것을 남긴다. */
async function hashBytes(bytes: ArrayBuffer): Promise<string> {
  // WebCrypto 가 없는 환경에서는 느린 해시로 대신한다. 스냅샷이 실패하면 파일을 바꾸는 도구가 멈춘다.
  const subtle = window.crypto?.subtle;
  if (!subtle) return contentHash(arrayBufferToBase64(bytes));
  return arrayBufferToBase64(await subtle.digest("SHA-256", bytes));
}

async function withHash(snapshot: StoredSnapshot): Promise<AiPathSnapshot> {
  if (snapshot.kind === "missing") return snapshot;
  if (snapshot.kind === "folder") {
    return { ...snapshot, children: await Promise.all(snapshot.children.map(withHash)) };
  }
  const hash = snapshot.hash ?? (await hashBytes(base64ToArrayBuffer(snapshot.data ?? "")));
  return { ...snapshot, hash };
}

async function normalizeRecord(record: StoredRecord): Promise<AiChangeRecord> {
  const [before, after] = await Promise.all([
    Promise.all(record.before.map(withHash)),
    Promise.all(record.after.map(withHash)),
  ]);
  return { ...record, before, after, moves: record.moves ?? [] };
}

function uniqueRoots(paths: readonly string[]): string[] {
  const normalized = [...new Set(paths.map((path) => normalizePath(path.trim())))]
    .filter(isSafeVaultPath)
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  return normalized.filter(
    (path, index) =>
      !normalized.slice(0, index).some((parent) => path.startsWith(`${parent}/`))
  );
}

const isWithin = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`);

const parentPath = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** 경로 아래 파일 크기의 합. */
function sizeOf(target: TAbstractFile | null): number {
  if (target instanceof TFile) return target.stat.size;
  if (target instanceof TFolder) return target.children.reduce((sum, child) => sum + sizeOf(child), 0);
  return 0;
}

async function snapshotPath(app: App, path: string, shouldKeepData: boolean): Promise<AiPathSnapshot> {
  const target = app.vault.getAbstractFileByPath(path);
  if (target instanceof TFile) {
    const bytes = await app.vault.readBinary(target);
    const hash = await hashBytes(bytes);
    return shouldKeepData ? { path, kind: "file", hash, data: arrayBufferToBase64(bytes) } : { path, kind: "file", hash };
  }
  if (target instanceof TFolder) {
    const children = await Promise.all(
      [...target.children]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((child) => snapshotPath(app, child.path, shouldKeepData))
    );
    return { path, kind: "folder", children };
  }
  return { path, kind: "missing" };
}

function withoutData(snapshot: AiPathSnapshot): AiPathSnapshot {
  if (snapshot.kind === "file") return { path: snapshot.path, kind: "file", hash: snapshot.hash };
  if (snapshot.kind === "folder") return { ...snapshot, children: snapshot.children.map(withoutData) };
  return snapshot;
}

/** 기록이 바꾼 경로. 내용을 기록한 것은 after 경로, 이동만 한 것은 옮긴 뒤 경로다. */
export function changedPaths(record: AiChangeRecord): string[] {
  return record.after.length > 0 ? record.after.map((snapshot) => snapshot.path) : record.moves.map((move) => move.to);
}

function sameState(a: readonly AiPathSnapshot[], b: readonly AiPathSnapshot[]): boolean {
  return JSON.stringify(a.map(withoutData)) === JSON.stringify(b.map(withoutData));
}

/** 폴더 이름을 바꾸면 안의 파일마다 이벤트가 난다. 맨 위의 이름 바꾸기만 남긴다. */
function topLevelMoves(moves: readonly AiPathMove[]): AiPathMove[] {
  return moves.filter(
    (move) =>
      !moves.some(
        (other) =>
          other !== move &&
          move.from.startsWith(`${other.from}/`) &&
          move.to === other.to + move.from.slice(other.from.length)
      )
  );
}

/** 작업 전 path 에 있던 것이 작업 뒤에는 어디에 있는지. */
function movedPath(path: string, moves: readonly AiPathMove[]): string {
  return moves.reduce(
    (current, move) => (isWithin(current, move.from) ? move.to + current.slice(move.from.length) : current),
    path
  );
}

function fileHashes(snapshot: AiPathSnapshot): [string, string][] {
  if (snapshot.kind === "file") return [[snapshot.path, snapshot.hash]];
  if (snapshot.kind === "folder") return snapshot.children.flatMap(fileHashes);
  return [];
}

/** 되돌린 뒤에도 내용이 같을 파일(그대로이거나 이름만 바뀐 파일)은 내용을 남기지 않는다. */
function pruneUnneededData(
  before: readonly AiPathSnapshot[],
  after: readonly AiPathSnapshot[],
  moves: readonly AiPathMove[]
): AiPathSnapshot[] {
  const afterHashes = new Map(after.flatMap(fileHashes));
  const prune = (snapshot: AiPathSnapshot): AiPathSnapshot => {
    if (snapshot.kind === "folder") return { ...snapshot, children: snapshot.children.map(prune) };
    if (snapshot.kind === "file" && afterHashes.get(movedPath(snapshot.path, moves)) === snapshot.hash) {
      return withoutData(snapshot);
    }
    return snapshot;
  };
  return before.map(prune);
}

async function ensureFolder(app: App, path: string): Promise<void> {
  const parts = path.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current === "" ? part : `${current}/${part}`;
    if (!app.vault.getAbstractFileByPath(current)) await app.vault.createFolder(current);
  }
}

function savedContent(snapshot: FileSnapshot): ArrayBuffer {
  // 내용은 되돌린 뒤 달라질 파일에만 남긴다. 없는데 달라졌다면 기록 뒤 예상 밖의 변경이 있었다.
  if (snapshot.data === undefined) throw new MissingSnapshotError(snapshot.path);
  return base64ToArrayBuffer(snapshot.data);
}

/** 지금 상태를 snapshot 으로 되돌린다. 같은 경로의 파일은 내용만 바꿔 열린 탭과 링크를 지킨다. */
async function restore(app: App, snapshot: AiPathSnapshot): Promise<void> {
  const target = app.vault.getAbstractFileByPath(snapshot.path);
  if (snapshot.kind === "missing") {
    if (target) await app.fileManager.trashFile(target);
    return;
  }
  if (snapshot.kind === "file") return restoreFile(app, snapshot, target);
  return restoreFolder(app, snapshot, target);
}

async function restoreFile(app: App, snapshot: FileSnapshot, target: TAbstractFile | null): Promise<void> {
  if (target instanceof TFile) {
    if ((await hashBytes(await app.vault.readBinary(target))) === snapshot.hash) return;
    await app.vault.modifyBinary(target, savedContent(snapshot));
    return;
  }
  // 같은 경로에 폴더가 생겼으면 치우고 파일을 다시 만든다.
  if (target) await app.fileManager.trashFile(target);
  await ensureFolder(app, parentPath(snapshot.path));
  await app.vault.createBinary(snapshot.path, savedContent(snapshot));
}

async function restoreFolder(app: App, snapshot: FolderSnapshot, target: TAbstractFile | null): Promise<void> {
  if (target instanceof TFile) await app.fileManager.trashFile(target);
  if (!(target instanceof TFolder)) await ensureFolder(app, snapshot.path);
  for (const child of snapshot.children) await restore(app, child);

  // 작업이 폴더 안에 새로 만든 것은 치운다.
  const kept = new Set(snapshot.children.map((child) => child.path));
  const folder = app.vault.getAbstractFileByPath(snapshot.path);
  if (!(folder instanceof TFolder)) return;
  for (const child of [...folder.children]) {
    if (!kept.has(child.path)) await app.fileManager.trashFile(child);
  }
}

/**
 * AI가 수행한 파일 작업의 전후 스냅샷을 최근 20건만 보관한다.
 *
 * 되돌리기 전에 현재 상태가 기록된 after와 같은지 확인한다. 이후 사용자 편집이 있으면
 * 중단하여 오래된 스냅샷으로 덮어쓰지 않는다.
 */
export class AiChangeLedger {
  private records: AiChangeRecord[] = [];

  constructor(
    private app: App,
    private storagePath: string,
    private getLocale?: () => Locale,
  ) {}

  /** 스냅샷들을 되돌린다. 내용이 빠진 기록은 사용자 언어의 오류로 바꿔 던진다. */
  private async restoreAll(snapshots: readonly AiPathSnapshot[]): Promise<void> {
    try {
      for (const snapshot of snapshots) await restore(this.app, snapshot);
    } catch (error) {
      if (!(error instanceof MissingSnapshotError)) throw error;
      const t = AI_CHANGE_LEDGER_I18N[this.getLocale?.() ?? "en"];
      throw new Error(t.missingSnapshot(error.path), { cause: error });
    }
  }

  async load(): Promise<void> {
    try {
      if (!(await this.app.vault.adapter.exists(this.storagePath))) return;
      const parsed: unknown = JSON.parse(await this.app.vault.adapter.read(this.storagePath));
      const stored = Array.isArray(parsed) ? parsed.filter(isRecord).slice(-AI_CHANGE_LEDGER_LIMIT) : [];
      this.records = await Promise.all(stored.map(normalizeRecord));
    } catch (error) {
      console.error("AI 변경 원장 로드 실패:", error);
      this.records = [];
    }
  }

  list(): readonly AiChangeRecord[] {
    return [...this.records].reverse();
  }

  /**
   * @param isNoOp 결과가 "쓰기 전에 멈췄다"는 뜻이면 true. 그 결과는 기록하지 않는다 —
   *   실행 중 사용자가 같은 파일을 저장하면 전후가 달라져 사용자 편집이 AI 변경으로 남고,
   *   되돌리기가 그 편집을 지운다.
   */
  async run<T>(
    label: string,
    paths: readonly string[],
    action: () => Promise<T>,
    isNoOp?: (result: T) => boolean
  ): Promise<T> {
    const roots = uniqueRoots(paths);
    if (roots.length === 0) return action();
    const size = roots.reduce((sum, path) => sum + sizeOf(this.app.vault.getAbstractFileByPath(path)), 0);
    if (size > AI_CHANGE_SNAPSHOT_MAX_BYTES) {
      console.error(`AI 변경 원장: "${label}" 의 대상 파일이 커서 되돌리기 기록 없이 실행합니다.`);
      return action();
    }

    const before = await Promise.all(roots.map((path) => snapshotPath(this.app, path, true)));
    const moves = this.watchMoves(roots);
    let result: T;
    try {
      result = await action();
    } catch (error) {
      // 작업이 실패해도 부분 변경은 남을 수 있으므로 기록한 뒤 원래 예외를 올린다.
      await this.record(label, roots, before, moves.stop());
      throw error;
    }
    const observed = moves.stop();
    if (!isNoOp?.(result)) await this.record(label, roots, before, observed);
    return result;
  }

  /**
   * 이름 바꾸기만 기록한다. 내용을 읽지 않으므로 크기 제한이 없어 폴더째 옮겨도 되돌릴 수 있다.
   * 작업이 예외로 끝나도 그때까지의 이동은 기록하고 원래 예외를 올린다.
   */
  async runMoves<T>(label: string, paths: readonly string[], action: () => Promise<T>): Promise<T> {
    const roots = uniqueRoots(paths);
    if (roots.length === 0) return action();
    const watcher = this.watchMoves(roots);
    try {
      return await action();
    } finally {
      const moves = watcher.stop();
      if (moves.length > 0) await this.append(label, [], [], moves);
    }
  }

  /** 작업 중 roots 안에서 일어난 이름 바꾸기를 모은다. stop() 이 구독을 끊고 모은 것을 돌려준다. */
  private watchMoves(roots: readonly string[]): { stop: () => AiPathMove[] } {
    const inRoots = (path: string): boolean => roots.some((root) => isWithin(path, root));
    let moves: AiPathMove[] = [];
    const ref = this.app.vault.on("rename", (file, oldPath) => {
      if (inRoots(oldPath) && inRoots(file.path)) moves = [...moves, { from: oldPath, to: file.path }];
    });
    return {
      stop: () => {
        this.app.vault.offref(ref);
        return topLevelMoves(moves);
      },
    };
  }

  /**
   * 전후 스냅샷이 다르면 기록한다.
   *
   * 원장은 되돌리기용 보조 기록이라 여기서 난 오류는 로그만 남긴다. 던지면 이미 끝난 파일
   * 작업이 실패로 보고되고, 모델이 재시도해 같은 내용을 두 번 추가한다.
   */
  private async record(
    label: string,
    roots: readonly string[],
    before: AiPathSnapshot[],
    moves: AiPathMove[]
  ): Promise<void> {
    try {
      const after = await Promise.all(roots.map((path) => snapshotPath(this.app, path, false)));
      if (sameState(before, after)) return;
      await this.append(label, pruneUnneededData(before, after, moves), after, moves);
    } catch (error) {
      console.error("AI 변경 원장 기록 실패:", error);
    }
  }

  /** 기록 하나를 만들어 붙이고 저장한다. 오류는 로그만 남긴다. */
  private async append(
    label: string,
    before: AiPathSnapshot[],
    after: AiPathSnapshot[],
    moves: AiPathMove[]
  ): Promise<void> {
    try {
      const record: AiChangeRecord = {
        id: window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
        label,
        createdAt: Date.now(),
        before,
        after,
        moves,
      };
      this.records = [...this.records, record].slice(-AI_CHANGE_LEDGER_LIMIT);
      await this.persist();
    } catch (error) {
      console.error("AI 변경 원장 기록 실패:", error);
    }
  }

  /** 기록 뒤 사용자가 건드리지 않았는지. 이동만 한 기록은 옮긴 항목이 그 자리에 있고 원래 자리가 비었는지 본다. */
  private async isUndoable(record: AiChangeRecord): Promise<boolean> {
    if (record.before.length === 0 && record.after.length === 0) {
      const { vault } = this.app;
      // 되돌리기는 뒤 이동부터 하므로, 뒤 이동이 앞 이동의 to·from 을 바꿨을 수 있다.
      return record.moves.every((move, index) => {
        const later = record.moves.slice(index + 1);
        return (
          vault.getAbstractFileByPath(movedPath(move.to, later)) &&
          (!vault.getAbstractFileByPath(move.from) || later.some((next) => next.to === move.from))
        );
      });
    }
    const current = await Promise.all(record.after.map((item) => snapshotPath(this.app, item.path, false)));
    return sameState(current, record.after);
  }

  async undoLast(): Promise<UndoResult> {
    const record = this.records.at(-1);
    if (!record) return { ok: false, reason: "empty" };

    if (!(await this.isUndoable(record))) return { ok: false, reason: "conflict", record };

    // 이름 바꾸기부터 거꾸로 되돌린다. 지우고 새로 만들면 옮길 때 고쳐진 다른 노트의 링크가 깨진다.
    for (const move of [...record.moves].reverse()) {
      const target = this.app.vault.getAbstractFileByPath(move.to);
      if (!target) continue;
      await ensureFolder(this.app, parentPath(move.from));
      await this.app.fileManager.renameFile(target, move.from);
    }
    await this.restoreAll(record.before);

    this.records = this.records.slice(0, -1);
    await this.persist();
    return { ok: true, record };
  }

  /** 마지막 기록을 되돌리지 않고 뺀다. 충돌로 막힌 기록을 건너뛰고 그 이전 기록을 되돌릴 수 있게 한다. */
  async discardLast(): Promise<AiChangeRecord | null> {
    const record = this.records.at(-1);
    if (!record) return null;
    this.records = this.records.slice(0, -1);
    await this.persist();
    return record;
  }

  private async persist(): Promise<void> {
    await this.app.vault.adapter.write(this.storagePath, JSON.stringify(this.records));
  }
}
