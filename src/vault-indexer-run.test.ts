import { beforeEach, describe, it, expect, vi } from "vitest";
import { VaultIndexer } from "./vault-indexer";
import { TFile } from "obsidian";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<typeof import("obsidian")>()),
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
}));

beforeEach(() => {
  notices.length = 0;
});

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

describe("볼트 색인 멈추기", () => {
  it("멈추면 남은 노트는 건너뛰고, 다시 돌리면 멈춘 곳부터 이어서 색인한다", async () => {
    const files = [makeTFile("a.md"), makeTFile("b.md"), makeTFile("c.md")];
    const contents = new Map(files.map((f) => [f.path, `${f.path} 본문`]));
    const getEmbedding = vi.fn(async (text: string) => {
      // 첫 노트를 임베딩하는 동안 사용자가 멈춘다.
      if (text.includes("a.md")) indexer.cancelIndexVault();
      return [0.5, 0.5, 0.5];
    });
    const indexer: VaultIndexer = new VaultIndexer(makeApp(files, contents), { getEmbedding } as never);

    const stopped = await indexer.indexVault();

    expect(stopped).toMatchObject({ processed: 1, isCancelled: true });
    expect(indexer.getEntries().map((e) => e.path)).toEqual(["a.md"]);

    const resumed = await indexer.indexVault();

    expect(resumed).toMatchObject({ processed: 2, skipped: 1 });
    expect(resumed.isCancelled).toBeFalsy();
    expect(indexer.size).toBe(3);
  });

  it("색인 중이 아닐 때 멈추기는 다음 색인에 남지 않는다", async () => {
    const files = [makeTFile("a.md"), makeTFile("b.md")];
    const contents = new Map(files.map((f) => [f.path, `${f.path} 본문`]));
    const indexer = new VaultIndexer(makeApp(files, contents), makeClient());

    indexer.cancelIndexVault();
    const result = await indexer.indexVault();

    expect(result).toMatchObject({ processed: 2 });
    expect(result.isCancelled).toBeFalsy();
  });
});

describe("볼트 색인 완료 알림", () => {
  it("사용자 언어로 처리·최신 수를 알린다", async () => {
    const files = [makeTFile("a.md"), makeTFile("b.md")];
    const contents = new Map(files.map((f) => [f.path, `${f.path} 본문`]));
    const indexer = new VaultIndexer(makeApp(files, contents), makeClient());
    indexer.setLocale("en");
    await indexer.indexVault();
    files[0].stat = { ...files[0].stat, mtime: 2000 };

    await indexer.indexVault();

    expect(notices.at(-1)).toBe("Indexing complete: 1 processed, 1 up to date");
  });

  it("멈췄으면 다시 돌리면 이어진다고 알린다", async () => {
    const files = [makeTFile("a.md"), makeTFile("b.md")];
    const contents = new Map(files.map((f) => [f.path, `${f.path} 본문`]));
    const getEmbedding = vi.fn(async (text: string) => {
      if (text.includes("a.md")) indexer.cancelIndexVault();
      return [0.5, 0.5, 0.5];
    });
    const indexer: VaultIndexer = new VaultIndexer(makeApp(files, contents), { getEmbedding } as never);
    indexer.setLocale("en");

    await indexer.indexVault();

    expect(notices.at(-1)).toBe('Indexing stopped (1 processed). Run "Index vault" again to continue where it stopped.');
  });
});
