import { describe, it, expect } from "vitest";
import {
  trimConversationHistory,
  estimateTokens,
  contextWindowFor,
  maxOutputTokensFor,
  messageTokenBudget,
  estimateTextTokens,
  CHARS_PER_TOKEN,
} from "./token-trimmer";
import type { ConverseMessage, ToolDefinition } from "./types";

// 테스트용 헬퍼: 지정된 길이의 텍스트를 가진 메시지 생성
function makeMessage(role: "user" | "assistant", charLength: number): ConverseMessage {
  const text = "x".repeat(charLength);
  return { role, content: [{ text }] };
}

// 테스트용 헬퍼: user/assistant 쌍을 N개 생성
function makeConversation(pairs: number, charsPerMessage = 100): ConverseMessage[] {
  const messages: ConverseMessage[] = [];
  for (let i = 0; i < pairs; i++) {
    messages.push(makeMessage("user", charsPerMessage));
    messages.push(makeMessage("assistant", charsPerMessage));
  }
  return messages;
}

// 빈 도구 목록 (테스트 단순화)
const emptyTools: ToolDefinition[] = [];

describe("estimateTextTokens", () => {
  it("영문(ASCII)은 2.5자에 한 토큰, 한글·한자·가나는 글자마다 한 토큰으로 센다", () => {
    expect(estimateTextTokens("abcde")).toBe(2);
    expect(estimateTextTokens("가나다")).toBe(3);
    expect(estimateTextTokens("日本語です")).toBe(5);
    expect(estimateTextTokens("가a")).toBe(2);
    expect(estimateTextTokens("")).toBe(0);
  });
});

describe("estimateTokens", () => {
  it("한글 대화는 글자 수보다 적게 세지 않는다. Claude 는 한글을 글자마다 한 토큰 꼴로 쓴다", () => {
    const messages: ConverseMessage[] = [{ role: "user", content: [{ text: "가".repeat(1_000) }] }];

    expect(estimateTokens(messages)).toBeGreaterThanOrEqual(1_000);
  });

  it("메시지 배열의 토큰 수를 추정한다", () => {
    const messages = [makeMessage("user", 100)];
    const tokens = estimateTokens(messages);
    // JSON.stringify 길이 / CHARS_PER_TOKEN (올림)
    const expected = Math.ceil(JSON.stringify(messages).length / CHARS_PER_TOKEN);
    expect(tokens).toBe(expected);
  });

  it("빈 배열은 최소 토큰을 반환한다", () => {
    const tokens = estimateTokens([]);
    expect(tokens).toBeGreaterThan(0); // "[]" → 1 토큰
  });
});

describe("trimConversationHistory", () => {
  it("토큰 한도 이내면 메시지를 제거하지 않는다", () => {
    const messages = makeConversation(3, 100);
    const originalLength = messages.length;
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    expect(messages.length).toBe(originalLength);
  });

  it("토큰 한도 초과 시 오래된 메시지부터 제거한다", () => {
    // 매우 큰 메시지를 많이 생성하여 200K * 0.8 = 160K 토큰 초과 유도
    // 160K 토큰 ≈ 640K 문자 (4자/토큰)
    // 각 메시지 50K 문자 × 20개 = 1M 문자 ≈ 250K 토큰
    const messages = makeConversation(10, 50000);
    const originalLength = messages.length;
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    // 메시지가 줄어들어야 함
    expect(messages.length).toBeLessThan(originalLength);
  });

  it("최소 2개 메시지(마지막 user+assistant 쌍)는 유지한다", () => {
    // 극단적으로 큰 메시지 2개만 있는 경우
    const messages: ConverseMessage[] = [
      makeMessage("user", 500000),
      makeMessage("assistant", 500000),
    ];
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    // 최소 2개는 유지
    expect(messages.length).toBe(2);
  });

  it("둘만 남아도 예산을 넘고 첫 메시지가 assistant 면, assistant 를 지워 이번 질문만 보낸다", () => {
    // 예전에는 [assistant, user] 로 보냈다. Bedrock 은 첫 메시지가 assistant 면 요청을 거절한다.
    const messages = [makeMessage("user", 100_000), makeMessage("assistant", 100_000), makeMessage("user", 100)];

    trimConversationHistory(messages, messageTokenBudget(emptyTools, 1_000));

    expect(messages.map((m) => m.role)).toEqual(["user"]);
  });

  it("트리밍 후 첫 메시지가 user 역할이어야 한다", () => {
    // assistant로 시작하는 메시지 배열 (비정상 상태 시뮬레이션)
    // 큰 메시지를 넣어 트리밍이 발생하도록 함
    const messages: ConverseMessage[] = [
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 50000),
      makeMessage("assistant", 50000),
      makeMessage("user", 100),
      makeMessage("assistant", 100),
    ];
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    // 첫 메시지는 반드시 user여야 함
    expect(messages[0].role).toBe("user");
  });

  it("도구 정의가 클수록 메시지에 사용 가능한 토큰이 줄어든다", () => {
    // 큰 도구 정의 생성
    const bigTools: ToolDefinition[] = Array.from({ length: 50 }, (_, i) => ({
      name: `tool_${i}`,
      description: "A".repeat(2000),
      input_schema: { type: "object", properties: { input: { type: "string", description: "B".repeat(1000) } } },
    }));

    const messagesWithSmallTools = makeConversation(10, 50000);
    const messagesWithBigTools = makeConversation(10, 50000);

    trimConversationHistory(messagesWithSmallTools, messageTokenBudget(emptyTools));
    trimConversationHistory(messagesWithBigTools, messageTokenBudget(bigTools));

    // 큰 도구 정의가 있으면 더 많은 메시지가 제거됨
    expect(messagesWithBigTools.length).toBeLessThanOrEqual(messagesWithSmallTools.length);
  });

  it("메시지가 2개 이하면 트리밍하지 않는다", () => {
    const messages: ConverseMessage[] = [
      makeMessage("user", 100),
    ];
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    expect(messages.length).toBe(1);
  });

  it("빈 메시지 배열은 그대로 유지된다", () => {
    const messages: ConverseMessage[] = [];
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    expect(messages.length).toBe(0);
  });
});


