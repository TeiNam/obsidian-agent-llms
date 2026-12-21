import { describe, expect, it } from "vitest";
import { estimateContextTokens } from "./context-ring";
import { CHARS_PER_TOKEN, attachmentTokenEstimate } from "./token-trimmer";
import { DEFAULT_READ_LIMITS } from "./note-reader";
import { VIEW_I18N } from "./chat-view-i18n";
import type { ChatMessage } from "./types";

describe("estimateContextTokens", () => {
  const limits = DEFAULT_READ_LIMITS;

  it("긴 텍스트 첨부는 보내는 만큼만 세고, 이미지·문서는 대화 자르기와 같은 잣대로 어림한다", () => {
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

    // 예전에는 문서를 바이트/7.5 로 세어, 1MB PDF 하나로 고리가 가득 찼지만 실제로 보낼 때는 바이트/40 으로 셌다.
    const textTokens = Math.ceil((10 + limits.noteChars + 2 + 3) / CHARS_PER_TOKEN);
    expect(tokens).toBe(textTokens + attachmentTokenEstimate("image", 1) + attachmentTokenEstimate("document", 30));
    expect(attachmentTokenEstimate("image", 1)).toBe(1_600);
    expect(attachmentTokenEstimate("document", 30)).toBe(1);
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
