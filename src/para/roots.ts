import { type App, TFolder } from "obsidian";

export type ParaCategory = "projects" | "areas" | "resources" | "archives";

export const PARA_CATEGORIES: readonly ParaCategory[] = ["projects", "areas", "resources", "archives"];

/** AI 가 노트를 놓을 수 있는 분류. Archives 는 고를 수 없다. */
export const PLACEMENT_CATEGORIES: readonly ParaCategory[] = ["projects", "areas", "resources"];

/** 루트가 없을 때 새로 만드는 고정 이름 */
export const PARA_DEFAULT_ROOT_NAMES: Readonly<Record<ParaCategory, string>> = {
  projects: "01. Projects",
  areas: "02. Areas",
  resources: "03. Resources",
  archives: "04. Archives",
};

export type ParaRoots = Readonly<Record<ParaCategory, string | null>>;

export interface DuplicateRoot {
  category: ParaCategory;
  folders: string[];
}

export type RootDetection = { ok: true; roots: ParaRoots } | { ok: false; duplicates: DuplicateRoot[] };

// 분류 낱말 표(소문자). 설계 6.1
const CATEGORY_WORDS: Readonly<Record<ParaCategory, readonly string[]>> = {
  projects: ["projects", "project", "프로젝트", "プロジェクト"],
  areas: ["areas", "area", "영역", "エリア", "領域"],
  resources: ["resources", "resource", "자료", "리소스", "リソース", "資料"],
  archives: ["archives", "archive", "보관", "아카이브", "アーカイブ"],
};

/** 폴더 이름이 어느 분류의 루트처럼 보이는지. 아니면 null. */
export function paraCategoryOf(name: string): ParaCategory | null {
  // 글자가 아닌 앞부분(숫자·기호·이모지)을 떼고 낱말과 정확히 비교한다
  const word = name.normalize("NFC").replace(/^[^\p{L}]+/u, "").trim().toLowerCase();
  return PARA_CATEGORIES.find((category) => CATEGORY_WORDS[category].includes(word)) ?? null;
}

/** 최상위 폴더 이름에서 분류별 루트를 찾는다. 한 분류에 둘 이상이면 실패로 돌려준다. */
export function detectParaRoots(topLevelNames: readonly string[]): RootDetection {
  const found: Record<ParaCategory, string[]> = { projects: [], areas: [], resources: [], archives: [] };
  for (const name of topLevelNames) {
    if (name.startsWith(".")) continue;
    const category = paraCategoryOf(name);
    if (category) found[category].push(name);
  }
  const duplicates: DuplicateRoot[] = PARA_CATEGORIES.filter((c) => found[c].length > 1).map((category) => ({
    category,
    folders: [...found[category]].sort(),
  }));
  if (duplicates.length > 0) return { ok: false, duplicates };
  return {
    ok: true,
    roots: {
      projects: found.projects[0] ?? null,
      areas: found.areas[0] ?? null,
      resources: found.resources[0] ?? null,
      archives: found.archives[0] ?? null,
    },
  };
}

/** 찾은 루트 경로. 없으면 고정 이름. */
export function rootPath(roots: ParaRoots, category: ParaCategory): string {
  return roots[category] ?? PARA_DEFAULT_ROOT_NAMES[category];
}

/** 아직 없어서 만들어야 할 루트의 고정 이름(PARA_CATEGORIES 순서) */
export function missingRootNames(roots: ParaRoots): string[] {
  return PARA_CATEGORIES.filter((category) => roots[category] === null).map((c) => PARA_DEFAULT_ROOT_NAMES[c]);
}

/** 숨김과 설정 폴더를 뺀 최상위 폴더를 이름순으로 */
export function listTopLevelFolders(app: App): TFolder[] {
  const configDir = app.vault.configDir;
  return app.vault
    .getRoot()
    .children.filter((child): child is TFolder => child instanceof TFolder)
    .filter((folder) => !folder.name.startsWith(".") && folder.path !== configDir)
    .sort((a, b) => a.name.localeCompare(b.name));
}
