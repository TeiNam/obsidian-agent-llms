import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { BRANDING } from "./branding";
import { INDEX_CONFIRM_MIN_NOTES, IndexStore, STARTUP_CATCH_UP_MAX_CHANGES } from "./index-store";
import { noticeI18n } from "./notice-i18n";
import { DEFAULT_SETTINGS } from "./types";
import { VaultIndexer } from "./vault-indexer";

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

describe("IndexStore 저장 실패", () => {
  // 로그만 남기면 사용자는 색인이 저장되지 않는 줄 모른 채 닫고, 그동안 낸 임베딩 비용을 잃는다.
  it("실패가 이어지는 동안 한 번만 알리고, 저장에 성공한 뒤 다시 실패하면 또 알린다", async () => {
    const adapter = {
      exists: vi.fn(async () => false),
      read: vi.fn(async () => ""),
      write: vi.fn(async (): Promise<void> => {
        throw new RangeError("Invalid string length");
      }),
    };
    const indexer = { changeCount: 0, serialize: () => "{}", deserialize: () => true };
    const settings = { language: "en" as const, secondBrain: DEFAULT_SETTINGS.secondBrain };
    const store = new IndexStore({ vault: { adapter } } as never, indexer as never, () => settings);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await store.load();

    indexer.changeCount = 1;
    await store.save();
    await store.save();
    expect(notices).toEqual([noticeI18n("en").indexSaveFailed]);

    adapter.write.mockResolvedValue(undefined);
    await store.save();
    adapter.write.mockRejectedValue(new Error("disk full"));
    indexer.changeCount = 2;
    await store.save();
    expect(notices).toEqual([noticeI18n("en").indexSaveFailed, noticeI18n("en").indexSaveFailed]);
    errorSpy.mockRestore();
  });
});

const SETTINGS = { language: "en" as const, secondBrain: DEFAULT_SETTINGS.secondBrain };

function makeTFile(path: string, mtime = 1000): TFile {
  const file = new TFile();
  file.path = path;
  file.basename = path.replace(/\.md$/, "");
  file.stat = { mtime, ctime: mtime, size: 100 } as TFile["stat"];
  return file;
}

/** files 와 contents 를 바꾸면 볼트가 바뀐 것과 같다. 색인 파일은 메모리에 둔다. */
function makeVault(paths: string[]) {
  const files = paths.map((path) => makeTFile(path));
  const contents = new Map(paths.map((path) => [path, `${path} 본문`]));
  const stored = new Map<string, string>();
  const app = {
    vault: {
      getMarkdownFiles: () => files,
      cachedRead: async (file: TFile) => contents.get(file.path) ?? "",
      getAbstractFileByPath: (path: string) => files.find((file) => file.path === path) ?? null,
      adapter: {
        exists: async (path: string) => stored.has(path),
        read: async (path: string) => stored.get(path) ?? "",
        write: async (path: string, data: string) => {
          stored.set(path, data);
        },
      },
    },
  };
  return { app, files, contents, stored };
}

/** 앱을 켠다: 색인 파일을 읽은 색인기와 저장소. */
async function startSession(app: unknown, signature = "model-a") {
  const getEmbedding = vi.fn(async () => [0.5, 0.5, 0.5]);
  const indexer = new VaultIndexer(app as never, { getEmbedding } as never);
  indexer.setEmbeddingSignature(signature);
  const store = new IndexStore(app as never, indexer, () => SETTINGS);
  await store.load();
  return { indexer, store, getEmbedding };
}

/** 지난 세션: 볼트의 노트를 모두 색인해 저장하고 앱을 끈다. */
async function indexPreviousSession(app: { vault: { getMarkdownFiles: () => TFile[] } }) {
  const { indexer, store } = await startSession(app);
  for (const file of app.vault.getMarkdownFiles()) await indexer.indexFile(file);
  await store.save();
}

const indexedPaths = (indexer: VaultIndexer) => indexer.getEntries().map((entry) => entry.path).sort();

