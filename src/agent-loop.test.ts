import { describe, expect, it, vi } from "vitest";
import { MAX_TOOL_ROUNDS, ROUND_LIMIT_INSTRUCTION, runAgentLoop, type AgentLoopHooks } from "./agent-loop";
import { formatToolError } from "./tool-failure-tracker";
import type { ConverseMessage, ConverseResult, ToolDefinition } from "./types";

const textReply = (text: string): ConverseResult => ({
  stopReason: "end_turn",
  contentBlocks: [{ type: "text", text }],
});
const toolReply = (name: string, id = name): ConverseResult => ({
  stopReason: "tool_use",
  contentBlocks: [{ type: "tool_use", toolUseId: id, name, input: { path: "a.md" } }],
});

type Reply = ConverseResult | ((onText: (delta: string) => void) => Promise<ConverseResult>);

/** converse 대역. 응답의 텍스트 블록을 onTextDelta 로 흘린 뒤 돌려준다. 요청마다 메시지를 복사해 둔다. */
function fakeClient(...replies: Reply[]) {
  const requests: ConverseMessage[][] = [];
  const converse = vi.fn(async (messages: ConverseMessage[], _tools: unknown, onTextDelta?: (delta: string) => void) => {
    requests.push(structuredClone(messages));
    const reply = replies.shift();
    if (!reply) throw new Error("준비한 응답이 더 없다");
    const emit = onTextDelta ?? (() => {});
    if (typeof reply === "function") return reply(emit);
    for (const block of reply.contentBlocks) if (block.type === "text") emit(block.text);
    return reply;
  });
  return { converse, requests };
}

function makeHooks(overrides: Partial<AgentLoopHooks> = {}): AgentLoopHooks {
  return {
    onText: vi.fn(),
    onRoundEnd: vi.fn(async () => {}),
    executeTool: vi.fn(async () => "ok"),
    onNextRound: vi.fn(),
    ...overrides,
  };
}

const QUESTION: ConverseMessage[] = [{ role: "user", content: [{ text: "질문" }] }];
const TOOLS: ToolDefinition[] = [{ name: "read_note", description: "", input_schema: {} }];
/** 도구만 부르는 응답 n개. 라운드 한도를 채울 때 쓴다. */
const toolRounds = (n: number) => Array.from({ length: n }, (_, i) => toolReply("read_note", `t${i}`));

function run(
  client: ReturnType<typeof fakeClient>,
  hooks: AgentLoopHooks,
  controller = new AbortController(),
  webSearch = false
) {
  return runAgentLoop({
    client,
    messages: QUESTION,
    tools: TOOLS,
    signal: controller.signal,
    webSearch,
    hooks,
  });
}

const abortError = () => Object.assign(new Error("The operation was aborted."), { name: "AbortError" });