/**
 * Property 1: Fault Condition - 토큰 추정 비율 일관성
 * estimateTokens()와 updateContextRing()이 동일한 CHARS_PER_TOKEN 비율을 사용하는지 확인
 *
 * **Validates: Requirements 2.8**
 */
describe("토큰 추정 비율 일관성 (Property 1: Fault Condition)", () => {
  it("CHARS_PER_TOKEN이 2.5이어야 한다", () => {
    expect(CHARS_PER_TOKEN).toBe(2.5);
  });

  it("estimateTokens()가 CHARS_PER_TOKEN 비율을 사용한다", () => {
    const messages = [makeMessage("user", 250)];
    const result = estimateTokens(messages);
    // 수동으로 기대값 계산: JSON.stringify 길이 / CHARS_PER_TOKEN (올림)
    const jsonLength = JSON.stringify(messages).length;
    const expected = Math.ceil(jsonLength / CHARS_PER_TOKEN);
    expect(result).toBe(expected);
  });

  it("동일 텍스트에 대해 토큰 추정 결과가 일관된다 (동일 입력 → 동일 출력)", () => {
    const messages = [
      makeMessage("user", 500),
      makeMessage("assistant", 300),
    ];
    const firstEstimate = estimateTokens(messages);
    const secondEstimate = estimateTokens(messages);
    expect(firstEstimate).toBe(secondEstimate);
  });

  it("다양한 길이의 텍스트에서 CHARS_PER_TOKEN 비율이 일관되게 적용된다", () => {
    const testCases = [10, 100, 1000, 10000];
    for (const charLength of testCases) {
      const messages = [makeMessage("user", charLength)];
      const result = estimateTokens(messages);
      const jsonLength = JSON.stringify(messages).length;
      const expected = Math.ceil(jsonLength / CHARS_PER_TOKEN);
      expect(result).toBe(expected);
    }
  });
});

/**
 * B5: 커스텀 컨텍스트 윈도우 파라미터 테스트
 * contextWindow 파라미터를 통해 동적으로 컨텍스트 윈도우 크기를 설정할 수 있는지 확인
 *
 * **Validates: Requirements REQ-B5**
 */
