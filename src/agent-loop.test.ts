import { describe, expect, it, vi } from "vitest";
import {
  CONTEXT_CUT_MARK,
  CONTEXT_LIMIT_INSTRUCTION,
  CONTEXT_SKIPPED_RESULT,
  MAX_TOOL_ROUNDS,
  ROUND_LIMIT_INSTRUCTION,
  TOOL_FAILURE_INSTRUCTION,
  runAgentLoop,
  type AgentLoopHooks,
} from "./agent-loop";
import { formatToolError } from "./tool-failure-tracker";
import type { ContentBlockToolUse, ConverseMessage, ConverseResult, ToolDefinition } from "./types";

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

  it("출력 한도로 잘린 답은 done 이 아니라 truncated 로 끝나고 받은 글은 남긴다", async () => {
    const client = fakeClient({ stopReason: "max_tokens", contentBlocks: [{ type: "text", text: "잘린 답" }] });

    await expect(run(client, makeHooks())).resolves.toMatchObject({ text: "잘린 답", end: "truncated" });
  });

  it("문맥 한도로 끊긴 답(Bedrock model_context_window_exceeded)도 done 이 아니라 truncated 로 끝난다", async () => {
    const client = fakeClient({ stopReason: "model_context_window_exceeded", contentBlocks: [{ type: "text", text: "쓰다 만 답" }] });

    await expect(run(client, makeHooks())).resolves.toMatchObject({ text: "쓰다 만 답", end: "truncated" });
  });

  it("라운드 한도 뒤 마지막 답이 출력 한도로 잘리면 답한 것으로 치지 않고 truncated 로 끝난다", async () => {
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), {
      stopReason: "max_tokens",
      contentBlocks: [{ type: "text", text: "모은 근거로 쓰다 잘린 답" }],
    });

    await expect(run(client, makeHooks())).resolves.toMatchObject({
      text: "모은 근거로 쓰다 잘린 답",
      end: "truncated",
    });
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

  it("마지막 답 호출이 실패하면 round-limit 으로 끝나고 도구 기록과 함께 오류를 돌려준다", async () => {
    // 예전에는 오류를 삼켜, 사용자는 한도 안내만 보고 무엇이 실패했는지 몰랐다.
    const client = fakeClient(...toolRounds(MAX_TOOL_ROUNDS), async () => {
      throw new Error("API error 400: input is too long");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await run(client, makeHooks());

    expect(result).toMatchObject({ text: "", end: "round-limit" });
    expect(result.toolCalls).toHaveLength(MAX_TOOL_ROUNDS);
    expect((result.error as Error).message).toBe("API error 400: input is too long");
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("한 응답의 도구 호출이 연달아 실패해도 그 응답의 호출은 끝까지 실행하고, 모은 결과로 한 번 더 답한다", async () => {
    // 노트 여러 개를 한 번에 읽다 없는 경로가 3개 이어져도, 읽은 노트를 버리지 않고 그것으로 답한다.
    const paths = ["01.md", "02.md", "03.md", "04.md", "05.md"];
    const batch: ConverseResult = {
      stopReason: "tool_use",
      contentBlocks: paths.map((path, i) => ({ type: "tool_use" as const, toolUseId: `r${i}`, name: "read_note", input: { path } })),
    };
    const missing = new Set(["02.md", "03.md", "04.md"]);
    const client = fakeClient(batch, textReply("읽은 노트로 쓴 요약"));
    const hooks = makeHooks({
      executeTool: vi.fn(async (block: ContentBlockToolUse) =>
        missing.has(String(block.input.path)) ? formatToolError("노트가 없습니다") : "본문"
      ),
    });

    await expect(run(client, hooks, new AbortController(), true)).resolves.toMatchObject({
      text: "읽은 노트로 쓴 요약",
      end: "tool-failures-answered",
    });
    expect(hooks.executeTool).toHaveBeenCalledTimes(paths.length);
    expect(client.converse).toHaveBeenCalledTimes(2);
    const finalTurn = client.requests[1].at(-1)!;
    expect(finalTurn.content.filter((block) => typeof block === "object" && block !== null && "toolResult" in block)).toHaveLength(
      paths.length
    );
    expect(finalTurn.content.at(-1)).toEqual({ text: TOOL_FAILURE_INSTRUCTION });
    expect(client.converse.mock.calls[1][4]).toBe(false);
  });

  it("같은 도구가 거듭 실패하면 도구를 더 실행하지 않고, 마지막 답에서도 도구만 부르면 tool-failures 로 끝난다", async () => {
    const client = fakeClient(
      toolReply("edit_note", "a"),
      toolReply("edit_note", "b"),
      toolReply("edit_note", "c"),
      toolReply("edit_note", "d")
    );
    const hooks = makeHooks({ executeTool: vi.fn(async () => formatToolError("찾는 문자열이 없습니다")) });

    await expect(run(client, hooks)).resolves.toMatchObject({ text: "", end: "tool-failures" });
    expect(client.converse).toHaveBeenCalledTimes(4);
    expect(hooks.executeTool).toHaveBeenCalledTimes(3);
    expect(client.requests[3].at(-1)!.content.at(-1)).toEqual({ text: TOOL_FAILURE_INSTRUCTION });
  });

  it("도구 실패 한도 뒤 마지막 답 호출이 실패하면 tool-failures 로 끝나고 도구 기록과 오류를 남긴다", async () => {
    const client = fakeClient(toolReply("edit_note", "a"), toolReply("edit_note", "b"), toolReply("edit_note", "c"), async () => {
      throw new Error("API error 400");
    });
    const hooks = makeHooks({ executeTool: vi.fn(async () => formatToolError("찾는 문자열이 없습니다")) });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await run(client, hooks);

    expect(result).toMatchObject({ text: "", end: "tool-failures" });
    expect(result.toolCalls).toHaveLength(3);
    expect((result.error as Error).message).toBe("API error 400");
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe("runAgentLoop 한 답의 문맥 예산", () => {
  it("한글 도구 결과는 글자마다 한 토큰으로 재어, 예산을 넘는 부분을 자른다", async () => {
    // 한글 2,000자를 800토큰으로 재면 1,500토큰 예산에 다 들어가 보이지만, 실제로는 2,000토큰 꼴이다.
    const client = fakeClient(toolReply("read_note", "r0"), textReply("읽은 만큼으로 쓴 답"));
    const hooks = makeHooks({ executeTool: vi.fn(async () => "가".repeat(2_000)) });

    const result = await runAgentLoop({
      client, messages: QUESTION, tools: TOOLS, signal: new AbortController().signal, webSearch: false, hooks,
      contextBudgetTokens: 1_500,
    });

    expect(result.end).toBe("context-limit-answered");
    const sent = client.requests[1].at(-1)!.content[0] as { toolResult: { content: Array<{ text: string }> } };
    const output = sent.toolResult.content[0].text;
    expect(output.endsWith(CONTEXT_CUT_MARK)).toBe(true);
    expect(output.length).toBeLessThan(1_500);
  });

  it("도구 결과가 예산을 넘으면 넘치는 결과를 자르고 남은 호출은 실행하지 않은 채, 모은 결과로 한 번 더 답한다", async () => {
    // 노트를 거듭 읽어 문맥 한도를 넘기면, 예전에는 요청이 통째로 거절돼 읽은 것까지 잃었다.
    const paths = ["01.md", "02.md", "03.md"];
    const batch: ConverseResult = {
      stopReason: "tool_use",
      contentBlocks: paths.map((path, i) => ({ type: "tool_use" as const, toolUseId: `r${i}`, name: "read_note", input: { path } })),
    };
    const client = fakeClient(batch, textReply("읽은 만큼으로 쓴 답"));
    // 한글 2,000자 ≈ 2,000토큰. 예산 2,500토큰이면 첫 결과만 다 들어간다.
    const hooks = makeHooks({ executeTool: vi.fn(async () => "가".repeat(2_000)) });

    const result = await runAgentLoop({
      client,
      messages: QUESTION,
      tools: TOOLS,
      signal: new AbortController().signal,
      webSearch: false,
      hooks,
      contextBudgetTokens: 2_500,
    });

    expect(result).toMatchObject({ text: "읽은 만큼으로 쓴 답", end: "context-limit-answered" });
    expect(hooks.executeTool).toHaveBeenCalledTimes(2);
    const finalTurn = client.requests[1].at(-1)!;
    const outputs = finalTurn.content.flatMap((block) =>
      typeof block === "object" && block !== null && "toolResult" in block
        ? [(block as { toolResult: { content: Array<{ text: string }> } }).toolResult.content[0].text]
        : []
    );
    expect(outputs).toHaveLength(paths.length);
    expect(outputs[0]).toBe("가".repeat(2_000));
    expect(outputs[1].endsWith(CONTEXT_CUT_MARK)).toBe(true);
    expect(outputs[2]).toBe(CONTEXT_SKIPPED_RESULT);
    expect(finalTurn.content.at(-1)).toEqual({ text: CONTEXT_LIMIT_INSTRUCTION });
    // 실행하지 않은 호출도 기록에 남아, 다음 턴이 무엇을 못 읽었는지 안다.
    expect(result.toolCalls).toHaveLength(paths.length);
  });
});

describe("runAgentLoop 문맥 한도와 대화 기록", () => {
  it("기록에는 모델이 받은 만큼 남긴다: 잘린 결과는 잘렸다고, 실행하지 않은 호출은 실행하지 않았다고 표시한다", async () => {
    const batch: ConverseResult = {
      stopReason: "tool_use",
      contentBlocks: ["01.md", "02.md", "03.md"].map((path, i) =>
        ({ type: "tool_use" as const, toolUseId: `r${i}`, name: "read_note", input: { path } })),
    };
    const client = fakeClient(batch, textReply("읽은 만큼으로 쓴 답"));
    const hooks = makeHooks({ executeTool: vi.fn(async () => "가".repeat(2_000)) });

    const result = await runAgentLoop({
      client, messages: QUESTION, tools: TOOLS, signal: new AbortController().signal, webSearch: false, hooks,
      contextBudgetTokens: 2_500,
    });

    const [whole, cut, skipped] = result.toolCalls;
    expect(whole).not.toHaveProperty("cut");
    expect(whole).not.toHaveProperty("skipped");
    // 다음 턴이 잘린 노트를 끝까지 읽은 줄 알지 않게, 모델이 받은 잘린 결과와 표시를 남긴다.
    expect(cut).toMatchObject({ cut: true });
    expect(cut.result.endsWith(CONTEXT_CUT_MARK.trim())).toBe(true);
    expect(skipped).toMatchObject({ skipped: true, result: CONTEXT_SKIPPED_RESULT });
  });
});

describe("runAgentLoop 도구 라운드 뒤 오류", () => {
  it("호출이 글을 보내다 실패하면 그때까지 받은 글도 남기고 error 로 끝난다", async () => {
    // 예전에는 화면에 흘린 글을 결과에서 빼, 다시 열면 보였던 글이 사라졌다.
    const client = fakeClient(toolReply("read_note", "t1"), async (emit) => {
      emit("반쯤 쓴 답");
      throw new Error("API error 500");
    });
    const hooks = makeHooks();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await run(client, hooks);

    expect(result).toMatchObject({ text: "반쯤 쓴 답", end: "error" });
    expect(hooks.onRoundEnd).toHaveBeenLastCalledWith("반쯤 쓴 답");
    errorSpy.mockRestore();
  });

  it("도구를 쓴 뒤의 호출이 실패하면 던지지 않고, 받은 글과 도구 기록에 오류를 붙여 error 로 끝난다", async () => {
    const client = fakeClient(
      {
        stopReason: "tool_use",
        contentBlocks: [
          { type: "text", text: "찾아보겠습니다. " },
          { type: "tool_use", toolUseId: "t1", name: "read_note", input: { path: "a.md" } },
        ],
      },
      async () => {
        throw new Error("API error 500");
      }
    );

    const result = await run(client, makeHooks());

    expect(result).toMatchObject({ text: "찾아보겠습니다. ", end: "error" });
    expect(result.toolCalls).toHaveLength(1);
    expect((result.error as Error).message).toBe("API error 500");
  });
});
