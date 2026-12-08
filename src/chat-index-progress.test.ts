import { describe, expect, it, vi } from "vitest";
import { indexVaultWithProgress } from "./chat-index-progress";
import { VIEW_I18N } from "./chat-view-i18n";

describe("indexVaultWithProgress", () => {
  it("바뀐 파일이 없으면 최신 상태라고 알리고, 이미 인덱싱 중이면 다시 돌리지 않는다", async () => {
    // 진행 표시에 쓴 문구를 순서대로 모은다.
    const texts: string[] = [];
    const element = (): any => {
      const el: any = { style: {}, addClass: vi.fn(), querySelector: () => null };
      el.createDiv = el.createSpan = () => element();
      el.setText = (text: string) => texts.push(text);
      return el;
    };
    const t = VIEW_I18N.en;
    const plugin = {
      indexer: { isIndexing: false, size: 7 },
      runVaultIndex: vi.fn(async () => ({ processed: 0, errors: [] })),
    };

    await indexVaultWithProgress(element(), plugin as never, t, vi.fn());
    expect(texts).toEqual([t.allUpToDate, t.totalIndexed(7)]);

    plugin.indexer.isIndexing = true;
    await indexVaultWithProgress(element(), plugin as never, t, vi.fn());
    expect(plugin.runVaultIndex).toHaveBeenCalledTimes(1);
  });
});
