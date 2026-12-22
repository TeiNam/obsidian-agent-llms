import { describe, expect, it } from "vitest";
import { UpdateNoticeModal } from "./modals/update-notice-modal";
import { UPDATE_NOTICE_I18N } from "./update-notice-i18n";
import { SPONSOR_URL } from "./sponsor-banner";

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
  el.createSpan = (childOptions?: Record<string, unknown>) => create("span", childOptions);
  el.createEl = (childTag: string, childOptions?: Record<string, unknown>) => create(childTag, childOptions);
  el.addEventListener = (type: string, listener: () => void) => {
    listeners[type] = listener;
  };
  el.addClass = (cls: string) => {
    el.cls = cls;
  };
  el.empty = () => {
    children.length = 0;
  };
  return el;
}

const allElements = (el: any): any[] => [el, ...el.children.flatMap(allElements)];

describe("UpdateNoticeModal", () => {
  it("1.1.0·1.0.6·1.0.5·1.0.2 변경, 1.0.1 추가 사항, 1.0.0 전체 변경 내역을 사용자 언어로 보여 주고, 확인을 누르면 닫힌다", () => {
    const t = UPDATE_NOTICE_I18N.ko;
    const modal = new UpdateNoticeModal({} as never, "ko");
    (modal as any).contentEl = fakeElement();
    let isClosed = false;
    modal.close = () => {
      isClosed = true;
    };
    let title = "";
    modal.setTitle = (text: string) => {
      title = text;
      return modal;
    };
    modal.onOpen();
    const elements = allElements((modal as any).contentEl);

    expect(title).toBe("Agent LLMs 1.1.0 업데이트 안내");
    // 이번 버전(1.1.0)의 변경이 먼저, 이어서 1.0.6·1.0.5·1.0.2 변경, 1.0.1 추가 사항, 1.0.0 대규모 업데이트 전체가 온다.
    expect(elements.filter((el) => el.tag === "h4").map((el) => el.text)).toEqual([
      t.latest.heading,
      t.v106.heading,
      t.v105.heading,
      t.v102.heading,
      t.previous.heading,
      t.majorHeading,
    ]);
    const latestSections = [t.latest.sections.para];
    const v106Sections = [t.v106.sections.secondBrain, t.v106.sections.fixed];
    const v105Sections = [t.v105.sections.reading, t.v105.sections.models, t.v105.sections.fixed];
    const v102Sections = [t.v102.sections.rag, t.v102.sections.fixed];
    const sections = [t.sections.removed, t.sections.added, t.sections.changed, t.sections.fixed, t.sections.security];
    expect(elements.filter((el) => el.tag === "h5").map((el) => el.text)).toEqual(
      [...latestSections, ...v106Sections, ...v105Sections, ...v102Sections, ...sections].map((s) => s.heading),
    );
    expect(elements.filter((el) => el.tag === "li").map((el) => el.text)).toEqual([
      ...latestSections.flatMap((s) => Object.values(s.items)),
      ...v106Sections.flatMap((s) => Object.values(s.items)),
      ...v105Sections.flatMap((s) => Object.values(s.items)),
      ...v102Sections.flatMap((s) => Object.values(s.items)),
      ...Object.values(t.previous.items),
      ...sections.flatMap((s) => Object.values(s.items)),
    ]);
    expect(elements.some((el) => el.text === t.sections.removed.note)).toBe(true);
    expect(elements.some((el) => el.tag === "a" && el.href.includes("CHANGELOG.md"))).toBe(true);
    // 하단 후원 배너: 안내 문구와 후원 링크
    expect(elements.some((el) => el.text === t.sponsor)).toBe(true);
    expect(elements.some((el) => el.tag === "a" && el.href === SPONSOR_URL)).toBe(true);
    elements.find((el) => el.tag === "button" && el.text === t.ok).listeners.click();
    expect(isClosed).toBe(true);
  });
});
