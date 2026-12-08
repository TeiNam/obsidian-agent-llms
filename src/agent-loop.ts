// 채팅 응답의 도구 사용 루프 — 모델 호출 → 도구 실행 → 결과 전달을 반복한다
//
// 화면 표시는 hooks 로 채팅 뷰에 맡긴다. 중지는 호출자가 넘긴 signal 하나로만 판단한다.
// 예전에는 중지 버튼이 컨트롤러를 null 로 바꿔, 이후의 중단 검사가 늘 거짓이 되고
// 다음 라운드에서 null.signal 을 읽다 오류가 났다.

import { updateToolFailureState, type ToolFailureState } from "./tool-failure-tracker";
import { toToolCallRecord } from "./chat-memory";
import type {
  ContentBlock,
  ContentBlockToolUse,
  ConverseMessage,
  ConverseResult,
  IAiClient,
  ToolCallRecord,
  ToolDefinition,
} from "./types";

/** 무한 루프 방지용 모델 호출 상한 */
export const MAX_TOOL_ROUNDS = 10;
/** 연속 또는 같은 도구의 실패 허용 횟수 */
export const MAX_TOOL_FAILURES = 3;

/**
 * - done: 모델이 도구 없이 답을 마쳤다
 * - aborted: 사용자가 중지했다. 그때까지 받은 텍스트는 남긴다
 * - round-limit: 도구 호출이 상한까지 이어졌다
 * - tool-failures: 도구 실패가 한도를 넘었다
 */
export type AgentLoopEnd = "done" | "aborted" | "round-limit" | "tool-failures";

export interface AgentLoopHooks {
  /** 텍스트 조각이 왔다. 스트리밍 표시에 쓴다. */
  onText(delta: string): void;
  /** 한 라운드의 응답을 다 받았다(중지로 끊긴 경우 포함). */
  onRoundEnd(roundText: string): Promise<void>;
  /** 도구를 실행하고 모델에 돌려줄 결과 문자열을 돌려준다. 중지하면 signal 로 도구도 멈춘다. */
  executeTool(block: ContentBlockToolUse, signal: AbortSignal): Promise<string>;
  /** 도구 결과를 보내고 다음 응답을 기다린다. */
  onNextRound(): void;
}

export interface AgentLoopOptions {
  client: Pick<IAiClient, "converse">;
  /** 보낼 대화. 바꾸지 않고 복사해서 쓴다. */
  messages: readonly ConverseMessage[];
  tools: ToolDefinition[];
  signal: AbortSignal;
  webSearch: boolean;
  hooks: AgentLoopHooks;
}

export interface AgentLoopResult {
  /** 모든 라운드의 텍스트를 이은 것 */
  text: string;
  end: AgentLoopEnd;
  /** 실행한 도구의 요약. 다음 턴에도 모델이 이미 한 일을 알도록 대화 기록에 남긴다(chat-memory.ts). */
  toolCalls: ToolCallRecord[];
}

/** 응답 블록을 Converse API 의 assistant 메시지 내용으로 바꾼다. Gemini 3.x thoughtSignature 는 보존한다. */
function toAssistantContent(blocks: readonly ContentBlock[]): unknown[] {
  return blocks.map((block) => {
    const signature = block.thoughtSignature ? { thoughtSignature: block.thoughtSignature } : {};
    if (block.type === "text") return { text: block.text, ...signature };
    return { toolUse: { toolUseId: block.toolUseId, name: block.name, input: block.input, ...signature } };
  });
}

function toolUseBlocks(result: ConverseResult): ContentBlockToolUse[] {
  if (result.stopReason !== "tool_use") return [];
  return result.contentBlocks.filter((block): block is ContentBlockToolUse => block.type === "tool_use");
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<AgentLoopResult> {
  const { client, tools, signal, webSearch, hooks } = options;
  const conversation = [...options.messages];
  let text = "";
  let failures: ToolFailureState = { consecutive: 0, byTool: {} };
  const toolCalls: ToolCallRecord[] = [];
  // 끝나는 길이 여럿이라 결과는 여기서만 만든다.
  const finish = (end: AgentLoopEnd): AgentLoopResult => ({ text, end, toolCalls });

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) return finish("aborted");

    let roundText = "";
    const onTextDelta = (delta: string): void => {
      if (signal.aborted) return;
      roundText += delta;
      text += delta;
      hooks.onText(delta);
    };

    let result: ConverseResult;
    try {
      result = await client.converse(conversation, tools, onTextDelta, signal, webSearch);
    } catch (error) {
      if (!signal.aborted) throw error;
      await hooks.onRoundEnd(roundText);
      return finish("aborted");
    }
    await hooks.onRoundEnd(roundText);
    // 중지된 뒤 돌아온 도구 호출은 실행하지 않는다(일부 클라이언트는 받던 블록을 그대로 돌려준다).
    if (signal.aborted) return finish("aborted");

    conversation.push({ role: "assistant", content: toAssistantContent(result.contentBlocks) });
    const blocks = toolUseBlocks(result);
    if (blocks.length === 0) return finish("done");

    const toolResults: unknown[] = [];
    for (const block of blocks) {
      if (signal.aborted) return finish("aborted");
      const output = await hooks.executeTool(block, signal);
      // 중지로 끝난 도구도 남긴다. 끝까지 돈 내장 도구는 이미 볼트를 바꿨다.
      toolCalls.push(toToolCallRecord(block, output));
      // 중지로 끝난 도구의 결과는 실패로 세지 않는다. 세면 중지가 "도구 실패" 로 끝날 수 있다.
      if (signal.aborted) return finish("aborted");
      const tracked = updateToolFailureState(failures, block.name, output, MAX_TOOL_FAILURES);
      failures = tracked.state;
      toolResults.push({ toolResult: { toolUseId: block.toolUseId, name: block.name, content: [{ text: output }] } });
      if (tracked.shouldStop) return finish("tool-failures");
    }

    conversation.push({ role: "user", content: toolResults });
    hooks.onNextRound();
  }
  return finish("round-limit");
}