describe("커스텀 컨텍스트 윈도우 (B5: CONTEXT_WINDOW 동적 설정)", () => {
  it("기본값(200K) — 파라미터 미전달 시 기존 동작과 동일", () => {
    const messages = makeConversation(3, 100);
    const originalLength = messages.length;
    // contextWindow 파라미터 없이 호출
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    expect(messages.length).toBe(originalLength);
  });

  it("작은 컨텍스트 윈도우 전달 시 더 많은 메시지가 트리밍된다", () => {
    // 기본 200K로 트리밍
    const messagesDefault = makeConversation(10, 50000);
    trimConversationHistory(messagesDefault, messageTokenBudget(emptyTools));

    // 작은 50K 윈도우로 트리밍
    const messagesSmall = makeConversation(10, 50000);
    trimConversationHistory(messagesSmall, messageTokenBudget(emptyTools, 50_000));

    // 작은 윈도우에서 더 많이 트리밍되어야 함
    expect(messagesSmall.length).toBeLessThanOrEqual(messagesDefault.length);
  });

  it("큰 컨텍스트 윈도우 전달 시 더 적은 메시지가 트리밍된다", () => {
    // 기본 200K로 트리밍
    const messagesDefault = makeConversation(10, 50000);
    trimConversationHistory(messagesDefault, messageTokenBudget(emptyTools));

    // 큰 500K 윈도우로 트리밍
    const messagesBig = makeConversation(10, 50000);
    trimConversationHistory(messagesBig, messageTokenBudget(emptyTools, 500_000));

    // 큰 윈도우에서 더 많은 메시지가 유지되어야 함
    expect(messagesBig.length).toBeGreaterThanOrEqual(messagesDefault.length);
  });

  it("매우 작은 컨텍스트 윈도우에서도 최소 2개 메시지는 유지된다", () => {
    const messages = makeConversation(5, 10000);
    // 극단적으로 작은 윈도우 (1K 토큰)
    trimConversationHistory(messages, messageTokenBudget(emptyTools, 1_000));
    // MIN_MESSAGES = 2
    expect(messages.length).toBeGreaterThanOrEqual(2);
  });

  it("컨텍스트 윈도우 내 메시지는 트리밍되지 않는다", () => {
    // 작은 메시지 3쌍 (총 ~600자 ≈ 240토큰)
    const messages = makeConversation(3, 100);
    const originalLength = messages.length;
    // 충분히 큰 윈도우
    trimConversationHistory(messages, messageTokenBudget(emptyTools, 100_000));
    expect(messages.length).toBe(originalLength);
  });
});

/**
 * Property 2: Preservation - trimConversationHistory() 동작 보존
 * 토큰 추정 변경 후에도 컨텍스트 윈도우 초과 방지 로직이 정상 동작하는지 확인
 *
 * **Validates: Requirements 3.9**
 */
describe("trimConversationHistory() 동작 보존 (Property 2: Preservation)", () => {
  it("토큰 한도 초과 시 메시지를 올바르게 트리밍한다", () => {
    // CHARS_PER_TOKEN=2.5 기준: 160K 토큰 ≈ 400K 문자
    // 각 메시지 50K 문자 × 20개 = 1M 문자 ≈ 400K 토큰 → 초과
    const messages = makeConversation(10, 50000);
    const originalLength = messages.length;
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    expect(messages.length).toBeLessThan(originalLength);
  });

  it("최소 2개 메시지(마지막 user+assistant 쌍)는 항상 유지한다", () => {
    // 극단적으로 큰 메시지로 트리밍 유도
    const messages: ConverseMessage[] = [
      makeMessage("user", 800000),
      makeMessage("assistant", 800000),
    ];
    trimConversationHistory(messages, messageTokenBudget(emptyTools));
    // 최소 2개는 유지되어야 함
    expect(messages.length).toBe(2);
  });

  it("트리밍 후 전체 토큰이 컨텍스트 윈도우 한도 이내이거나 최소 메시지만 남는다", () => {
    const messages = makeConversation(15, 40000);
    trimConversationHistory(messages, messageTokenBudget(emptyTools));

    const currentTokens = estimateTokens(messages);
    // 200K * 0.8 = 160K 토큰 한도 (도구 없으므로 예약 토큰 3000만 차감)
    const maxTokens = 200000 * 0.8 - 3000;

    // 트리밍 후 한도 이내이거나, 최소 메시지(2개)만 남아야 함
    const withinLimit = currentTokens <= maxTokens;
    const atMinimum = messages.length <= 2;
    expect(withinLimit || atMinimum).toBe(true);
  });
});

describe("contextWindowFor", () => {
  // 모두 200K 로 두면 128K 모델은 긴 대화가 잘리지 않고 요청째 거절된다.
  it.each([
    ["gemini-2.5-flash", 1_048_576],
    ["gpt-4o-mini", 128_000],
    ["gpt-4.1", 1_047_576],
    ["gpt-5-mini", 400_000],
    ["o3-mini", 200_000],
    ["global.anthropic.claude-sonnet-4-5-20250929-v1:0", 200_000],
    ["global.anthropic.claude-opus-4-5-20251101-v1:0", 200_000],
    // Bedrock 모델 카드: Claude 5.x 는 1M, GPT-6 계열은 1,050,000 토큰
    ["global.anthropic.claude-opus-5-5", 1_000_000],
    ["us.anthropic.claude-sonnet-5-5-v1:0", 1_000_000],
    ["global.anthropic.claude-haiku-5-5", 1_000_000],
    ["global.anthropic.claude-fable-5-2", 1_000_000],
    ["global.openai.gpt-6-luna", 1_050_000],
    ["openai.gpt-6.2-astra", 1_050_000],
    ["gpt-6-sol", 1_050_000],
    ["amazon.nova-pro-v1:0", 300_000],
    ["us.meta.llama3-3-70b-instruct-v1:0", 128_000],
    ["my-local-model", 128_000],
  ])("%s 는 %i 토큰", (model, expected) => {
    expect(contextWindowFor(model)).toBe(expected);
  });
});

