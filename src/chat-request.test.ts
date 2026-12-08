import { describe, expect, it } from "vitest";
import { buildConverseMessages, hasWebSearchMcp, trimMessages } from "./chat-request";
import { VIEW_I18N } from "./chat-view-i18n";
import { DEFAULT_SETTINGS, type ChatMessage, type ConverseMessage } from "./types";

describe("buildConverseMessages", () => {
  it("첨부 컨텍스트와 이미지는 마지막 질문의 복사본에만 붙이고, 백엔드가 못 받는 형식은 뺀다", () => {
    const messages: ChatMessage[] = [
      { role: "user", content: "첫 질문", timestamp: 1 },
      { role: "assistant", content: "답", timestamp: 2 },
      { role: "user", content: "둘째 질문", timestamp: 3 },
    ];

    const result = buildConverseMessages({
      messages,
      contextPrefix: "[첨부]\n\n",
      attachedBinaryFiles: new Map([["shot.png", new ArrayBuffer(2)], ["report.docx", new ArrayBuffer(2)]]),
      backend: "gemini",
      t: VIEW_I18N.en,
    });

    expect(result.map((m) => m.content.length)).toEqual([1, 1, 2]);
    expect(result[0].content[0]).toEqual({ text: "첫 질문" });
    // 이미지 블록은 질문 앞에 온다. docx 는 Gemini 가 받지 못해 빠진다.
    expect(result[2].content[0]).toMatchObject({ image: { format: "png" } });
    expect(result[2].content[1]).toEqual({ text: "[첨부]\n\n둘째 질문" });
    // 대화 기록 원본은 그대로다.
    expect(messages[2].content).toBe("둘째 질문");
  });
});

describe("hasWebSearchMcp", () => {
  it("서버나 도구 이름에 fetch·exa·brave 가 든 MCP 도구가 있어야 웹 검색을 켤 수 있다", () => {
    const withTools = (tools: object[]) =>
      ({ mcpManager: { getAllTools: () => tools } }) as unknown as Parameters<typeof hasWebSearchMcp>[0];

    expect(hasWebSearchMcp(withTools([{ name: "mcp__web__search", _mcpServer: "Brave-Search" }]))).toBe(true);
    expect(hasWebSearchMcp(withTools([{ name: "read_note" }]))).toBe(false);
    expect(hasWebSearchMcp({ mcpManager: null })).toBe(false);
  });
});

describe("trimMessages", () => {
  // 40K 토큰짜리 메시지 5개(약 200K 토큰). 200K 로 고정하면 1M 모델도 대화가 잘린다.
  const longConversation = (): ConverseMessage[] =>
    (["user", "assistant", "user", "assistant", "user"] as const).map((role) => ({
      role,
      content: [{ text: "가".repeat(100_000) }],
    }));

  it("지금 고른 모델의 컨텍스트 한도에 맞춰 자른다", () => {
    const onGemini = longConversation();
    const onSmallModel = longConversation();

    trimMessages(onGemini, [], { ...DEFAULT_SETTINGS, aiBackend: "gemini", chatModel: "gemini-2.5-flash" });
    trimMessages(onSmallModel, [], { ...DEFAULT_SETTINGS, aiBackend: "openai", openaiChatModel: "gpt-4o-mini" });

    expect(onGemini).toHaveLength(5);
    expect(onSmallModel.length).toBeLessThan(3);
  });
});
