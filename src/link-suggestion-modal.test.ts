import { describe, expect, it } from "vitest";
import { VIEW_I18N } from "./chat-view-i18n";
import { LinkSuggestionModal } from "./modals/link-suggestion-modal";
import type { LinkSuggestion } from "./second-brain/link-suggestions";

/** contentEl 대역. 만든 요소, 글자, 이벤트 핸들러를 기록한다. */
function fakeElement(tag = "div", options: Record<string, unknown> = {}): any {
  const children: any[] = [];
  const listeners: Record<string, () => void> = {};
  const el: any = { tag, ...options, children, listeners, checked: false, disabled: false };
  const create = (childTag: string, childOptions: Record<string, unknown> = {}) => {
    const child = fakeElement(childTag, childOptions);
    children.push(child);
    return child;
  };
  el.createDiv = (childOptions?: Record<string, unknown>) => create("div", childOptions);
  el.createSpan = (childOptions?: Record<string, unknown>) => create("span", childOptions);
  el.createEl = (childTag: string, childOptions?: Record<string, unknown>) => create(childTag, childOptions);
  el.addEventListener = (type: string, listener: () => void) => {
    listeners[type] = listener;
  };
  el.setText = (text: string) => {
    el.text = text;
  };
  el.addClass = () => {};
  el.empty = () => {
    children.length = 0;
  };
  return el;
}

const allElements = (el: any): any[] => [el, ...el.children.flatMap(allElements)];
const t = VIEW_I18N.en;

describe("LinkSuggestionModal", () => {
  // 위키 전체 제안은 수백 건이 나온다. 하나씩 눌러야 하면 쓸 수 없다.
  it("모두 선택을 켜면 모든 제안이 선택된다", () => {
    const suggestions: LinkSuggestion[] = [
      { sourcePath: "wiki/a.md", targetPath: "wiki/b.md", targetTitle: "b", similarity: 0.9 },
      { sourcePath: "wiki/b.md", targetPath: "wiki/a.md", targetTitle: "a", similarity: 0.9 },
    ];
    const modal = new LinkSuggestionModal({} as never, { settings: { language: "en" } }, suggestions, async () => ({ notes: 0, links: 0 }));
    (modal as any).contentEl = fakeElement();
    modal.onOpen();
    const elements = allElements((modal as any).contentEl);

    const selectAll = elements.find((el) => el.tag === "label" && el.children.some((c: any) => c.text === t.linkSuggestSelectAll));
    expect(selectAll).toBeDefined();
    const toggle = selectAll.children.find((c: any) => c.tag === "input");
    toggle.checked = true;
    toggle.listeners.change();

    const checkboxes = elements.filter((el) => el.tag === "input" && el !== toggle);
    expect(checkboxes.map((el) => el.checked)).toEqual([true, true]);
    expect(elements.some((el) => el.tag === "button" && el.text === t.linkSuggestApply(2))).toBe(true);
  });
});
