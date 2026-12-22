import { describe, expect, it, vi } from "vitest";
import { makeFakeVault } from "../__mocks__/fake-vault";
import { applyParaMoves, ensureMissingRoots } from "./apply";

const note = (from: string, to: string) => ({ kind: "note", from, to, reason: "" }) as const;
const folder = (from: string, to: string) => ({ kind: "folder", from, to, reason: "" }) as const;

describe("applyParaMoves", () => {
  it("없는 루트를 모두 만든 뒤 옮긴다. 제안 뒤 지운 루트도 다시 만든다", async () => {
    const fake = makeFakeVault({ files: ["todo.md", "Inbox/a.md"] });
    const result = await applyParaMoves(fake.app, [folder("Inbox", "01. Projects/Inbox"), note("todo.md", "02. Areas/todo.md")]);
    expect(result.createdRoots).toEqual(["01. Projects", "02. Areas", "03. Resources", "04. Archives"]);
    expect(result.moved).toHaveLength(2);
    expect(fake.exists("01. Projects/Inbox/a.md") && fake.exists("02. Areas/todo.md")).toBe(true);
  });

  it("이름이 다른 루트가 이미 있으면 그 분류는 만들지 않는다", async () => {
    const fake = makeFakeVault({ files: ["1 - Projects/x.md", "Areas/y.md"] });
    expect(await ensureMissingRoots(fake.app)).toEqual(["03. Resources", "04. Archives"]);
  });

  it("루트 이름을 파일이 차지하고 있으면 만들지 않는다", async () => {
    const fake = makeFakeVault({ files: ["01. Projects"] });
    expect(await ensureMissingRoots(fake.app)).toEqual(["02. Areas", "03. Resources", "04. Archives"]);
  });

  it("제안 뒤 볼트가 바뀐 항목만 건너뛰고 나머지는 옮긴다", async () => {
    const fake = makeFakeVault({ files: ["a.md", "c.md", "d.md", "x.md", "02. Areas/g/c.md"], folders: ["01. Projects", "02. Areas/g"] });
    const result = await applyParaMoves(fake.app, [
      note("a.md", "02. Areas/g/a.md"), // 옮긴다
      note("gone.md", "02. Areas/g/gone.md"), // 원본이 없어졌다
      note("c.md", "02. Areas/g/c.md"), // 대상 이름에 파일이 생겼다
      note("d.md", "02. Areas/deleted/d.md"), // 대상 하위 폴더를 지웠다
      folder("x.md", "01. Projects/x.md"), // 폴더였던 것이 파일이 됐다
    ]);
    expect(result.moved.map((p) => p.from)).toEqual(["a.md"]);
    expect(result.skipped.map((p) => p.from)).toEqual(["gone.md", "c.md", "d.md", "x.md"]);
    expect(fake.exists("02. Areas/deleted")).toBe(false); // 하위 폴더는 새로 만들지 않는다
  });

  it("NFC/NFD 로만 다른 같은 이름이 대상에 있으면 덮어쓰지 않고 건너뛴다", async () => {
    const nfd = "회의.md".normalize("NFD");
    const fake = makeFakeVault({ files: [nfd, `02. Areas/g/${"회의.md".normalize("NFC")}`] });
    const result = await applyParaMoves(fake.app, [note(nfd, `02. Areas/g/${nfd}`)]);
    expect(result.skipped).toHaveLength(1);
    expect(fake.renamed).toEqual([]);
  });

  it("그사이 Projects 폴더를 만들었으면 01. Projects 를 또 만들지 않고, 옛 대상으로 가는 항목은 건너뛴다", async () => {
    const fake = makeFakeVault({ files: ["Inbox/a.md", "Projects/p.md"] });
    const result = await applyParaMoves(fake.app, [folder("Inbox", "01. Projects/Inbox")]);
    expect(fake.createdFolders).not.toContain("01. Projects");
    expect(result.skipped).toHaveLength(1);
  });

  it("대소문자로만 다른 같은 이름이 대상에 있으면 renameFile 을 부르지 않고 건너뛴다", async () => {
    const fake = makeFakeVault({ files: ["note.md", "02. Areas/g/Note.md"], folders: ["01. Projects"] });
    const result = await applyParaMoves(fake.app, [note("note.md", "02. Areas/g/note.md")]);
    expect(result.skipped).toHaveLength(1);
    expect(result.failed).toEqual([]);
    expect(fake.renamed).toEqual([]);
  });

  it("renameFile 이 한 항목에서 실패해도 나머지는 옮기고, 실패는 따로 세어 경로와 함께 로그로 남긴다", async () => {
    const fake = makeFakeVault({ files: ["a.md", "b.md", "c.md"], folders: ["02. Areas"] });
    const rename = fake.app.fileManager.renameFile;
    fake.app.fileManager.renameFile = async (file: { path: string }, to: string) => {
      if (file.path === "b.md") throw new Error("locked");
      return rename(file, to);
    };
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await applyParaMoves(fake.app, [note("a.md", "02. Areas/a.md"), note("b.md", "02. Areas/b.md"), note("c.md", "02. Areas/c.md")]);
    expect(result.moved.map((p) => p.from)).toEqual(["a.md", "c.md"]);
    expect(result.failed.map((p) => p.from)).toEqual(["b.md"]);
    expect(result.skipped).toEqual([]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("b.md"), expect.stringContaining("02. Areas/b.md"), expect.any(Error));
    error.mockRestore();
  });

  it("같은 대상으로 가는 두 항목은 뒤의 것을 건너뛴다", async () => {
    const fake = makeFakeVault({ files: ["a/x.md", "b/x.md"], folders: ["02. Areas/g"] });
    const result = await applyParaMoves(fake.app, [note("a/x.md", "02. Areas/g/x.md"), note("b/x.md", "02. Areas/g/x.md")]);
    expect(result.moved.map((p) => p.from)).toEqual(["a/x.md"]);
    expect(result.skipped.map((p) => p.from)).toEqual(["b/x.md"]);
  });

  it("앞서 옮긴 폴더 안의 노트는 원본이 사라졌으니 건너뛴다", async () => {
    const fake = makeFakeVault({ files: ["Inbox/a.md"] });
    const result = await applyParaMoves(fake.app, [folder("Inbox", "01. Projects/Inbox"), note("Inbox/a.md", "02. Areas/a.md")]);
    expect(result.moved.map((p) => p.from)).toEqual(["Inbox"]);
    expect(result.skipped.map((p) => p.from)).toEqual(["Inbox/a.md"]);
  });

  it("루트를 만들다 실패하면 아무것도 옮기기 전에 던진다", async () => {
    const fake = makeFakeVault({ files: ["a.md"] });
    fake.app.vault.createFolder = async () => {
      throw new Error("disk full");
    };
    await expect(applyParaMoves(fake.app, [note("a.md", "02. Areas/a.md")])).rejects.toThrow("disk full");
    expect(fake.renamed).toEqual([]);
  });

  it("승인한 항목이 없으면 루트만 만들고 아무것도 옮기지 않는다", async () => {
    const fake = makeFakeVault();
    const result = await applyParaMoves(fake.app, []);
    expect(result.createdRoots).toHaveLength(4);
    expect(result).toMatchObject({ moved: [], skipped: [], failed: [] });
  });
});
