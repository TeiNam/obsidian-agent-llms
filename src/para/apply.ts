import { type App, type TAbstractFile, TFile, TFolder } from "obsidian";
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
  /** 옮기려 했지만 renameFile 이 던진 항목(잠금·동기화 충돌 등) */
  failed: ParaMoveProposal[];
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

/** 지금 볼트에서도 제안대로 옮길 수 있으면 그 원본을, 아니면 null */
function movableSource(app: App, proposal: ParaMoveProposal): TAbstractFile | null {
  const source = app.vault.getAbstractFileByPath(proposal.from);
  const isExpectedKind = proposal.kind === "note" ? source instanceof TFile : source instanceof TFolder;
  if (!isExpectedKind) return null;
  const paths = vaultPathsOf(app);
  if (isPathTaken(paths, proposal.to)) return null;
  // 대상 하위 폴더는 새로 만들지 않는다. 최상위 대상(부모가 볼트 루트)은 허용한다.
  const slash = proposal.to.lastIndexOf("/");
  return slash < 0 || paths.folder(proposal.to.slice(0, slash)) !== null ? source : null;
}

export async function applyParaMoves(app: App, approved: readonly ParaMoveProposal[]): Promise<ParaApplyResult> {
  const createdRoots = await ensureMissingRoots(app);
  const moved: ParaMoveProposal[] = [];
  const skipped: ParaMoveProposal[] = [];
  const failed: ParaMoveProposal[] = [];
  for (const proposal of approved) {
    // 앞 항목의 이동이 반영되도록 항목마다 다시 확인한다
    const source = movableSource(app, proposal);
    if (source === null) {
      skipped.push(proposal);
      continue;
    }
    try {
      await app.fileManager.renameFile(source, proposal.to);
      moved.push(proposal);
    } catch (error: unknown) {
      // 한 항목의 실패가 나머지를 멈추지 않는다. 이미 옮긴 것은 되돌리기 기록에 남아 있다.
      console.error(`P.A.R.A 이동 실패: ${proposal.from}`, `→ ${proposal.to}`, error);
      failed.push(proposal);
    }
  }
  return { moved, skipped, failed, createdRoots };
}
