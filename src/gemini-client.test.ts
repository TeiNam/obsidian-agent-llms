import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type ConverseMessage, type GeminiAssistantSettings } from "./types";

// 비스트리밍 호출(listModels/getEmbedding/converseLight/폴백)은 Obsidian requestUrl 을 쓴다.
const { requestUrlMock } = vi.hoisted(() => ({ requestUrlMock: vi.fn() }));
vi.mock("obsidian", () => ({ requestUrl: requestUrlMock }));

import { GeminiClient } from "./gemini-client";

const KEY = "AIza-test-key-0000";
const QUESTION: ConverseMessage[] = [{ role: "user", content: [{ text: "안녕" }] }];

function makeSettings(): GeminiAssistantSettings {
  return {
    ...DEFAULT_SETTINGS,
    aiBackend: "gemini",
    geminiApiKey: KEY,
    chatModel: "gemini-3-flash-preview",
    embeddingModel: "gemini-embedding-001",
  };
}

/** SSE 한 줄짜리 스트리밍 응답 */
function streamResponse(text: string): Response {
  const line = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] })}\n\n`;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(line));
      controller.close();
    },
  });
  return { ok: true, status: 200, text: async () => "", body } as unknown as Response;
}

function errorResponse(status: number, body: string): Response {
  return { ok: false, status, text: async () => body, body: null } as unknown as Response;
}

beforeEach(() => {
  requestUrlMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// 도구 라운드 한도에서 마지막 답을 받을 때, 지시를 마지막 도구 결과 메시지에 붙인다(agent-loop.ts).
describe("GeminiClient: 한도 마지막 턴", () => {
  it("도구 결과와 지시가 한 user 턴에 있으면 functionResponse 뒤에 text 파트로 보낸다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse("답"));
    vi.stubGlobal("fetch", fetchMock);
    const limitTurn: ConverseMessage[] = [
      {
        role: "user",
        content: [
          { toolResult: { toolUseId: "t1", name: "read_note", content: [{ text: "본문" }] } },
          { text: "지시" },
        ],
      },
    ];

    await new GeminiClient(makeSettings()).converse(limitTurn, []);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents.at(-1)).toEqual({
      role: "user",
      parts: [{ functionResponse: { name: "read_note", response: { result: "본문" } } }, { text: "지시" }],
    });
  });
});

describe("GeminiClient: API 키 전달", () => {
  // URL 쿼리에 넣으면 개발자 도구의 네트워크 기록과 오류 로그에 키가 그대로 남는다.
  it("스트리밍 요청은 키를 URL 이 아니라 x-goog-api-key 헤더로 보낸다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse("반가워요"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new GeminiClient(makeSettings()).converse(QUESTION, []);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain(KEY);
    expect(init.headers["x-goog-api-key"]).toBe(KEY);
    expect(result.contentBlocks).toEqual([{ type: "text", text: "반가워요" }]);
  });

  it("모델 목록·임베딩·경량 호출도 키를 헤더로만 보낸다", async () => {
    requestUrlMock.mockResolvedValue({
      status: 200,
      json: { models: [], embedding: { values: [0.1] }, candidates: [{ content: { parts: [{ text: "{}" }] } }] },
    });
    const client = new GeminiClient(makeSettings());

    await client.listModels();
    await client.getEmbedding("본문");
    await client.converseLight("질문");

    expect(requestUrlMock).toHaveBeenCalledTimes(3);
    for (const [request] of requestUrlMock.mock.calls) {
      expect(request.url).not.toContain(KEY);
      expect(request.headers["x-goog-api-key"]).toBe(KEY);
    }
  });
});

describe("GeminiClient: 스트리밍 실패", () => {
  it("4xx(잘못된 키·할당량 초과)는 다시 보내지 않고 서버가 준 오류를 그대로 알린다", async () => {
    // 예전에는 비스트리밍으로 한 번 더 보내 진짜 오류 메시지를 가렸다.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(errorResponse(400, "API key not valid")));

    await expect(new GeminiClient(makeSettings()).converse(QUESTION, [])).rejects.toThrow(/400.*API key not valid/);
    expect(requestUrlMock).not.toHaveBeenCalled();
  });

  it("네트워크 오류나 5xx 는 비스트리밍으로 한 번 다시 보낸다", async () => {
    requestUrlMock.mockResolvedValue({
      status: 200,
      json: { candidates: [{ content: { parts: [{ text: "대체 응답" }] }, finishReason: "STOP" }] },
    });
    const client = new GeminiClient(makeSettings());

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(client.converse(QUESTION, [])).resolves.toMatchObject({ contentBlocks: [{ type: "text", text: "대체 응답" }] });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(errorResponse(503, "overloaded")));
    await expect(client.converse(QUESTION, [])).resolves.toMatchObject({ contentBlocks: [{ type: "text", text: "대체 응답" }] });
    expect(requestUrlMock).toHaveBeenCalledTimes(2);
  });
});

describe("GeminiClient.listModels: 채팅 모델 목록", () => {
  const model = (id: string, methods = ["generateContent"]) => ({
    name: `models/${id}`,
    displayName: id,
    supportedGenerationMethods: methods,
  });

  it("Gemini 3 이상 채팅 모델(4 세대 이름 포함)을 새 버전부터 보이고 비채팅·구버전은 뺀다", async () => {
    requestUrlMock.mockResolvedValue({
      status: 200,
      json: {
        models: [
          model("gemini-3.5-flash-lite"),
          model("gemini-4-neon"),
          model("gemini-2.5-flash-lite"),
          model("gemini-3.8-flash"),
          model("gemini-4-hydrogen"),
          model("gemini-3.8-flash-tts"),
          model("gemini-4-live"),
          model("gemini-3.5-transcribe"),
          model("gemini-3.5-live-translate-preview"),
          model("gemini-3.1-flash-image"),
          model("gemini-nano-banana-3"),
          model("gemini-embedding-2", ["embedContent"]),
        ],
      },
    });

    const models = await new GeminiClient(makeSettings()).listModels();

    expect(models.map((m) => m.modelId)).toEqual([
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
    ]);
  });
});

// 최대 토큰 설정을 없앴다. 채팅은 모델이 낼 수 있는 만큼 답한다(Gemini 는 값을 빼면 모델 최대값을 쓴다).
describe("GeminiClient: 출력 상한", () => {
  it("채팅 요청에는 maxOutputTokens 를 싣지 않는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse("답"));
    vi.stubGlobal("fetch", fetchMock);

    await new GeminiClient(makeSettings()).converse(QUESTION, []);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.generationConfig?.maxOutputTokens).toBeUndefined();
  });

  it("경량 호출은 기본 1024, null 을 주면 maxOutputTokens 를 싣지 않는다", async () => {
    requestUrlMock.mockResolvedValue({ status: 200, json: { candidates: [{ content: { parts: [{ text: "{}" }] } }] } });
    const client = new GeminiClient(makeSettings());

    await client.converseLight("질문");
    await client.converseLight("질문", "s", null);

    const bodies = requestUrlMock.mock.calls.map(([request]) => JSON.parse(request.body));
    expect(bodies[0].generationConfig.maxOutputTokens).toBe(1024);
    expect(bodies[1].generationConfig?.maxOutputTokens).toBeUndefined();
  });
});
