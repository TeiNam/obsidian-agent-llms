import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { KeyedTaskQueue } from "./keyed-task-queue";
import { VaultChangeTracker, type VaultChangeHost } from "./vault-change-tracker";

vi.mock("./second-brain/synthesis-provenance", () => ({
  refreshSynthesisProvenanceForSource: vi.fn(async () => {}),
}));

type Handler = (...args: unknown[]) => void;

function note(path: string): TFile {
  return Object.assign(new TFile(), { path, extension: "md" });
}

/** 볼트 이벤트를 직접 일으킬 수 있는 가짜 플러그인. isIndexLoaded 가 false 면 색인 파일을 읽기 전 상태다. */
function setup(isSecondBrainEnabled = false, isIndexLoaded = true) {
  const handlers = new Map<string, Handler>();
  const on = (name: string, handler: Handler) => {
    handlers.set(name, handler);
    return { name };
  };
  const files = new Map<string, TFile>();
  const indexer = { indexFile: vi.fn(async (_file: TFile) => {}), moveEntry: vi.fn(), removeFile: vi.fn() };
  const host = {
    app: { vault: { on, getAbstractFileByPath: (path: string) => files.get(path) ?? null }, workspace: { on } },
    settings: { language: "ko", secondBrain: { enabled: isSecondBrainEnabled, wikiFolder: "wiki" } },
    indexer,
    indexQueue: new KeyedTaskQueue(1),
    saveSettings: vi.fn(async () => {}),
    registerEvent: vi.fn(),
  };
  const tracker = new VaultChangeTracker(host as unknown as VaultChangeHost);
  tracker.register();
  if (isIndexLoaded) tracker.startIndexing();
  const fire = (name: string, ...args: unknown[]): void => handlers.get(name)?.(...args);
  return { host, indexer, files, fire, tracker };
}

describe("VaultChangeTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("색인 파일을 읽기 전에 온 변경으로는 색인하지 않는다", async () => {
    // 시작할 때 옵시디언은 모든 파일에 create 를 보낸다. 아직 읽지 않은 색인과 비교하면
    // 모든 노트가 새 노트로 보여 다시 임베딩된다. 읽기 전 변경은 시작 후 따라잡기가 맡는다.
    const { host, indexer, files, fire, tracker } = setup(false, false);
    const file = note("a.md");
    files.set(file.path, file);

    fire("create", file);
    fire("delete", note("gone.md"));
    await vi.advanceTimersByTimeAsync(2000);
    await host.indexQueue.onIdle();
    expect(indexer.indexFile).not.toHaveBeenCalled();
    expect(indexer.removeFile).not.toHaveBeenCalled();

    tracker.startIndexing();
    fire("modify", file);
    await vi.advanceTimersByTimeAsync(2000);
    await host.indexQueue.onIdle();
    expect(indexer.indexFile).toHaveBeenCalledTimes(1);
  });

  it("연달아 고친 노트는 마지막 수정 2초 뒤에 한 번만 색인한다", async () => {
    const { host, indexer, files, fire } = setup();
    const file = note("a.md");
    files.set(file.path, file);

    fire("modify", file);
    await vi.advanceTimersByTimeAsync(1500);
    fire("modify", file);
    await vi.advanceTimersByTimeAsync(1999);
    expect(indexer.indexFile).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await host.indexQueue.onIdle();
    expect(indexer.indexFile).toHaveBeenCalledTimes(1);
  });

  it("이름을 바꾸면 항목을 새 경로로 옮기고, 옛 경로에 예약된 색인은 지운다", async () => {
    const { host, indexer, files, fire } = setup();
    files.set("old.md", note("old.md"));
    fire("modify", files.get("old.md"));

    const moved = note("new.md");
    files.delete("old.md");
    files.set(moved.path, moved);
    fire("rename", moved, "old.md");

    expect(indexer.moveEntry).toHaveBeenCalledWith("old.md", "new.md");
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    await host.indexQueue.onIdle();
    expect(indexer.indexFile.mock.calls).toEqual([[moved]]);
  });

  it("멈추면 예약된 접근 기록 저장이 있었는지 알리고, 그 뒤로는 아무것도 실행하지 않는다", async () => {
    // 플러그인은 true 를 받으면 바로 저장한다. 그러지 않으면 마지막 열람 기록을 잃는다.
    const { host, indexer, files, fire, tracker } = setup(true);
    const file = note("a.md");
    files.set(file.path, file);
    fire("file-open", file);
    fire("modify", file);

    expect(tracker.stop()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(host.saveSettings).not.toHaveBeenCalled();
    expect(indexer.indexFile).not.toHaveBeenCalled();
    expect(tracker.stop()).toBe(false);
  });
});
