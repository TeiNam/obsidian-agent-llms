// Obsidian 볼트 대역. 테스트에서 as any 로 App 자리에 넘긴다.
import { TFile, TFolder } from "obsidian";

export const FAKE_CONFIG_DIR = ".vault-config";

export interface FakeVaultInput {
  files?: string[]; // 볼트 상대 경로. 상위 폴더는 저절로 생긴다
  folders?: string[]; // 빈 폴더
  contents?: Record<string, string>; // cachedRead 결과
  mtimes?: Record<string, number>;
  config?: Record<string, string>; // configDir 상대 경로 → 파일 원문
  configDir?: string; // 기본 FAKE_CONFIG_DIR
}

interface FileEntry {
  content: string;
  mtime: number;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

function ancestorsOf(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

function isRootPath(path: string): boolean {
  return path === "" || path === "/";
}

export function makeFakeVault(input: FakeVaultInput = {}) {
  const configDir = input.configDir ?? FAKE_CONFIG_DIR;
  const files = new Map<string, FileEntry>();
  const folders = new Set<string>();
  const config = input.config ?? {};
  const renamed: { from: string; to: string }[] = [];
  const createdFolders: string[] = [];
  const readConfigPaths: string[] = [];

  const addFolder = (path: string) => {
    for (const a of ancestorsOf(`${path}/x`)) folders.add(a);
  };
  for (const path of input.files ?? []) {
    ancestorsOf(path).forEach((a) => folders.add(a));
    files.set(path, { content: input.contents?.[path] ?? "", mtime: input.mtimes?.[path] ?? 0 });
  }
  (input.folders ?? []).forEach(addFolder);

  // 설정 폴더 아래 항목(파일은 config 키, 폴더는 그 상위들)
  const configFolders = new Set<string>([configDir]);
  Object.keys(config).forEach((key) => ancestorsOf(`${configDir}/${key}`).forEach((a) => configFolders.add(a)));
  const configFiles = (): string[] => Object.keys(config).map((key) => `${configDir}/${key}`);

  const makeFile = (path: string): TFile => {
    const file = new TFile();
    const name = path.slice(path.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    file.path = path;
    (file as { name: string }).name = name;
    file.extension = dot < 0 ? "" : name.slice(dot + 1);
    file.basename = dot < 0 ? name : name.slice(0, dot);
    file.stat = { mtime: files.get(path)?.mtime ?? 0 };
    return file;
  };

  const makeFolder = (path: string): TFolder => {
    const folder = new TFolder();
    folder.path = isRootPath(path) ? "/" : path;
    folder.name = path.slice(path.lastIndexOf("/") + 1);
    if (isRootPath(path)) folder.name = "";
    const dir = isRootPath(path) ? "" : path;
    const subFolders = [...folders].filter((p) => parentOf(p) === dir).sort();
    const subFiles = [...files.keys()].filter((p) => parentOf(p) === dir).sort();
    folder.children = [...subFolders.map(makeFolder), ...subFiles.map(makeFile)];
    return folder;
  };

  const getAbstract = (path: string): TFile | TFolder | null => {
    if (isRootPath(path)) return makeFolder("");
    if (files.has(path)) return makeFile(path);
    if (folders.has(path)) return makeFolder(path);
    return null;
  };

  const exists = (path: string): boolean =>
    isRootPath(path) || files.has(path) || folders.has(path) || configFolders.has(path) || configFiles().includes(path);

  const adapterList = async (path: string) => {
    if (!exists(path) || files.has(path) || configFiles().includes(path)) throw new Error(`ENOENT: ${path}`);
    const dir = isRootPath(path) ? "" : path;
    const allFolders = [...folders, ...configFolders];
    const allFiles = [...files.keys(), ...configFiles()];
    return {
      files: allFiles.filter((p) => parentOf(p) === dir).sort(),
      folders: allFolders.filter((p) => parentOf(p) === dir).sort(),
    };
  };

  const adapterRead = async (path: string): Promise<string> => {
    const prefix = `${configDir}/`;
    if (path.startsWith(prefix)) {
      const key = path.slice(prefix.length);
      if (!(key in config)) throw new Error(`ENOENT: ${path}`);
      readConfigPaths.push(key);
      return config[key];
    }
    const entry = files.get(path);
    if (!entry) throw new Error(`ENOENT: ${path}`);
    return entry.content;
  };

  const vault = {
    configDir,
    getRoot: () => makeFolder(""),
    getAllLoadedFiles: () => [
      makeFolder(""),
      ...[...folders].sort().map(makeFolder),
      ...[...files.keys()].sort().map(makeFile),
    ],
    getMarkdownFiles: () => [...files.keys()].sort().map(makeFile).filter((f) => f.extension === "md"),
    getAbstractFileByPath: (path: string) => getAbstract(path),
    getFolderByPath: (path: string) => {
      const found = getAbstract(path);
      return found instanceof TFolder ? found : null;
    },
    getFileByPath: (path: string) => {
      const found = getAbstract(path);
      return found instanceof TFile ? found : null;
    },
    cachedRead: async (file: TFile) => files.get(file.path)?.content ?? "",
    createFolder: async (path: string) => {
      if (exists(path)) throw new Error("Folder already exists.");
      addFolder(path);
      createdFolders.push(path);
      return makeFolder(path);
    },
    adapter: { exists: async (path: string) => exists(path), read: adapterRead, list: adapterList },
  };

  const fileManager = {
    renameFile: async (file: TFile | TFolder, to: string) => {
      const from = file.path;
      if (exists(to)) throw new Error("Destination file already exists!");
      if (!isRootPath(parentOf(to)) && !folders.has(parentOf(to))) throw new Error("Destination folder doesn't exist!");
      const moved = (p: string) => (p === from ? to : to + p.slice(from.length));
      const inside = (p: string) => p === from || p.startsWith(`${from}/`);
      for (const [p, entry] of [...files]) {
        if (!inside(p)) continue;
        files.delete(p);
        files.set(moved(p), entry);
      }
      for (const p of [...folders]) {
        if (!inside(p)) continue;
        folders.delete(p);
        folders.add(moved(p));
      }
      renamed.push({ from, to });
    },
  };

  return { app: { vault, fileManager } as any, renamed, createdFolders, readConfigPaths, exists };
}
