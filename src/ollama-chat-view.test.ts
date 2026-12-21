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

  it("4K 문맥이라 부른 도구가 하나도 돌지 않으면 '도구 결과가 너무 커졌다' 대신 문맥 경고만 남기고, 그 길이를 답에 저장한다", async () => {
    // 지시문과 도구 설명만으로 넘쳐 도구를 건너뛴다. 범위를 좁히라는 안내는 틀린 처방이다.
    const { plugin, requestUrl } = runtime(true, { aiBackend: "ollama", ollamaChatModel: "tiny" });
    requestUrl.mockResolvedValue({ status: 200, json: { models: [{ name: "tiny:latest", context_length: 4096 }] } } as never);
    await plugin.onload();
    const view = plugin.registerView.mock.calls[0][1]({});
    plugin.aiClient.converse = vi.fn()
      .mockResolvedValueOnce({
        stopReason: "tool_use",
        contentBlocks: [{ type: "tool_use", toolUseId: "t1", name: "read_note", input: { path: "note.md" } }],
      })
      .mockImplementationOnce(async (_messages: unknown, _tools: unknown, onTextDelta: (delta: string) => void) => {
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

    expect(shown).toContainEqual({ cls: "ba-citation-warning", text: view.t.ollamaContextTooSmall(4096) });
    for (const misleading of [view.t.contextLimitAnswered, view.t.contextLimit]) {
      expect(shown).not.toContainEqual(expect.objectContaining({ text: misleading }));
    }
    expect(view.messages.at(-1)).toMatchObject({ role: "assistant", end: "context-limit-answered", ollamaSmallContext: 4096 });
  });

  it("Ollama 의 문맥 길이를 기다리는 사이 다른 노트를 열어도, 보낸 순간에 붙어 있던 노트를 보낸다", async () => {
    // 감지가 모델을 띄우느라 몇 분 걸릴 수 있다. 그사이 연 노트가 질문에 섞여 나가면 안 된다.
    const { plugin, requestUrl } = runtime(true, { aiBackend: "ollama", ollamaChatModel: "big" });
    let answerPs!: (value: unknown) => void;
    requestUrl.mockImplementation((() => new Promise((resolve) => { answerPs = resolve; })) as never);
    await plugin.onload();
    const view = plugin.registerView.mock.calls[0][1]({});
    const sent: any[] = [];
    plugin.aiClient.converse = vi.fn(async (messages: unknown[]) => {
      sent.push(JSON.parse(JSON.stringify(messages)));
      return { stopReason: "end_turn", contentBlocks: [] };
    });
    Object.assign(view, {
      messages: [{ role: "user", content: "질문" }], messagesEl: element(),
      setGenerating: vi.fn(), addAssistantLabel: vi.fn(), scrollToBottom: vi.fn(),
      appendCitationWarning: vi.fn(), persistHistory: vi.fn(),
    });
    view.attachedFiles.set("A.md", "보낼 때 열린 노트");
    view.autoAttachedPath = "A.md";

    const answering = view.generateResponse();
    // 자동 첨부가 새로 연 노트로 바뀐다(file-open).
    view.attachedFiles.delete("A.md");
    view.attachedFiles.set("B.md", "나중에 연 노트");
    view.autoAttachedPath = "B.md";
    answerPs({ status: 200, json: { models: [{ name: "big:latest", context_length: 65_536 }] } });
    await answering;

    const question = sent[0].at(-1).content[0].text;
    expect(question).toContain("보낼 때 열린 노트");
    expect(question).not.toContain("나중에 연 노트");
  });
});
