import type { App } from "obsidian";
import {
  buildProtectionIndex,
  type CoreFeature,
  matchSettingValue,
  ownFolderSettings,
  type ProtectedPath,
  type ProtectionIndex,
  type ProtectionSource,
  settingStrings,
  type VaultPaths,
  vaultPathsOf,
} from "./protection";
import { listTopLevelFolders, type ParaRoots } from "./roots";

export interface ProtectionScan {
  index: ProtectionIndex;
  unreadablePlugins: number;
  newNoteFolder: string | null; // 볼트의 실제 경로. 볼트 루트나 P.A.R.A 루트면 null
}

export interface ScanOptions {
  ownSettings: object;
  selfPluginId: string;
  roots: ParaRoots;
}

// 핵심 기능 설정 파일과, 그 안에서 보호값으로 읽는 키 (설계 §6.2-2)
const CORE_FILES: readonly { file: string; feature: CoreFeature; keys: readonly string[] }[] = [
  { file: "templates.json", feature: "templates", keys: ["folder"] },
  { file: "daily-notes.json", feature: "daily-notes", keys: ["folder", "template"] },
  { file: "zk-prefixer.json", feature: "zk-prefixer", keys: ["folder", "template"] },
  { file: "app.json", feature: "attachments", keys: ["attachmentFolderPath"] },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** 설정 폴더 아래 JSON 을 읽는다. 파일이 없으면 undefined, 읽기·파싱 실패는 던진다. */
async function readConfigJson(app: App, name: string): Promise<unknown> {
  const path = `${app.vault.configDir}/${name}`;
  if (!(await app.vault.adapter.exists(path))) return undefined;
  return JSON.parse(await app.vault.adapter.read(path));
}

/** 핵심 기능 파일을 읽는다. 실패하면 파일 이름만 남기고 없는 것으로 본다. */
async function readCoreJson(app: App, file: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await readConfigJson(app, file);
    return isRecord(parsed) ? parsed : null;
  } catch {
    // 오류 객체는 내용 일부를 담을 수 있어 넘기지 않는다
    console.error(`[agent-llms] 설정 파일을 읽지 못했습니다: ${file}`);
    return null;
  }
}

function matchedEntries(raws: readonly string[], vault: VaultPaths, source: ProtectionSource): ProtectedPath[] {
  return raws.flatMap((raw) => matchSettingValue(raw, vault).map((match) => ({ ...match, source })));
}

function coreEntries(core: Record<string, Record<string, unknown> | null>, vault: VaultPaths): ProtectedPath[] {
  return CORE_FILES.flatMap(({ file, feature, keys }) => {
    const json = core[file];
    if (!json) return [];
    const raws = keys.map((key) => json[key]).filter((value): value is string => typeof value === "string");
    return matchedEntries(raws, vault, { kind: "core", feature });
  });
}

async function pluginIds(app: App, selfPluginId: string): Promise<string[]> {
  const dir = `${app.vault.configDir}/plugins`;
  if (!(await app.vault.adapter.exists(dir))) return [];
  const { folders } = await app.vault.adapter.list(dir);
  return folders.map((folder) => folder.slice(folder.lastIndexOf("/") + 1)).filter((id) => id !== "" && id !== selfPluginId);
}

async function pluginName(app: App, id: string): Promise<string> {
  try {
    const manifest = await readConfigJson(app, `plugins/${id}/manifest.json`);
    return isRecord(manifest) && typeof manifest.name === "string" && manifest.name !== "" ? manifest.name : id;
  } catch {
    return id; // manifest 를 읽지 못하면 오류로 치지 않고 id 를 이름으로 쓴다
  }
}

interface PluginScan {
  entries: ProtectedPath[];
  id: string;
  name: string;
  isUnreadable: boolean; // data.json 을 읽거나 파싱하지 못했다
}

/** 플러그인 하나의 보호 경로를 모은다. data.json 실패는 던지지 않고 표시만 한다(이름 일치는 유지). */
async function scanPlugin(app: App, id: string, vault: VaultPaths): Promise<PluginScan> {
  const name = await pluginName(app, id);
  try {
    const data = await readConfigJson(app, `plugins/${id}/data.json`);
    const entries = matchedEntries(settingStrings(data), vault, { kind: "plugin", name });
    return { entries, id, name, isUnreadable: false };
  } catch {
    // 오류 객체는 내용 일부를 담을 수 있어 넘기지 않는다
    console.error(`[agent-llms] 플러그인 설정을 읽지 못했습니다: ${id}`);
    return { entries: [], id, name, isUnreadable: true };
  }
}

const nameKey = (value: string): string => value.normalize("NFC").toLowerCase();

// 최상위 폴더 이름이 플러그인의 이름이나 id 와 같으면 보호한다. 출처에는 플러그인 이름을 남긴다
function pluginNameEntries(app: App, scans: readonly PluginScan[]): ProtectedPath[] {
  const folders = listTopLevelFolders(app);
  return scans.flatMap(({ id, name }) => {
    const keys = [nameKey(name), nameKey(id)];
    return folders
      .filter((folder) => keys.includes(nameKey(folder.name)))
      .map((folder): ProtectedPath => ({ path: folder.path, isFolder: true, source: { kind: "plugin-name", name } }));
  });
}

function findNewNoteFolder(appJson: Record<string, unknown> | null, roots: ParaRoots, vault: VaultPaths): string | null {
  if (!appJson || appJson.newFileLocation !== "folder" || typeof appJson.newFileFolderPath !== "string") return null;
  const trimmed = appJson.newFileFolderPath.trim().replace(/^\/+|\/+$/g, "");
  if (trimmed === "") return null;
  const found = vault.folder(trimmed);
  if (found === null || Object.values(roots).includes(found)) return null;
  return found;
}

export async function scanProtectedPaths(app: App, options: ScanOptions): Promise<ProtectionScan> {
  const { ownSettings, selfPluginId, roots } = options;
  const vault = vaultPathsOf(app);
  const coreJson = Object.fromEntries(
    await Promise.all(CORE_FILES.map(async ({ file }) => [file, await readCoreJson(app, file)] as const))
  );
  const ids = await pluginIds(app, selfPluginId);
  const scans = await Promise.all(ids.map((id) => scanPlugin(app, id, vault)));
  const entries: ProtectedPath[] = [
    ...matchedEntries(ownFolderSettings(ownSettings), vault, { kind: "self" }),
    ...coreEntries(coreJson, vault),
    ...scans.flatMap((scan) => scan.entries),
    ...pluginNameEntries(app, scans),
  ];
  const ignoredPaths = Object.values(roots).filter((path): path is string => path !== null);
  return {
    index: buildProtectionIndex(entries, ignoredPaths),
    unreadablePlugins: scans.filter((scan) => scan.isUnreadable).length,
    newNoteFolder: findNewNoteFolder(coreJson["app.json"], roots, vault),
  };
}
