import { describe, expect, it } from "vitest";
import { buildConverseMessages, chatReadLimits, chatTokenBudget, hasWebSearchMcp, trimMessages } from "./chat-request";
import { VIEW_I18N } from "./chat-view-i18n";
import { estimateTokens } from "./token-trimmer";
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

  it("지난 턴의 도구 기록과 첨부 경로를 그 턴의 글로 펼치고, 예전 첨부 내용은 다시 보내지 않는다", () => {
    const t = VIEW_I18N.en;
    const messages: ChatMessage[] = [
      { role: "user", content: "고쳐 줘", timestamp: 1, attachments: ["a.md"] },
      { role: "assistant", content: "고쳤습니다", timestamp: 2, toolCalls: [{ name: "edit_note", input: "a.md", result: "Edited" }] },
      { role: "user", content: "다음", timestamp: 3 },
    ];

    const result = buildConverseMessages({ messages, contextPrefix: "", attachedBinaryFiles: new Map(), backend: "ollama", t });
    const text = (i: number) => (result[i].content[0] as { text: string }).text;

    expect(text(0)).toBe(`고쳐 줘\n\n${t.memoryAttachments("a.md")}`);
    expect(text(1)).toContain(`고쳤습니다\n\n${t.memoryToolsHeader}`);
    expect(text(1)).toContain("- edit_note(a.md): Edited");
    // 공급자별 도구 블록은 다시 보내지 않는다. 모두 일반 텍스트 한 덩어리다.
    expect(result.map((m) => m.content.length)).toEqual([1, 1, 1]);
    expect(text(2)).toBe("다음");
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
  it("이번 답의 도구 결과(read_notes 한 번 몫)가 들어갈 자리를 남기고 지난 대화를 덜어낸다", () => {
    // 128K 모델. 예전에는 지난 대화가 대화 예산을 다 채워, 긴 세션에서 노트를 읽자마자 문맥 한도에 닿았다.
    const settings = { ...DEFAULT_SETTINGS, aiBackend: "openai" as const, openaiChatModel: "gpt-4o-mini" };
    const messages = Array.from({ length: 7 }, (_, i): ConverseMessage => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: [{ text: "가".repeat(10_000) }],
    }));

    trimMessages(messages, [], settings);

    expect(estimateTokens(messages)).toBeLessThanOrEqual(chatTokenBudget(settings, []) - chatReadLimits(settings).bundleChars);
    expect(messages[0].role).toBe("user");
  });

  // 40K 토큰짜리 메시지 5개(약 200K 토큰). 200K 로 고정하면 1M 모델도 대화가 잘린다.
  const longConversation = (): ConverseMessage[] =>
    (["user", "assistant", "user", "assistant", "user"] as const).map((role) => ({
      role,
      content: [{ text: "가".repeat(40_000) }],
    }));

  it("지금 고른 모델의 컨텍스트 한도에 맞춰 자른다", () => {
    const onGemini = longConversation();
    const onSmallModel = longConversation();

    trimMessages(onGemini, [], { ...DEFAULT_SETTINGS, aiBackend: "gemini", chatModel: "gemini-2.5-flash" });
    trimMessages(onSmallModel, [], { ...DEFAULT_SETTINGS, aiBackend: "openai", openaiChatModel: "gpt-4o-mini" });

    expect(onGemini).toHaveLength(5);
    expect(onSmallModel.length).toBeLessThan(3);
  });

  it("지난 답의 도구 기록도 보내는 글에 들어가므로 자를 때 함께 센다", () => {
    // 본문은 짧아도 기록이 쌓이면 한도를 넘는다. 기록을 빼고 세면 요청이 거절된다.
    const toolCalls = Array.from({ length: 10 }, () => ({ name: "read_note", input: "a.md", result: "가".repeat(1000) }));
    const messages: ChatMessage[] = Array.from({ length: 60 }, (_, i): ChatMessage => i % 2 === 0
      ? { role: "user", content: "질문", timestamp: i }
      : { role: "assistant", content: "답", timestamp: i, toolCalls });
    const converse = buildConverseMessages({ messages, contextPrefix: "", attachedBinaryFiles: new Map(), backend: "openai", t: VIEW_I18N.en });

    trimMessages(converse, [], { ...DEFAULT_SETTINGS, aiBackend: "openai", openaiChatModel: "gpt-4o-mini" });

    expect(converse.length).toBeLessThan(messages.length);
  });
});

describe("chatReadLimits", () => {
  it("고른 모델의 문맥이 클수록 노트·첨부를 더 많이 읽는다", () => {
    const onBedrock = (bedrockChatModel: string) => chatReadLimits({ ...DEFAULT_SETTINGS, aiBackend: "bedrock", bedrockChatModel });

    const big = onBedrock("global.anthropic.claude-opus-5-5");
    const legacy = onBedrock("global.anthropic.claude-opus-4-5-20251101-v1:0");

    expect(big.noteChars).toBeGreaterThan(legacy.noteChars);
    expect(big.bundleChars).toBeGreaterThan(big.noteChars);
  });
});

describe("chatTokenBudget", () => {
  it("시스템 프롬프트(사용자 추가 지침·스킬 포함)의 실제 크기를 뺀다", () => {
    const settings = { ...DEFAULT_SETTINGS, aiBackend: "openai" as const, openaiChatModel: "gpt-6-luna" };

    const plain = chatTokenBudget(settings, []);
    const withLongPrompt = chatTokenBudget({ ...settings, systemPrompt: "가".repeat(20_000) }, []);

    expect(plain - withLongPrompt).toBeGreaterThanOrEqual(20_000);
  });

  it("입력과 출력이 한도를 나눠 쓰는 모델은 모델의 최대 출력 몫을 남긴다", () => {
    // GPT-5: 문맥 400K 중 출력 128K. 최대 출력을 다 쓸 수 있게 입력은 272K 안쪽이어야 한다.
    const budget = chatTokenBudget({ ...DEFAULT_SETTINGS, aiBackend: "openai", openaiChatModel: "gpt-5.1" }, []);

    expect(budget).toBeLessThanOrEqual(400_000 - 128_000);
  });
});
