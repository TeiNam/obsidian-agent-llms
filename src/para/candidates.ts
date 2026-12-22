import type { App, TFile } from "obsidian";
import { type ProtectionIndex, isWithinFolder } from "./protection";
import { type ParaRoots, listTopLevelFolders } from "./roots";

/** 폴더 판단에 보이는 노트 제목 수(최근 수정 순) */
export const FOLDER_TITLE_LIMIT = 10;

export interface ParaScope {
  roots: ParaRoots;
  protection: ProtectionIndex;
  newNoteFolder: string | null;
}

export interface FolderItem {
  path: string;
  name: string;
  titles: string[]; // 최근 수정 순
}

/** 노트의 부모 경로. 볼트 루트는 "" (TFile.parent 는 대역에 없고 루트 경로도 다르다) */
function parentPath(file: TFile): string {
  const slash = file.path.lastIndexOf("/");
  return slash < 0 ? "" : file.path.slice(0, slash);
}

function recentTitles(notes: readonly TFile[]): string[] {
  return [...notes]
    .sort((a, b) => b.stat.mtime - a.stat.mtime || a.path.localeCompare(b.path))
    .slice(0, FOLDER_TITLE_LIMIT)
    .map((note) => note.basename);
}

/** P.A.R.A 밖 최상위 폴더 중 AI 가 판단할 폴더 (설계 6.3), 경로순 */
export function topLevelFolderItems(app: App, scope: ParaScope): FolderItem[] {
  const { roots, protection, newNoteFolder } = scope;
  const rootPaths = Object.values(roots).filter((root): root is string => root !== null);
  const notes = app.vault.getMarkdownFiles();
  return listTopLevelFolders(app)
    .filter((folder) => !rootPaths.includes(folder.path))
    .filter((folder) => !protection.containsProtected(folder.path))
    .filter((folder) => newNoteFolder === null || !isWithinFolder(newNoteFolder, folder.path))
    .map((folder) => ({ folder, inside: notes.filter((note) => isWithinFolder(note.path, folder.path)) }))
    .filter(({ inside }) => inside.length > 0)
    .map(({ folder, inside }) => ({ path: folder.path, name: folder.name, titles: recentTitles(inside) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** 루트·새 노트 폴더·01~03 루트 바로 안의 노트 (설계 6.6), 경로순 */
export function unplacedNotes(app: App, scope: ParaScope): TFile[] {
  const { roots, protection, newNoteFolder } = scope;
  const homes = new Set<string>([""]);
  if (newNoteFolder !== null) homes.add(newNoteFolder);
  for (const root of [roots.projects, roots.areas, roots.resources]) if (root !== null) homes.add(root);
  return app.vault
    .getMarkdownFiles()
    .filter((note) => homes.has(parentPath(note)))
    .filter((note) => !protection.isLocked(note.path))
    .filter((note) => roots.archives === null || !isWithinFolder(note.path, roots.archives))
    .sort((a, b) => a.path.localeCompare(b.path));
}
