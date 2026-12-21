import { describe, expect, it, vi } from "vitest";
import { element, runtime } from "./__mocks__/bundle-runtime";

// Ollama 문맥 감지가 실제 채팅 창에서 하는 일. 배포 번들을 띄워 답 하나를 끝까지 돌린다.
describe("Ollama 채팅의 문맥 감지", () => {
  it("Ollama 가 모델을 작은 문맥으로 띄웠으면 답하기 전에 알아내 고칠 길을 알린다", async () => {
    // 4K 문맥이면 지시문과 도구 설명만으로 넘친다. 예전에는 128K 로 어림하고 그대로 보냈다.
    const { plugin, requestUrl } = runtime(true, { aiBackend: "ollama", ollamaChatModel: "tiny" });
    requestUrl.mockResolvedValue({ status: 200, json: { models: [{ name: "tiny:latest", context_length: 4096 }] } } as never);
    await plugin.onload();
    const view = plugin.registerView.mock.calls[0][1]({});
    plugin.aiClient.converse = vi.fn(async (_messages: unknown, _tools: unknown, onTextDelta: (delta: string) => void) => {
      onTextDelta("답");
      return { stopReason: "end_turn", contentBlocks: [{ type: "text", text: "답" }] };
    });
    const shown: Array<{ cls?: string; text?: string }> = [];
    const recording = (): any =>
      Object.assign(element(), {
        createDiv: (options?: { cls?: string; text?: string }) => {
          shown.push(options ?? {});
          return recording();
        },
      });
    Object.assign(view, {
      messages: [{ role: "user", content: "질문" }], messagesEl: recording(),
      setGenerating: vi.fn(), addAssistantLabel: vi.fn(), scrollToBottom: vi.fn(),
      appendCitationWarning: vi.fn(), persistHistory: vi.fn(),
    });

    await view.generateResponse();

    expect(requestUrl).toHaveBeenCalledWith(expect.objectContaining({ url: "http://localhost:11434/api/ps" }));
    expect(shown).toContainEqual({ cls: "ba-citation-warning", text: view.t.ollamaContextTooSmall(4096) });
    expect(view.messages.at(-1)).toMatchObject({ role: "assistant", content: "답" });
  });
});
