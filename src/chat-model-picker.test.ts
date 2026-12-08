import { describe, expect, it } from "vitest";
import { getModelDisplayName, setActiveChatModel } from "./chat-model-picker";
import { activeChatModelId } from "./provider-utils";
import { DEFAULT_SETTINGS, type ModelInfo } from "./types";

describe("백엔드별 채팅 모델", () => {
  it("백엔드마다 자기 채팅 모델 필드를 읽고 쓴다", () => {
    const fields = [
      ["bedrock", "bedrockChatModel"],
      ["openai", "openaiChatModel"],
      ["ollama", "ollamaChatModel"],
      ["gemini", "chatModel"],
    ] as const;

    for (const [backend, field] of fields) {
      const settings = { ...DEFAULT_SETTINGS, aiBackend: backend };
      setActiveChatModel(settings, `model-${backend}`);
      expect(settings[field]).toBe(`model-${backend}`);
      expect(activeChatModelId(settings)).toBe(`model-${backend}`);
    }
  });
});

describe("getModelDisplayName", () => {
  it("목록에 있으면 그 이름을, 없으면 ID 의 마지막 마디를 30자까지 보여준다", () => {
    const cached: ModelInfo[] = [{ modelId: "a.b", modelName: "Bee", provider: "bedrock", isProfile: false }];

    expect(getModelDisplayName(cached, "a.b")).toBe("Bee");
    expect(getModelDisplayName([], "us.anthropic.claude-sonnet-4-20250514-v1:0")).toBe("claude-sonnet-4-20250514-v1:0");
    expect(getModelDisplayName([], `x.${"m".repeat(31)}`)).toBe(`${"m".repeat(30)}...`);
  });
});
