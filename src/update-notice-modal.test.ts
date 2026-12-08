import { describe, expect, it } from "vitest";
import { UpdateNoticeModal } from "./modals/update-notice-modal";
import { NOTICE_I18N } from "./notice-i18n";

/** contentEl 대역. 만든 요소, 글자, 클릭 핸들러를 기록한다. */
function fakeElement(tag = "div", options: Record<string, unknown> = {}): any {
  const children: any[] = [];
  const listeners: Record<string, () => void> = {};
  const el: any = { tag, ...options, children, listeners };
  const create = (childTag: string, childOptions: Record<string, unknown> = {}) => {
    const child = fakeElement(childTag, childOptions);
    children.push(child);
    return child;
  };
  el.createDiv = (childOptions?: Record<string, unknown>) => create("div", childOptions);
  el.createEl = (childTag: string, childOptions?: Record<string, unknown>) => create(childTag, childOptions);
  el.addEventListener = (type: string, listener: () => void) => {
    listeners[type] = listener;
  };
  el.empty = () => {
    children.length = 0;
  };
  return el;
}

const allElements = (el: any): any[] => [el, ...el.children.flatMap(allElements)];

describe("UpdateNoticeModal", () => {
  it("뺀 기능·새 기능·바뀐 점·고친 점을 사용자 언어로 모두 보여 주고, 확인을 누르면 닫힌다", () => {
    const t = NOTICE_I18N.ko.updateNotice;
    const modal = new UpdateNoticeModal({} as never, "ko");
    (modal as any).contentEl = fakeElement();
    let isClosed = false;
    modal.close = () => {
      isClosed = true;
    };
    modal.onOpen();
    const elements = allElements((modal as any).contentEl);

    const sections = [t.removed, t.added, t.changed, t.fixed];
    expect(elements.filter((el) => el.tag === "h4").map((el) => el.text)).toEqual(sections.map((s) => s.heading));
    expect(elements.filter((el) => el.tag === "li").map((el) => el.text)).toEqual(
      sections.flatMap((s) => Object.values(s.items))
    );
    expect(elements.some((el) => el.text === t.removed.note)).toBe(true);
    expect(elements.find((el) => el.tag === "a")?.href).toContain("CHANGELOG.md");
    elements.find((el) => el.tag === "button" && el.text === t.ok).listeners.click();
    expect(isClosed).toBe(true);
  });
});
