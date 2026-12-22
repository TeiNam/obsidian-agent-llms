import { type App, TFile, TFolder } from "obsidian";
import { PARA_CATEGORIES, PARA_DEFAULT_ROOT_NAMES, listTopLevelFolders, paraCategoryOf } from "./roots";
import { isPathTaken, vaultPathsOf } from "./protection";

export interface ParaMoveProposal {
  kind: "folder" | "note";
  from: string;
  to: string;
  reason: string;
}

export interface ParaApplyResult {
  moved: ParaMoveProposal[];
  skipped: ParaMoveProposal[];
  createdRoots: string[];
}

/** 맞는 최상위 폴더가 없는 분류만 고정 이름으로 만든다. 만든 이름을 PARA_CATEGORIES 순서로 돌려준다. */
export async function ensureMissingRoots(app: App): Promise<string[]> {
  const existing = new Set(listTopLevelFolders(app).map((folder) => paraCategoryOf(folder.name)));
  const created: string[] = [];
  for (const category of PARA_CATEGORIES) {
    if (existing.has(category)) continue;
    const name = PARA_DEFAULT_ROOT_NAMES[category];
    // 같은 이름의 파일이 있으면 만들 수 없다
    if (isPathTaken(vaultPathsOf(app), name)) continue;
    await app.vault.createFolder(name);
    created.push(name);
  }
  return created;
}

/** 지금 볼트에서도 제안대로 옮길 수 있는가 */
function isStillMovable(app: App, proposal: ParaMoveProposal): boolean {
  const source = app.vault.getAbstractFileByPath(proposal.from);
  const isExpectedKind = proposal.kind === "note" ? source instanceof TFile : source instanceof TFolder;
  if (!isExpectedKind) return false;
  const paths = vaultPathsOf(app);
  if (isPathTaken(paths, proposal.to)) return false;
  // 대상 하위 폴더는 새로 만들지 않는다. 최상위 대상(부모가 볼트 루트)은 허용한다.
  const slash = proposal.to.lastIndexOf("/");
  return slash < 0 || paths.folder(proposal.to.slice(0, slash)) !== null;
}

export async function applyParaMoves(app: App, approved: readonly ParaMoveProposal[]): Promise<ParaApplyResult> {
  const createdRoots = await ensureMissingRoots(app);
  const moved: ParaMoveProposal[] = [];
  const skipped: ParaMoveProposal[] = [];
  for (const proposal of approved) {
    // 앞 항목의 이동이 반영되도록 항목마다 다시 확인한다
    if (!isStillMovable(app, proposal)) {
      skipped.push(proposal);
      continue;
    }
    const source = app.vault.getAbstractFileByPath(proposal.from);
    if (source === null) continue;
    await app.fileManager.renameFile(source, proposal.to);
    moved.push(proposal);
  }
  return { moved, skipped, createdRoots };
}
