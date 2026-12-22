import { describe, expect, it } from "vitest";
import { makeFakeVault } from "../__mocks__/fake-vault";
import { topLevelFolderItems, unplacedNotes } from "./candidates";
import { buildProtectionIndex } from "./protection";

const roots = { projects: "01. Projects", areas: "02. Areas", resources: null, archives: "04. Archives" };
const self = { kind: "self" } as const;
const scope = (protection = buildProtectionIndex([], []), newNoteFolder: string | null = null) => ({ roots, protection, newNoteFolder });

describe("topLevelFolderItems", () => {
  it("P.A.R.A 밖 최상위 폴더 중 노트가 있고 보호·새 노트 폴더와 무관한 것만 고른다", () => {
    const { app } = makeFakeVault({
      files: ["Inbox/a.md", "Inbox/b.md", "Attached Files/x.png", "Templates/t.md", "Mixed/m.md", "Mixed/plugin/p.md", "01. Projects/p/x.md", "New/n.md"],
      mtimes: { "Inbox/a.md": 1, "Inbox/b.md": 2 },
    });
    const protection = buildProtectionIndex([
      { path: "Templates", isFolder: true, source: self },
      { path: "Mixed/plugin", isFolder: true, source: self },
    ], []);
    expect(topLevelFolderItems(app as any, scope(protection, "New"))).toEqual([{ path: "Inbox", name: "Inbox", titles: ["b", "a"] }]);
  });

  it("폴더의 노트 제목은 최근 수정 순으로 10개까지 넣는다", () => {
    const files = Array.from({ length: 12 }, (_, i) => `Inbox/n${i}.md`);
    const { app } = makeFakeVault({ files, mtimes: Object.fromEntries(files.map((f, i) => [f, i])) });
    const [item] = topLevelFolderItems(app as any, scope());
    expect(item.titles).toHaveLength(10);
    expect(item.titles[0]).toBe("n11");
  });

  it("수정 시각이 같으면 경로순이다", () => {
    const { app } = makeFakeVault({ files: ["Inbox/b.md", "Inbox/a.md"] });
    expect(topLevelFolderItems(app as any, scope())[0].titles).toEqual(["a", "b"]);
  });
});

describe("unplacedNotes", () => {
  it("자리 없는 노트는 루트 노트, 새 노트 폴더 바로 안, 01~03 루트 바로 안의 노트다. 보호된 것과 Archives 는 뺀다", () => {
    const { app } = makeFakeVault({
      files: ["todo.md", "Home.md", "Inbox/n1.md", "Inbox/sub/n2.md", "02. Areas/direct.md", "02. Areas/a/x.md", "04. Archives/old.md"],
    });
    const protection = buildProtectionIndex([{ path: "Home.md", isFolder: false, source: self }], []);
    expect(unplacedNotes(app as any, scope(protection, "Inbox")).map((f) => f.path)).toEqual(["02. Areas/direct.md", "Inbox/n1.md", "todo.md"]);
  });

  it("새 노트 폴더가 Archives 안이면 그 노트는 자리 없는 노트가 아니다", () => {
    const { app } = makeFakeVault({ files: ["04. Archives/Inbox/z.md"] });
    expect(unplacedNotes(app as any, scope(undefined, "04. Archives/Inbox"))).toEqual([]);
  });
});