describe("첨부 파일의 토큰 추정", () => {
  const text = (role: "user" | "assistant", t: string): ConverseMessage => ({ role, content: [{ text: t }] });
  const withAttachment = (block: unknown): ConverseMessage => ({ role: "user", content: [{ text: "이 파일 봐줘" }, block] });
  const pdf = (bytes: number) => ({ document: { format: "pdf", name: "a", source: { bytes: new Uint8Array(bytes) } } });
  const image = (bytes: number) => ({ image: { format: "png", source: { bytes: new Uint8Array(bytes) } } });

  it("첨부 바이트를 글자로 세지 않는다. 200KB PDF 는 수천 토큰이다", () => {
    const tokens = estimateTokens([withAttachment(pdf(200_000))]);

    expect(tokens).toBeGreaterThan(1_000);
    expect(tokens).toBeLessThan(10_000);
  });

  it("이미지는 크기와 상관없이 한 장에 정해진 토큰으로 센다", () => {
    expect(estimateTokens([withAttachment(image(3_000_000))])).toBeLessThan(2_000);
  });

  it("PDF 를 붙여도 앞 대화를 지우지 않는다", () => {
    const messages = [
      text("user", "첫 질문"), text("assistant", "첫 답"),
      text("user", "둘째 질문"), text("assistant", "둘째 답"),
      withAttachment(pdf(200_000)),
    ];

    trimConversationHistory(messages, messageTokenBudget(emptyTools, 200_000));

    expect(messages).toHaveLength(5);
  });
});

describe("messageTokenBudget", () => {
  it("문맥 한도의 80% 에서 시스템 프롬프트·도구 몫을 뺀다", () => {
    expect(messageTokenBudget(emptyTools, 1_000_000, 32_000)).toBe(800_000 - 3_000);
  });

  it("출력 몫(최대 토큰)을 빼면 더 작을 때는 그 값을 쓴다. 입력과 출력은 같은 한도를 나눠 쓴다", () => {
    expect(messageTokenBudget(emptyTools, 128_000, 32_000)).toBe(96_000 - 3_000);
  });

  it("시스템 프롬프트가 기본 예약(3,000토큰)보다 크면 실제 크기만큼 뺀다", () => {
    expect(messageTokenBudget(emptyTools, 1_000_000, 128_000, 10_000)).toBe(800_000 - 10_000);
    expect(messageTokenBudget(emptyTools, 1_000_000, 128_000, 1_000)).toBe(800_000 - 3_000);
  });

  it("대화 자르기도 출력 몫을 뺀 한도를 따른다", () => {
    // 메시지당 약 4,000토큰 × 20개 = 80,000토큰. 128K 의 80% 안이지만 출력 64K 를 빼면 넘친다.
    const messages = makeConversation(10, 10_000);

    trimConversationHistory(messages, messageTokenBudget(emptyTools, 128_000, 64_000));

    expect(estimateTokens(messages)).toBeLessThanOrEqual(128_000 - 64_000 - 3_000);
  });
});

describe("maxOutputTokensFor", () => {
  it("모델 이름으로 최대 출력 토큰을 어림한다. 모르는 모델은 32,000 이다", () => {
    // 모델 ID 를 토큰 함수 이름과 한 줄에 두지 않는다. GitGuardian 이 공개 모델 ID 를 토큰 값으로 오인했다.
    const cases: Array<[string, number]> = [
      ["global.anthropic.claude-opus-5-5", 128_000],
      ["global.anthropic.claude-opus-4-5-20251101-v1:0", 64_000],
      ["global.openai.gpt-6-luna", 128_000],
      ["gpt-5.1", 128_000],
      ["o3", 100_000],
      ["gemini-4-neon", 65_536],
      ["llama3.2", 32_000],
    ];
    for (const [model, expected] of cases) expect(maxOutputTokensFor(model)).toBe(expected);
  });
});