describe("IndexStore 시작 후 따라잡기", () => {
  it("앱이 꺼져 있는 동안 바뀐 노트만 다시 임베딩하고, 사라진 노트는 지운 뒤 저장한다", async () => {
    const { app, files, contents } = makeVault(["same.md", "edited.md", "gone.md"]);
    await indexPreviousSession(app);
    files[1].stat = { ...files[1].stat, mtime: 2000 };
    contents.set("edited.md", "고친 본문");
    files.splice(2, 1);
    files.push(makeTFile("added.md", 2000));
    contents.set("added.md", "새 노트");

    const { indexer, store, getEmbedding } = await startSession(app);
    await store.catchUp();

    const embedded = getEmbedding.mock.calls.map((call) => String(call[0])).join("\n");
    expect(embedded).toContain("고친 본문");
    expect(embedded).toContain("새 노트");
    expect(embedded).not.toContain("same.md 본문");
    expect(indexedPaths(indexer)).toEqual(["added.md", "edited.md", "same.md"]);
    expect(indexedPaths((await startSession(app)).indexer)).toEqual(["added.md", "edited.md", "same.md"]);
    // 색인 시작·완료 알림 대신 한 줄로만 알린다.
    expect(notices).toEqual([noticeI18n("en").indexStartupDone(2, 0)]);
  });

  // 다른 기기에서 한꺼번에 동기화했거나, 시작할 때 파일 목록이 아직 덜 올라온 경우다.
  // 지운 항목은 노트가 다시 보일 때 모두 다시 임베딩해야 하므로, 지우는 것도 비용이다.
  it("바뀐 노트와 사라진 노트가 합쳐 한도를 넘으면 색인을 건드리지 않고 알리기만 한다", async () => {
    const half = STARTUP_CATCH_UP_MAX_CHANGES / 2 + 1;
    const oldPaths = Array.from({ length: half }, (_, i) => `old-${i}.md`);
    const { app, files } = makeVault(oldPaths);
    await indexPreviousSession(app);
    files.splice(0, files.length, ...Array.from({ length: half }, (_, i) => makeTFile(`new-${i}.md`, 2000)));

    const { indexer, store, getEmbedding } = await startSession(app);
    await store.catchUp();

    expect(getEmbedding).not.toHaveBeenCalled();
    expect(indexedPaths(indexer)).toEqual([...oldPaths].sort());
    expect(notices).toEqual([noticeI18n("en").indexStartupTooMany(half * 2)]);
  });

  it("처음 쓰는 볼트(빈 색인)에서는 볼트 전체 임베딩을 저절로 시작하지 않는다", async () => {
    const { app } = makeVault(["a.md", "b.md"]);

    const { store, getEmbedding } = await startSession(app);
    await store.catchUp();

    expect(getEmbedding).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });

  it("임베딩 모델이 바뀌어 모든 노트를 다시 색인해야 하면 저절로 시작하지 않는다", async () => {
    const { app } = makeVault(["a.md", "b.md"]);
    await indexPreviousSession(app);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { indexer, store, getEmbedding } = await startSession(app, "model-b");
    await store.catchUp();

    expect(indexer.hasStaleEmbeddings).toBe(true);
    expect(getEmbedding).not.toHaveBeenCalled();
    vi.mocked(console.error).mockRestore();
  });
});

describe("IndexStore 큰 색인 전 확인", () => {
  const manyPaths = () => Array.from({ length: INDEX_CONFIRM_MIN_NOTES }, (_, i) => `n-${i}.md`);

  it("다시 색인할 노트가 많으면 시작 전에 작업량을 묻고, 거절하면 임베딩하지 않는다", async () => {
    const paths = manyPaths();
    const { app } = makeVault(paths);
    const { indexer, store, getEmbedding } = await startSession(app);
    const confirm = vi.fn(async () => false);

    const result = await store.indexVault(undefined, { confirm });

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ notes: paths.length, requests: paths.length }));
    expect(result.isCancelled).toBe(true);
    expect(getEmbedding).not.toHaveBeenCalled();
    expect(indexer.size).toBe(0);
  });

  it("노트가 적으면 묻지 않고 바로 색인한다", async () => {
    const { app } = makeVault(["a.md"]);
    const { store, getEmbedding } = await startSession(app);
    const confirm = vi.fn(async () => false);

    await store.indexVault(undefined, { confirm });

    expect(confirm).not.toHaveBeenCalled();
    expect(getEmbedding).toHaveBeenCalled();
  });

  // 색인 파일을 읽지 못하면 저장을 막는다(동기화가 덜 끝났을 수 있다). 볼트 색인을 고르면 다시 쓰기를
  // 허용하는데, 확인에서 거절했으면 새로 만들기를 고른 것이 아니다.
  it("색인 파일을 읽지 못한 채 거절하면 남은 색인 파일을 덮어쓰지 않는다", async () => {
    const { app, files, stored } = makeVault(manyPaths());
    stored.set(BRANDING.files.index, "{깨진 색인");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { indexer, store } = await startSession(app);

    await store.indexVault(undefined, { confirm: async () => false });
    await indexer.indexFile(files[0]);
    await store.save();

    expect(stored.get(BRANDING.files.index)).toBe("{깨진 색인");
    vi.mocked(console.error).mockRestore();
  });
});