describe("runAgentLoop", () => {
  it("도구 없이 답하면 텍스트를 모아 done 으로 끝난다", async () => {
    const client = fakeClient(textReply("답"));
    const hooks = makeHooks();

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "답", end: "done" });
    expect(hooks.onText).toHaveBeenCalledWith("답");
    expect(hooks.onRoundEnd).toHaveBeenCalledWith("답");
  });

  it("도구 결과를 다음 요청에 붙여 다시 묻고, 넘겨받은 메시지는 바꾸지 않는다", async () => {
    const client = fakeClient(toolReply("read_note", "t1"), textReply("다 읽었다"));
    const hooks = makeHooks({ executeTool: vi.fn(async () => "본문") });

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "다 읽었다", end: "done" });
    expect(client.requests[1].slice(1)).toEqual([
      { role: "assistant", content: [{ toolUse: { toolUseId: "t1", name: "read_note", input: { path: "a.md" } } }] },
      { role: "user", content: [{ toolResult: { toolUseId: "t1", name: "read_note", content: [{ text: "본문" }] } }] },
    ]);
    expect(hooks.onNextRound).toHaveBeenCalledTimes(1);
    expect(QUESTION).toHaveLength(1);
  });

  it("스트리밍 중에 중지하면 오류 없이 그때까지 받은 텍스트를 돌려준다", async () => {
    const controller = new AbortController();
    const client = fakeClient(async (onText) => {
      onText("받던 ");
      onText("답");
      controller.abort();
      throw abortError();
    });
    const hooks = makeHooks();

    await expect(run(client, hooks, controller)).resolves.toMatchObject({ text: "받던 답", end: "aborted" });
    expect(hooks.onRoundEnd).toHaveBeenCalledWith("받던 답");
  });

  it("도구를 실행하는 중에 중지하면 다음 요청을 보내지 않는다", async () => {
    // 예전에는 중지가 컨트롤러를 null 로 바꿔, 다음 라운드에서 null.signal 을 읽다 오류가 났다.
    const controller = new AbortController();
    const client = fakeClient(toolReply("read_note"), textReply("보내면 안 되는 요청"));
    const hooks = makeHooks({
      executeTool: vi.fn(async () => {
        controller.abort();
        return "본문";
      }),
    });

    await expect(run(client, hooks, controller)).resolves.toMatchObject({ text: "", end: "aborted" });
    expect(client.converse).toHaveBeenCalledTimes(1);
  });

  it("도구에 중지 신호를 넘기고, 도구 도중 중지하면 실패 수와 상관없이 aborted 로 끝난다", async () => {
    // 취소된 도구의 결과를 실패로 세면, 앞서 두 번 실패한 뒤의 중지가 "도구 실패" 안내로 끝난다.
    const controller = new AbortController();
    const client = fakeClient(toolReply("edit_note", "a"), toolReply("edit_note", "b"), toolReply("edit_note", "c"));
    let calls = 0;
    const executeTool = vi.fn(async () => {
      if (++calls === 3) controller.abort();
      return formatToolError("찾는 문자열이 없습니다");
    });

    await expect(run(client, makeHooks({ executeTool }), controller)).resolves.toMatchObject({ text: "", end: "aborted" });
    expect(executeTool).toHaveBeenCalledWith(expect.objectContaining({ toolUseId: "a" }), controller.signal);
  });

  it("실행한 도구를 요약해 돌려준다. 중지로 끝난 도구도 남긴다", async () => {
    // 다음 턴의 모델이 이미 한 일을 알도록 대화 기록에 남길 값이다.
    const controller = new AbortController();
    const client = fakeClient(toolReply("read_note", "t1"), toolReply("edit_note", "t2"));
    let calls = 0;
    const executeTool = vi.fn(async () => {
      if (++calls < 2) return "본문";
      controller.abort();
      return "취소됨";
    });

    const result = await run(client, makeHooks({ executeTool }), controller);

    expect(result.end).toBe("aborted");
    expect(result.toolCalls).toEqual([
      { name: "read_note", input: "a.md", result: "본문" },
      { name: "edit_note", input: "a.md", result: "취소됨" },
    ]);
  });

  it("중지 뒤 클라이언트가 도구 호출을 돌려줘도 도구를 실행하지 않는다", async () => {
    // 일부 클라이언트는 중지되면 그때까지 받은 블록을 정상 결과로 돌려준다.
    const controller = new AbortController();
    const client = fakeClient(async () => {
      controller.abort();
      return toolReply("delete_file");
    });
    const hooks = makeHooks();

    await expect(run(client, hooks, controller)).resolves.toMatchObject({ text: "", end: "aborted" });
    expect(hooks.executeTool).not.toHaveBeenCalled();
  });

  it("중지가 아닌 오류는 그대로 던진다", async () => {
    const client = fakeClient(async () => {
      throw new Error("API error 503");
    });

    await expect(run(client, makeHooks())).rejects.toThrow("503");
  });

  it("라운드 한도에 닿으면 지시를 붙여 웹 검색 없이 한 번 더 묻고, 그 답으로 round-limit-answered 로 끝난다", async () => {
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), textReply("모은 근거로 쓴 답"));
    const hooks = makeHooks();

    await expect(run(client, hooks, new AbortController(), true)).resolves.toMatchObject({
      text: "모은 근거로 쓴 답",
      end: "round-limit-answered",
    });
    expect(client.converse).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1);
    expect(hooks.executeTool).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
    const finalTurn = client.requests[MAX_TOOL_ROUNDS].at(-1)!;
    expect(finalTurn.role).toBe("user");
    expect(finalTurn.content[0]).toHaveProperty("toolResult");
    expect(finalTurn.content.at(-1)).toEqual({ text: ROUND_LIMIT_INSTRUCTION });
    // Bedrock 은 대화에 toolUse 가 있으면 toolConfig 를 요구한다
    expect(client.converse.mock.calls[MAX_TOOL_ROUNDS][1]).toBe(TOOLS);
    // Gemini 는 webSearch 면 google_search 를 붙여 마지막 답에서도 검색할 수 있다
    expect(client.converse.mock.calls[0][4]).toBe(true);
    expect(client.converse.mock.calls[MAX_TOOL_ROUNDS][4]).toBe(false);
    expect(hooks.onRoundEnd).toHaveBeenLastCalledWith("모은 근거로 쓴 답");
  });

  it("마지막 답에서도 도구만 부르면 실행하지 않고 round-limit 으로 끝난다", async () => {
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS + 1));
    const hooks = makeHooks();

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "", end: "round-limit" });
    expect(client.converse).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1);
    expect(hooks.executeTool).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
  });

  it("마지막 답이 글을 쓰고 도구 호출로 끝나면 답한 것으로 치지 않고 round-limit 으로 끝나며 글은 남긴다", async () => {
    // "더 찾아보겠습니다" 뒤에 도구를 부른 응답은 답이 아니다. 답했다고 안내하면 사용자가 속는다.
    const preamble: ConverseResult = {
      stopReason: "tool_use",
      contentBlocks: [
        { type: "text", text: "노트를 더 찾아보겠습니다." },
        { type: "tool_use", toolUseId: "last", name: "read_note", input: { path: "b.md" } },
      ],
    };
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), preamble);
    const hooks = makeHooks();

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "노트를 더 찾아보겠습니다.", end: "round-limit" });
    expect(hooks.executeTool).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
  });

  it("마지막 답을 받다가 중지하면 받은 글을 남기고 aborted 로 끝난다", async () => {
    const controller = new AbortController();
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), async (emit) => {
      emit("부분");
      controller.abort();
      throw abortError();
    });
    const hooks = makeHooks();

    await expect(run(client, hooks, controller)).resolves.toMatchObject({ text: "부분", end: "aborted" });
    expect(hooks.onRoundEnd).toHaveBeenLastCalledWith("부분");
  });

  it("마지막 답 호출이 실패하면 지금처럼 round-limit 으로 끝나고 도구 기록을 남긴다", async () => {
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), async () => {
      throw new Error("API error 400: input is too long");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await run(client, makeHooks());

    expect(result).toMatchObject({ text: "", end: "round-limit" });
    expect(result.toolCalls).toHaveLength(MAX_TOOL_ROUNDS);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("같은 도구가 거듭 실패하면 tool-failures 로 끝난다", async () => {
    const client = fakeClient(toolReply("edit_note", "a"), toolReply("edit_note", "b"), toolReply("edit_note", "c"));
    const hooks = makeHooks({ executeTool: vi.fn(async () => formatToolError("찾는 문자열이 없습니다")) });

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "", end: "tool-failures" });
    expect(client.converse).toHaveBeenCalledTimes(3);
  });
});
