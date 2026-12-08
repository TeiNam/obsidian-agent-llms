import { describe, expect, it, vi } from "vitest";
import { IndexStore } from "./index-store";
import { noticeI18n } from "./notice-i18n";
import { DEFAULT_SETTINGS } from "./types";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<typeof import("obsidian")>()),
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
}));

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
