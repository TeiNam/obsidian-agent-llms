import { describe, expect, it, vi } from "vitest";
import { indexVaultWithProgress } from "./chat-index-progress";
import { VIEW_I18N } from "./chat-view-i18n";

interface FakeEl {
  tag: string;
  disabled: boolean;
  isRemoved: boolean;
  children: FakeEl[];
  listeners: Record<string, () => void>;
  [method: string]: unknown;
}

/** 진행 표시에 setText 로 쓴 문구를 texts 에 순서대로 모으는 가짜 요소 */
function fakeEl(texts: string[], tag = "div"): FakeEl {
  const el: FakeEl = { tag, disabled: false, isRemoved: false, children: [], listeners: {}, style: {} };
  const child = (childTag: string) => () => {
    const c = fakeEl(texts, childTag);
    el.children.push(c);
    return c;
  };
  return Object.assign(el, {
    createDiv: child("div"),
    createSpan: child("span"),
    createEl: (childTag: string) => child(childTag)(),
    setText: (text: string) => texts.push(text),
    addEventListener: (type: string, listener: () => void) => {
      el.listeners[type] = listener;
    },
    remove: () => {
      el.isRemoved = true;
    },
    addClass: vi.fn(),
    querySelector: () => null,
  });
}

const all = (el: FakeEl): FakeEl[] => [el, ...el.children.flatMap(all)];
const stopButton = (root: FakeEl): FakeEl => all(root).filter((el) => el.tag === "button")[0];
const t = VIEW_I18N.en;

describe("indexVaultWithProgress", () => {
  it("바뀐 파일이 없으면 최신 상태라고 알리고, 이미 인덱싱 중이면 다시 돌리지 않는다", async () => {
    const texts: string[] = [];
    const plugin = {
      indexer: { isIndexing: false, size: 7 },
      runVaultIndex: vi.fn(async () => ({ processed: 0, errors: [] })),
    };

    await indexVaultWithProgress(fakeEl(texts) as never, plugin as never, t, vi.fn());
    expect(texts).toEqual([t.allUpToDate, t.totalIndexed(7)]);

    plugin.indexer.isIndexing = true;
    await indexVaultWithProgress(fakeEl([]) as never, plugin as never, t, vi.fn());
    expect(plugin.runVaultIndex).toHaveBeenCalledTimes(1);
  });

  it("멈추기를 누르면 색인을 멈추고, 멈춘 결과에는 다시 하면 이어진다고 보여 준다", async () => {
    const texts: string[] = [];
    const root = fakeEl(texts);
    let isDisabledAfterClick: boolean | undefined;
    const plugin = {
      indexer: { isIndexing: false, size: 3, cancelIndexVault: vi.fn(() => true) },
      runVaultIndex: vi.fn(async () => {
        stopButton(root).listeners.click();
        isDisabledAfterClick = stopButton(root).disabled;
        return { processed: 1, skipped: 0, errors: [], isCancelled: true };
      }),
    };

    await indexVaultWithProgress(root as never, plugin as never, t, vi.fn());

    expect(plugin.indexer.cancelIndexVault).toHaveBeenCalledTimes(1);
    expect(isDisabledAfterClick).toBe(true);
    expect(stopButton(root).isRemoved).toBe(true);
    expect(texts.slice(-2)).toEqual([t.indexStoppedLabel, [t.updated(1), t.resumeHint].join(" · ")]);
  });

  // 작업량을 어림하는 동안(확인 창 전)에는 색인이 시작되지 않아 멈추기가 받아들여지지 않는다.
  // 그때 버튼을 잠그면 정작 색인이 시작된 뒤에 멈출 수 없다.
  it("멈추기가 받아들여지지 않으면 버튼을 잠그지 않는다", async () => {
    const root = fakeEl([]);
    let isDisabledAfterClick: boolean | undefined;
    const plugin = {
      indexer: { isIndexing: false, size: 3, cancelIndexVault: vi.fn(() => false) },
      runVaultIndex: vi.fn(async () => {
        stopButton(root).listeners.click();
        isDisabledAfterClick = stopButton(root).disabled;
        return { processed: 0, skipped: 0, errors: [] };
      }),
    };

    await indexVaultWithProgress(root as never, plugin as never, t, vi.fn());

    expect(isDisabledAfterClick).toBe(false);
  });
});
