import { describe, expect, it, vi } from "vitest";
import { lastAssistantIndex, renderLoopLimit, storedAnswerNotices } from "./chat-message-render";
import { MAX_TOOL_ROUNDS } from "./agent-loop";
import { VIEW_I18N } from "./chat-view-i18n";

describe("storedAnswerNotices", () => {
  const t = VIEW_I18N.en;
  const answer = { role: "assistant" as const, content: "답", timestamp: 1 };

  it("Ollama 문맥이 너무 작았던 답은 '도구 결과가 너무 커졌다' 대신 문맥 경고를 낸다", () => {
    // 도구 설명만으로 넘쳐 도구가 하나도 돌지 않았다. 범위를 좁히라는 안내는 틀린 처방이다.
    const warning = { text: t.ollamaContextTooSmall(4096), isError: false };

    expect(storedAnswerNotices({ ...answer, end: "context-limit-answered", ollamaSmallContext: 4096 }, t)).toEqual([warning]);
    expect(storedAnswerNotices({ ...answer, end: "context-limit", ollamaSmallContext: 4096 }, t)).toEqual([warning]);
    // 다른 한도 안내는 원인이 달라 그대로 둔다. 오류는 맨 앞이다.
    expect(storedAnswerNotices({ ...answer, end: "truncated", error: "boom", ollamaSmallContext: 4096 }, t)).toEqual([
      { text: t.error("boom"), isError: true },
      warning,
      { text: t.answerTruncated, isError: true },
    ]);
  });

  it("세션 파일에서 손으로 고친 문맥 길이는 무시한다", () => {
    for (const bad of ["4096", -1, 0, 0.5, Number.NaN]) {
      expect(storedAnswerNotices({ ...answer, end: "context-limit-answered", ollamaSmallContext: bad as number }, t))
        .toEqual([{ text: t.contextLimitAnswered, isError: false }]);
    }
  });
});

describe("lastAssistantIndex", () => {
  it("마지막 메시지가 어시스턴트일 때만 그 인덱스를 준다", () => {
    expect(lastAssistantIndex([{ role: "user" }, { role: "assistant" }])).toBe(1);
    // 질문으로 끝난 세션에서 앞선 답에 재생성 버튼을 붙이면 눌러도 아무 일이 없다.
    expect(lastAssistantIndex([{ role: "assistant" }, { role: "user" }])).toBe(-1);
    expect(lastAssistantIndex([])).toBe(-1);
  });
});

describe("renderLoopLimit", () => {
  it("도구 한도로 끝났을 때만 알림을 붙이고 붙였는지 알려준다", () => {
    const createDiv = vi.fn();
    const contentEl = { createDiv } as unknown as HTMLElement;
    const t = VIEW_I18N.en;

    expect(renderLoopLimit(contentEl, "round-limit", t)).toBe(true);
    expect(renderLoopLimit(contentEl, "tool-failures", t)).toBe(true);
    expect(renderLoopLimit(contentEl, "done", t)).toBe(false);
    expect(renderLoopLimit(contentEl, "aborted", t)).toBe(false);
    expect(createDiv.mock.calls).toEqual([
      [{ cls: "ba-error", text: t.toolRoundLimit(MAX_TOOL_ROUNDS) }],
      [{ cls: "ba-error", text: t.toolConsecutiveFailures }],
    ]);
  });

  it("출력 한도로 잘린 답에는 잘렸다는 오류 안내를 붙인다", () => {
    const createDiv = vi.fn();
    const contentEl = { createDiv } as unknown as HTMLElement;
    const t = VIEW_I18N.en;

    expect(renderLoopLimit(contentEl, "truncated", t)).toBe(true);
    expect(createDiv).toHaveBeenCalledWith({ cls: "ba-error", text: t.answerTruncated });
  });

  it("도구가 거듭 실패해 모은 근거로 답을 쓴 경우도 오류가 아니라 안내로 붙인다", () => {
    const createDiv = vi.fn();
    const contentEl = { createDiv } as unknown as HTMLElement;
    const t = VIEW_I18N.en;

    expect(renderLoopLimit(contentEl, "tool-failures-answered", t)).toBe(true);
    expect(createDiv).toHaveBeenCalledWith({ cls: "ba-citation-warning", text: t.toolFailuresAnswered });
  });

  it("한도에 닿아 답을 쓴 경우는 오류가 아니라 안내로 붙인다", () => {
    const createDiv = vi.fn();
    const contentEl = { createDiv } as unknown as HTMLElement;
    const t = VIEW_I18N.en;

    expect(renderLoopLimit(contentEl, "round-limit-answered", t)).toBe(true);
    expect(createDiv).toHaveBeenCalledWith({
      cls: "ba-citation-warning",
      text: t.toolRoundLimitAnswered(MAX_TOOL_ROUNDS),
    });
  });
});

describe("renderLoopLimit 문맥 한도와 오류", () => {
  it("도구 결과가 한 답에 넘치면, 모은 결과로 답했을 때는 안내를, 못 답했을 때는 오류를 붙인다", () => {
    const createDiv = vi.fn();
    const contentEl = { createDiv } as unknown as HTMLElement;
    const t = VIEW_I18N.en;

    expect(renderLoopLimit(contentEl, "context-limit-answered", t)).toBe(true);
    expect(renderLoopLimit(contentEl, "context-limit", t)).toBe(true);
    // 오류는 채팅 뷰가 오류 문구로 따로 보인다.
    expect(renderLoopLimit(contentEl, "error", t)).toBe(false);
    expect(createDiv.mock.calls).toEqual([
      [{ cls: "ba-citation-warning", text: t.contextLimitAnswered }],
      [{ cls: "ba-error", text: t.contextLimit }],
    ]);
  });

  it("잘린 답 안내는 없앤 최대 토큰 설정을 가리키지 않는다", () => {
    for (const t of Object.values(VIEW_I18N)) expect(t.answerTruncated).not.toMatch(/Max tokens|최대 토큰|最大トークン/);
  });
});
