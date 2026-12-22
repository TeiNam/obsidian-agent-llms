import { type App, TFile, TFolder } from "obsidian";

export type CoreFeature = "templates" | "daily-notes" | "zk-prefixer" | "attachments";
export type ProtectionSource =
  | { kind: "self" }
  | { kind: "core"; feature: CoreFeature }
  | { kind: "plugin"; name: string }
  | { kind: "plugin-name"; name: string }; // 플러그인 이름과 같은 최상위 폴더

export interface ProtectedPath {
  path: string;
  isFolder: boolean;
  source: ProtectionSource;
}

/** 경로를 NFC 로 찾아 볼트의 실제 경로를 돌려준다. 빈 경로(볼트 루트)는 null. */
export interface VaultPaths {
  folder(path: string): string | null;
  file(path: string): string | null;
  /** 같은 경로의 폴더나 파일이 있다. 대소문자는 가리지 않는다(adapter 가 그렇게 본다). */
  isTaken(path: string): boolean;
}

/** 이름 충돌 비교 키: NFC 로 맞추고 소문자로 낮춘다. Obsidian adapter 는 대소문자 무시로 대상을 찾는다. */
export function pathKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

export interface MatchedPath {
  path: string;
  isFolder: boolean;
}

export function vaultPathsOf(app: App): VaultPaths {
  const folders = new Map<string, string>();
  const files = new Map<string, string>();
  const takenKeys = new Set<string>();
  for (const entry of app.vault.getAllLoadedFiles()) {
    // 볼트 루트("/")는 어느 쪽에도 넣지 않는다
    if (entry.path === "/" || entry.path === "") continue;
    const key = entry.path.normalize("NFC");
    takenKeys.add(pathKey(entry.path));
    if (entry instanceof TFolder) folders.set(key, entry.path);
    else if (entry instanceof TFile) files.set(key, entry.path);
  }
  return {
    folder: (path) => folders.get(path.normalize("NFC")) ?? null,
    file: (path) => files.get(path.normalize("NFC")) ?? null,
    isTaken: (path) => takenKeys.has(pathKey(path)),
  };
}

export function isWithinFolder(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** 객체·배열을 깊이 훑어 문자열 값을 모은다. */
export function settingStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(settingStrings);
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(settingStrings);
  return [];
}

/** 키가 "Folder" 로 끝나는 문자열 값만 깊이 훑어 모은다. */
export function ownFolderSettings(settings: object): string[] {
  return entriesOf(settings).flatMap(([key, value]) => {
    if (typeof value === "string") return key.endsWith("Folder") ? [value] : [];
    if (value !== null && typeof value === "object") return ownFolderSettings(value);
    return [];
  });
}

/** 설정 값을 볼트 경로에 맞춘다: 값 그대로(폴더·파일), <값>.md, {{ 앞부분(폴더). */
export function matchSettingValue(raw: string, vault: VaultPaths): MatchedPath[] {
  const value = raw.normalize("NFC").trim().replace(/^\/+|\/+$/g, "");
  if (value === "") return [];
  const prefixEnd = value.indexOf("{{");
  const prefix = prefixEnd < 0 ? "" : value.slice(0, prefixEnd).replace(/\/+$/, "");
  const candidates: (MatchedPath | null)[] = [
    toMatch(vault.folder(value), true),
    toMatch(vault.file(value), false),
    toMatch(vault.file(`${value}.md`), false),
    prefix === "" ? null : toMatch(vault.folder(prefix), true),
  ];
  const found = candidates.filter((c): c is MatchedPath => c !== null);
  return found.filter((c, i) => found.findIndex((o) => o.path === c.path && o.isFolder === c.isFolder) === i);
}

function toMatch(path: string | null, isFolder: boolean): MatchedPath | null {
  return path === null ? null : { path, isFolder };
}

export interface ProtectionIndex {
  readonly entries: readonly ProtectedPath[];
  isLocked(path: string): boolean; // 보호 파일이거나 보호 폴더 자신·그 안
  containsProtected(folder: string): boolean; // isLocked(folder) 이거나 안에 보호 경로가 있다
}

export function buildProtectionIndex(
  entries: readonly ProtectedPath[],
  ignoredPaths: readonly string[]
): ProtectionIndex {
  const kept = entries.filter((entry) => !ignoredPaths.includes(entry.path));
  const lockedFiles = new Set(kept.filter((e) => !e.isFolder).map((e) => e.path));
  const lockedFolders = kept.filter((e) => e.isFolder).map((e) => e.path);
  const isLocked = (path: string): boolean =>
    lockedFiles.has(path) || lockedFolders.some((folder) => isWithinFolder(path, folder));
  return {
    entries: kept,
    isLocked,
    containsProtected: (folder) =>
      isLocked(folder) || kept.some((entry) => entry.path.startsWith(`${folder}/`)),
  };
}

export interface ProtectionDisplay {
  folders: { path: string; sources: ProtectionSource[] }[]; // 경로순, 같은 출처는 한 번
  files: { source: ProtectionSource; count: number }[]; // 출처마다 한 줄
}

const sourceKey = (source: ProtectionSource): string =>
  `${source.kind}:${"feature" in source ? source.feature : "name" in source ? source.name : ""}`;

export function protectionDisplay(index: ProtectionIndex): ProtectionDisplay {
  const folderSources = new Map<string, Map<string, ProtectionSource>>();
  const fileCounts = new Map<string, { source: ProtectionSource; count: number }>();
  for (const entry of index.entries) {
    const key = sourceKey(entry.source);
    if (entry.isFolder) {
      const sources = new Map(folderSources.get(entry.path) ?? []);
      sources.set(key, sources.get(key) ?? entry.source);
      folderSources.set(entry.path, sources);
    } else {
      const prev = fileCounts.get(key);
      fileCounts.set(key, { source: entry.source, count: (prev?.count ?? 0) + 1 });
    }
  }
  return {
    folders: [...folderSources.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, sources]) => ({ path, sources: [...sources.values()] })),
    files: [...fileCounts.values()],
  };
}

function entriesOf(value: object): [string, unknown][] {
  return Object.entries(value);
}

/** 같은 경로의 파일이나 폴더가 있다(NFC·소문자로 비교). NFC/NFD 나 대소문자로만 다른 이름은 같은 파일로 취급된다. */
export function isPathTaken(paths: VaultPaths, path: string): boolean {
  return paths.isTaken(path);
}
