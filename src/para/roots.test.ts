import { describe, expect, it } from "vitest";
import { makeFakeVault } from "../__mocks__/fake-vault";
import { detectParaRoots, listTopLevelFolders, missingRootNames, paraCategoryOf, rootPath } from "./roots";

describe("paraCategoryOf", () => {
  it.each([
    ["01. Projects", "projects"], ["1 - Projects", "projects"], ["Projects", "projects"],
    ["📁 Projects", "projects"], ["4. Archive", "archives"], ["03 자료", "resources"],
    ["02 エリア", "areas"], ["領域", "areas"], ["アーカイブ", "archives"],
  ])("%s → %s", (name, category) => expect(paraCategoryOf(name)).toBe(category));

  it("macOS 가 NFD 로 저장한 이름도 알아본다", () => {
    expect(paraCategoryOf("03 자료".normalize("NFD"))).toBe("resources");
    expect(paraCategoryOf("プロジェクト".normalize("NFD"))).toBe("projects");
  });

  it("낱말이 이름의 일부일 뿐이면 루트가 아니다", () => {
    for (const name of ["Projects old", "My Projects", "자료실", "Templates"]) {
      expect(paraCategoryOf(name)).toBeNull();
    }
  });
});

describe("detectParaRoots", () => {
  it("분류마다 맞는 최상위 폴더를 루트로 쓰고, 없는 분류는 null 이다", () => {
    expect(detectParaRoots(["01. Projects", "Areas", "WebClips"])).toEqual({
      ok: true,
      roots: { projects: "01. Projects", areas: "Areas", resources: null, archives: null },
    });
  });

  it("한 분류에 맞는 폴더가 둘 이상이면 실행하지 않고 그 폴더들을 알린다", () => {
    expect(detectParaRoots(["Projects", "01. Projects", "02. Areas"])).toEqual({
      ok: false,
      duplicates: [{ category: "projects", folders: ["01. Projects", "Projects"] }],
    });
  });

  it("숨김 폴더는 보지 않는다", () => {
    // 글자가 아닌 앞부분을 떼면 ".Projects" 도 projects 가 된다
    expect(detectParaRoots([".Projects", "Projects"])).toMatchObject({ ok: true, roots: { projects: "Projects" } });
  });
});

describe("rootPath / missingRootNames", () => {
  const roots = { projects: "1 - Projects", areas: null, resources: null, archives: "Archive" };

  it("찾은 루트는 그 경로를, 없는 루트는 고정 이름을 쓴다", () => {
    expect(rootPath(roots, "projects")).toBe("1 - Projects");
    expect(rootPath(roots, "areas")).toBe("02. Areas");
    expect(missingRootNames(roots)).toEqual(["02. Areas", "03. Resources"]);
  });
});

describe("listTopLevelFolders", () => {
  it("숨김 폴더와 설정 폴더를 빼고 이름순으로 돌려준다", () => {
    const { app } = makeFakeVault({
      configDir: "vault-settings", // 점으로 시작하지 않아도 configDir 는 뺀다
      files: ["b/x.md", "a/y.md", ".hidden/z.md", "root.md"],
      folders: ["vault-settings"],
    });
    expect(listTopLevelFolders(app).map((f) => f.path)).toEqual(["a", "b"]);
  });
});
