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
