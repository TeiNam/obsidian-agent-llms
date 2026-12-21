import { beforeEach, describe, expect, it, vi } from "vitest";

// /api/ps·/api/generate 는 obsidian 의 requestUrl 로 부른다. 나머지 obsidian 대역은 그대로 쓴다.
const { requestUrlMock } = vi.hoisted(() => ({ requestUrlMock: vi.fn() }));
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestUrl: requestUrlMock,
}));

import { knownOllamaContext, ollamaAnswerTokens, refreshOllamaContext } from "./ollama-context";
import { chatTokenBudget, getModelContextWindow, smallOllamaContext, trimMessages } from "./chat-request";
import { buildSystemPrompt } from "./system-prompt";
import { TOOLS } from "./tool-definitions";
import { contextWindowFor, estimateTextTokens, maxOutputTokensFor, messageTokenBudget } from "./token-trimmer";
import { DEFAULT_SETTINGS, type ConverseMessage } from "./types";

const BASE = "http://localhost:11434";
interface Request { url: string; method: string; body?: string }

/** /api/ps 는 부를 때마다 replies 를 차례로(마지막 것은 계속) 돌려주고, /api/generate 는 load 를 따른다. */
function server(replies: unknown[], load: () => Promise<unknown> = async () => ({ status: 200, json: { done: true } })): void {
  const queue = [...replies];
  requestUrlMock.mockImplementation(async (request: Request) => {
    if (request.url === `${BASE}/api/ps`) return queue.length > 1 ? queue.shift() : queue[0];
    if (request.url === `${BASE}/api/generate`) return load();
    throw new Error(`unexpected request: ${request.url}`);
  });
}
const ps = (...models: unknown[]) => ({ status: 200, json: { models } });
const urls = () => requestUrlMock.mock.calls.map(([request]: [Request]) => request.url);

// 중괄호가 없으면 mockReset 이 돌려준 mock 을 vitest 가 정리 훅으로 불러, 인자 없는 요청이 생긴다.
beforeEach(() => {
  requestUrlMock.mockReset();
});

