import { describe, expect, it } from "vitest";
import { IndexConfirmModal } from "./modals/index-confirm-modal";
import { noticeI18n } from "./notice-i18n";

/** contentEl 대역. 만든 요소와 클릭 핸들러를 기록한다. */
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
const estimate = { notes: 1234, requests: 1500, tokens: 600000 };
const t = noticeI18n("en");

function openModal() {
  const answers: boolean[] = [];
  const modal = new IndexConfirmModal({} as never, "en", estimate, (isStarted) => answers.push(isStarted));
  (modal as any).contentEl = fakeElement();
  modal.onOpen();
  const elements = allElements((modal as any).contentEl);
  const button = (text: string) => elements.find((el) => el.tag === "button" && el.text === text);
  return { modal, answers, elements, button };
}

describe("IndexConfirmModal", () => {
  it("노트·요청·토큰 수를 보여 주고, 시작을 누르면 시작한다", () => {
    const { modal, answers, elements, button } = openModal();

    expect(elements.some((el) => el.text === t.indexConfirmBody(1234, 1500, 600000))).toBe(true);
    expect(t.indexConfirmBody(1234, 1500, 600000)).toContain("1,234");
    button(t.indexConfirmStart).listeners.click();
    modal.onClose();

    expect(answers).toEqual([true]);
  });

  it("답 없이 닫거나 취소하면 시작하지 않는다", () => {
    const closed = openModal();
    closed.modal.onClose();
    expect(closed.answers).toEqual([false]);

    const cancelled = openModal();
    cancelled.button(t.indexConfirmCancel).listeners.click();
    cancelled.modal.onClose();
    expect(cancelled.answers).toEqual([false]);
  });
});
