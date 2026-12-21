import { describe, it, expect, vi, beforeEach } from "vitest";

// 보낸 Converse 입력만 모은다. 응답은 오류로 돌려 네트워크에 닿지 않게 한다.
const sent = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: class {
    send(command: { input: Record<string, unknown> }): Promise<never> {
      sent.push(command.input);
      return Promise.reject(new Error("테스트: 보내지 않음"));
    }
  },
  ConverseCommand: class {
    constructor(readonly input: unknown) {}
  },
  ConverseStreamCommand: class {
    constructor(readonly input: unknown) {}
  },
  InvokeModelCommand: class {},
}));
vi.mock("@aws-sdk/client-bedrock", () => ({
  BedrockClient: class {},
  ListInferenceProfilesCommand: class {},
  ListFoundationModelsCommand: class {},
}));

import { BedrockClient } from "./bedrock-client";
import { DEFAULT_SETTINGS, type ConverseMessage, type GeminiAssistantSettings } from "./types";

const settings: GeminiAssistantSettings = {
  ...DEFAULT_SETTINGS,
  aiBackend: "bedrock",
  bedrockAuthMode: "apiKey",
  bedrockChatModel: "global.anthropic.claude-opus-5-5",
};
const QUESTION: ConverseMessage[] = [{ role: "user", content: [{ text: "질문" }] }];

// 최대 토큰 설정을 없앴다. Converse 는 maxTokens 를 빼면 모델의 최대 출력을 쓴다(API 문서).
describe("BedrockClient 출력 상한", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it("채팅 요청(스트리밍과 폴백)에는 maxTokens 를 싣지 않는다", async () => {
    await expect(new BedrockClient(settings).converse(QUESTION, [])).rejects.toThrow();

    expect(sent).toHaveLength(2);
    for (const input of sent) expect(input.inferenceConfig).toBeUndefined();
  });

  it("경량 호출은 기본 1024, null 을 주면 maxTokens 를 싣지 않는다", async () => {
    const client = new BedrockClient(settings);

    await expect(client.converseLight("p", "s")).rejects.toThrow();
    await expect(client.converseLight("p", "s", null)).rejects.toThrow();

    expect(sent[0].inferenceConfig).toEqual({ maxTokens: 1024 });
    expect(sent[1].inferenceConfig).toBeUndefined();
  });
});
