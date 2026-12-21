import { describe, expect, it } from "vitest";
import { estimateContextTokens } from "./context-ring";
import { CHARS_PER_TOKEN } from "./token-trimmer";
import { DEFAULT_READ_LIMITS } from "./note-reader";
import { VIEW_I18N } from "./chat-view-i18n";
import type { ChatMessage } from "./types";

describe("estimateContextTokens", () => {
  const limits = DEFAULT_READ_LIMITS;

  it("긴 텍스트 첨부는 보내는 만큼만 세고, 이미지는 765토큰, 문서는 바이트/3으로 어림한다", () => {
    const tokens = estimateContextTokens({
      messages: [{ role: "user", content: "a".repeat(10), timestamp: 0 }],
      // 한도를 넘는 부분은 보내지 않으므로 세지 않는다.
      attachedFiles: new Map([["long.md", "x".repeat(limits.noteChars + 500)]]),
      // 확장자는 대소문자를 가리지 않는다.
      attachedBinaryFiles: new Map([["shot.PNG", new ArrayBuffer(1)], ["paper.pdf", new ArrayBuffer(30)]]),
      limits,
      input: "hi",
      systemPrompt: "sys",
      t: VIEW_I18N.en,
    });

    const chars = 10 + limits.noteChars + 765 * CHARS_PER_TOKEN + 30 / 3 + 2 + 3;
    expect(tokens).toBe(Math.ceil(chars / CHARS_PER_TOKEN));
  });

  it("한글은 글자마다 한 토큰으로 센다", () => {
    const tokens = estimateContextTokens({
      messages: [{ role: "user", content: "가".repeat(1_000), timestamp: 0 }],
      attachedFiles: new Map(), attachedBinaryFiles: new Map(), limits, input: "", systemPrompt: "", t: VIEW_I18N.en,
    });

    expect(tokens).toBe(1_000);
  });

  it("대화 기록의 도구 기록도 모델에 보내는 만큼 센다", () => {
    const answer: ChatMessage = {
      role: "assistant", content: "답", timestamp: 0,
      toolCalls: [{ name: "read_note", input: "a.md", result: "가".repeat(1000) }],
    };

    const tokens = estimateContextTokens({
      messages: [answer], attachedFiles: new Map(), attachedBinaryFiles: new Map(), limits, input: "", systemPrompt: "", t: VIEW_I18N.en,
    });

    expect(tokens).toBeGreaterThan(1000 / CHARS_PER_TOKEN);
  });
});