describe("refreshOllamaContext", () => {
  it("떠 있는 모델의 문맥 길이를 /api/ps 에서 읽고, 모델을 다시 띄우지 않는다", async () => {
    server([ps({ name: "qwen3:8b", model: "qwen3:8b", context_length: 4096 })]);

    await refreshOllamaContext(BASE, "qwen3:8b");

    expect(knownOllamaContext("qwen3:8b")).toBe(4096);
    expect(urls()).toEqual([`${BASE}/api/ps`]);
  });

  it("태그 없는 이름은 :latest 와 같은 모델로 본다", async () => {
    server([ps({ name: "gemma3:latest", model: "gemma3:latest", context_length: 8192 })]);

    await refreshOllamaContext(BASE, "gemma3");

    expect(knownOllamaContext("gemma3")).toBe(8192);
  });

  it("떠 있지 않으면 빈 요청으로 띄운 뒤 다시 읽는다", async () => {
    // 곧 답할 모델이라 어차피 뜬다. 먼저 띄워야 서버가 정한 길이를 알 수 있다.
    const embedder = { name: "nomic-embed-text:latest", context_length: 2048 };
    server([ps(embedder), ps(embedder, { name: "qwen3:8b", model: "qwen3:8b", context_length: 32768 })]);

    await refreshOllamaContext(BASE, "qwen3:8b");

    expect(knownOllamaContext("qwen3:8b")).toBe(32768);
    expect(urls()).toEqual([`${BASE}/api/ps`, `${BASE}/api/generate`, `${BASE}/api/ps`]);
    expect(JSON.parse(requestUrlMock.mock.calls[1][0].body)).toEqual({ model: "qwen3:8b" });
  });

  it("길이를 알 수 없으면(예전 Ollama·서버 오류·연결 실패) 전에 읽은 값도 버리고 던지지 않는다", async () => {
    server([ps({ name: "qwen3:8b", model: "qwen3:8b", context_length: 32768 })]);
    await refreshOllamaContext(BASE, "qwen3:8b");

    server([ps({ name: "qwen3:8b", model: "qwen3:8b" })]);
    await refreshOllamaContext(BASE, "qwen3:8b");
    expect(knownOllamaContext("qwen3:8b")).toBeNull();

    server([{ status: 500, json: {} }]);
    await refreshOllamaContext(BASE, "qwen3:8b");
    expect(knownOllamaContext("qwen3:8b")).toBeNull();
    expect(urls()).not.toContain(`${BASE}/api/generate`);

    requestUrlMock.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(refreshOllamaContext(BASE, "qwen3:8b")).resolves.toBeUndefined();
    expect(knownOllamaContext("qwen3:8b")).toBeNull();

    // requestUrl 의 json 은 본문이 JSON 이 아니면 읽을 때 던진다(프록시의 HTML 오류 쪽 등).
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    server([{ status: 200, get json() { throw new SyntaxError("Unexpected token <"); } }]);
    await expect(refreshOllamaContext(BASE, "qwen3:8b")).resolves.toBeUndefined();
    expect(knownOllamaContext("qwen3:8b")).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("중지하면 모델이 뜨기를 기다리지 않는다", async () => {
    server([ps()], () => new Promise(() => {}));
    const controller = new AbortController();

    const refreshing = refreshOllamaContext(BASE, "qwen3:8b", controller.signal);
    await vi.waitFor(() => expect(urls()).toContain(`${BASE}/api/generate`));
    controller.abort();

    await expect(refreshing).resolves.toBeUndefined();
    expect(knownOllamaContext("qwen3:8b")).toBeNull();
  });

  it("중지한 뒤에는 서버에 더 묻지 않는다", async () => {
    // 예전에는 중지해도 /api/ps 를 한 번 더 불렀고, 그 요청이 실패하면 받을 곳 없는 거부가 남았다.
    server([ps()], () => new Promise(() => {}));
    const controller = new AbortController();
    const refreshing = refreshOllamaContext(BASE, "qwen3:8b", controller.signal);
    await vi.waitFor(() => expect(urls()).toContain(`${BASE}/api/generate`));
    controller.abort();
    await refreshing;
    expect(urls()).toEqual([`${BASE}/api/ps`, `${BASE}/api/generate`]);

    requestUrlMock.mockClear();
    await refreshOllamaContext(BASE, "qwen3:8b", controller.signal);
    expect(urls()).toEqual([]);
  });

  it("중지해도 전에 읽은 문맥 길이는 버리지 않는다", async () => {
    // 예전에는 중지한 감지가 길이를 비워, 다음 답 전까지 문맥 사용량 고리가 128K 기준으로 보였다.
    server([ps({ name: "qwen3:8b", model: "qwen3:8b", context_length: 4096 })]);
    await refreshOllamaContext(BASE, "qwen3:8b");
    const stopped = new AbortController();
    stopped.abort();

    await refreshOllamaContext(BASE, "qwen3:8b", stopped.signal);
    expect(knownOllamaContext("qwen3:8b")).toBe(4096);

    // 모델을 띄우기를 기다리다 중지해도 같다.
    server([ps()], () => new Promise(() => {}));
    const loading = new AbortController();
    const refreshing = refreshOllamaContext(BASE, "qwen3:8b", loading.signal);
    await vi.waitFor(() => expect(urls()).toContain(`${BASE}/api/generate`));
    loading.abort();
    await refreshing;
    expect(knownOllamaContext("qwen3:8b")).toBe(4096);
  });
});

describe("ollamaAnswerTokens", () => {
  it("문맥 길이를 알면 답의 몫은 그 1/4, 많아도 32,000토큰이다. 모르면 이름으로 어림한다", async () => {
    server([ps({ name: "small:latest", context_length: 4096 })]);
    await refreshOllamaContext(BASE, "small");
    expect(ollamaAnswerTokens("small")).toBe(1024);

    server([ps({ name: "big:latest", context_length: 262144 })]);
    await refreshOllamaContext(BASE, "big");
    expect(ollamaAnswerTokens("big")).toBe(32_000);

    expect(ollamaAnswerTokens("other")).toBe(maxOutputTokensFor("other"));
  });
});

describe("Ollama 의 채팅 예산", () => {
  const settings = { ...DEFAULT_SETTINGS, aiBackend: "ollama" as const, ollamaChatModel: "qwen3:32b" };

  it("감지한 문맥 길이와 그에 맞춘 답의 몫으로 대화 예산을 잡는다", async () => {
    server([ps({ name: "qwen3:32b", model: "qwen3:32b", context_length: 65536 })]);

    await refreshOllamaContext(BASE, "qwen3:32b");

    const systemTokens = estimateTextTokens(buildSystemPrompt(settings));
    expect(getModelContextWindow(settings)).toBe(65536);
    expect(chatTokenBudget(settings, [])).toBe(messageTokenBudget([], 65536, 16384, systemTokens));
    // 다른 백엔드는 이름으로 어림한 한도 그대로다.
    expect(getModelContextWindow({ ...settings, aiBackend: "gemini" })).toBe(contextWindowFor(settings.chatModel));
  });

  it("문맥이 지시문과 도구 설명도 담지 못할 때만 작다고 알린다", async () => {
    server([ps({ name: "qwen3:32b", model: "qwen3:32b", context_length: 4096 })]);

    await refreshOllamaContext(BASE, "qwen3:32b");

    expect(smallOllamaContext(settings, chatTokenBudget(settings, TOOLS))).toBe(4096);
    expect(smallOllamaContext(settings, 1)).toBeNull();
    expect(smallOllamaContext({ ...settings, aiBackend: "gemini" }, -1)).toBeNull();
  });

  it("문맥이 작아도(16K) 이번 답의 읽기 몫 때문에 지난 대화를 모두 버리지 않는다", async () => {
    // 예전에는 read_notes 몫이 대화 예산보다 커서, 매 턴 이번 질문만 보내고 아무 안내도 없었다.
    server([ps({ name: "qwen3:32b", model: "qwen3:32b", context_length: 16384 })]);
    await refreshOllamaContext(BASE, "qwen3:32b");
    const messages = (["user", "assistant", "user", "assistant", "user"] as const).map(
      (role, i): ConverseMessage => ({ role, content: [{ text: `메시지 ${i}` }] })
    );

    trimMessages(messages, TOOLS, settings);

    expect(messages).toHaveLength(5);
  });
});
