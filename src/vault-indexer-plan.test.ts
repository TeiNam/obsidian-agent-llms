import { describe, it, expect, vi } from "vitest";
import { VaultIndexer } from "./vault-indexer";
import { TFile } from "obsidian";

function makeTFile(path: string, mtime = 1000, size = 100): TFile {
  const file = new TFile();
  file.path = path;
  file.basename = path.replace(/\.md$/, "");
  file.stat = { mtime, ctime: mtime, size } as unknown as TFile["stat"];
  return file;
}

/** files 배열을 그대로 쓰므로, 테스트가 배열을 바꾸면 볼트가 바뀐 것과 같다. */
function makeApp(files: TFile[], contents: Map<string, string>) {
  return {
    vault: {
      getMarkdownFiles: () => files,
      cachedRead: async (f: TFile) => contents.get(f.path) ?? "",
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
    },
  } as unknown as ConstructorParameters<typeof VaultIndexer>[0];
}

function makeClient() {
  return {
    getEmbedding: vi.fn(async () => [0.5, 0.5, 0.5]),
  } as unknown as ConstructorParameters<typeof VaultIndexer>[1];
}

describe("planIndexVault", () => {
  it("저장된 색인과 볼트를 비교해 바뀐·새 노트와 사라진 노트를 고르고, 색인은 아직 바꾸지 않는다", async () => {
    const same = makeTFile("same.md");
    const edited = makeTFile("edited.md");
    const gone = makeTFile("gone.md");
    const files = [same, edited, gone];
    const contents = new Map([["same.md", "그대로"], ["edited.md", "고치기 전"], ["gone.md", "지울 노트"]]);
    const indexer = new VaultIndexer(makeApp(files, contents), makeClient());
    await indexer.indexVault();

    // 앱이 꺼져 있는 동안: 하나를 고치고, 하나를 지우고, 하나를 새로 만든다.
    edited.stat = { ...edited.stat, mtime: 2000 };
    files.splice(files.indexOf(gone), 1);
    files.push(makeTFile("added.md", 2000));

    const plan = indexer.planIndexVault();

    expect(plan.toIndex.map((f) => f.path).sort()).toEqual(["added.md", "edited.md"]);
    expect(plan.upToDate).toBe(1);
    expect(plan.missing).toEqual(["gone.md"]);
    expect(indexer.size).toBe(3);
  });
});
