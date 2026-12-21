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

/** 무한 루프 방지용 도구 라운드 상한. 닿으면 도구를 실행하지 않는 마지막 호출로 답을 받는다(answerFromGathered). */
export const MAX_TOOL_ROUNDS = 10;
/** 연속 또는 같은 도구의 실패 허용 횟수. 닿으면 그 응답의 도구 호출까지만 실행하고 마지막 답을 받는다. */
export const MAX_TOOL_FAILURES = 3;

/** 라운드 한도에 닿았을 때 마지막 도구 결과 뒤에 붙이는 지시. */
export const ROUND_LIMIT_INSTRUCTION =
  "You have reached the tool call limit. Do not call any more tools. " +
  "Answer the user's question now with what you have gathered above. " +
  "Do not present anything as coming from the vault unless it appears above, " +
  "and say clearly what you could not find and what could be searched next.";

/** 도구 실패가 한도에 닿았을 때 마지막 도구 결과 뒤에 붙이는 지시. */
export const TOOL_FAILURE_INSTRUCTION =
  "Several tool calls have failed. Do not call any more tools. " +
  "Answer the user's question now with what you have gathered above. " +
  "Do not present anything as coming from the vault unless it appears above, " +
  "and say clearly which steps failed and what could be tried next.";

/**
 * - done: 모델이 도구 없이 답을 마쳤다
 * - aborted: 사용자가 중지했다. 그때까지 받은 텍스트는 남긴다
 * - round-limit: 도구 호출이 상한까지 이어졌고, 마지막 호출에서도 답을 마치지 못했다(빈 답·도구 호출·호출 실패)
 * - round-limit-answered: 한도에 닿아 모은 근거로 마지막 답을 썼다
 * - tool-failures: 도구 실패가 한도를 넘었고, 마지막 호출에서도 답을 마치지 못했다
 * - tool-failures-answered: 도구 실패가 한도를 넘어 모은 근거로 마지막 답을 썼다
 * - truncated: 답이 출력 한도(최대 토큰)에 닿아 잘렸다. 받은 글은 남긴다
 */
export type AgentLoopEnd =
  | "done"
  | "aborted"
  | "round-limit"
  | "round-limit-answered"
  | "tool-failures"
  | "tool-failures-answered"
  | "truncated";

/** 네 클라이언트가 출력 한도로 끊긴 응답에 붙이는 종료 사유 */
const MAX_TOKENS_STOP = "max_tokens";

/** 도구를 더 실행하지 않고 마지막 답을 받는 경우마다 붙일 지시와, 답했는지에 따른 끝 상태 */
interface FinalAnswerCase {
  instruction: string;
  answered: AgentLoopEnd;
  unanswered: AgentLoopEnd;
}

const ROUND_LIMIT_CASE: FinalAnswerCase = {
  instruction: ROUND_LIMIT_INSTRUCTION,
  answered: "round-limit-answered",
  unanswered: "round-limit",
};

const TOOL_FAILURE_CASE: FinalAnswerCase = {
  instruction: TOOL_FAILURE_INSTRUCTION,
  answered: "tool-failures-answered",
  unanswered: "tool-failures",
};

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

/**
 * 한 라운드의 응답을 스트리밍으로 받는다. 중지되면 result 가 null 이고, 받던 글은 roundText 에 남는다.
 * 중지가 아닌 오류는 그대로 던진다.
 */
async function converseRound(
  messages: ConverseMessage[],
  options: AgentLoopOptions
): Promise<{ roundText: string; result: ConverseResult | null }> {
  const { client, tools, signal, webSearch, hooks } = options;
  let roundText = "";
  const onTextDelta = (delta: string): void => {
    if (signal.aborted) return;
    roundText += delta;
    hooks.onText(delta);
  };

  let result: ConverseResult;
  try {
    result = await client.converse(messages, tools, onTextDelta, signal, webSearch);
  } catch (error) {
    if (!signal.aborted) throw error;
    await hooks.onRoundEnd(roundText);
    return { roundText, result: null };
  }
  await hooks.onRoundEnd(roundText);
  // 중지된 뒤 돌아온 도구 호출은 실행하지 않는다(일부 클라이언트는 받던 블록을 그대로 돌려준다).
  return { roundText, result: signal.aborted ? null : result };
}

/**
 * 마지막 메시지(도구 결과)에 지시를 붙인 새 대화. 원래 대화는 바꾸지 않는다.
 * 새 사용자 메시지로 넣지 않는 이유: 사용자·어시스턴트 역할이 번갈아야 하는 API 가 있다(Bedrock 등).
 */
function withInstruction(conversation: readonly ConverseMessage[], instruction: string): ConverseMessage[] {
  const last = conversation.at(-1);
  if (!last) return [...conversation];
  return [...conversation.slice(0, -1), { ...last, content: [...last.content, { text: instruction }] }];
}

/**
 * 라운드 한도나 도구 실패 한도에 닿았을 때, 모은 도구 결과만으로 마지막 답을 한 번 받는다.
 *
 * 예전에는 여기서 바로 끝내, 모델이 마지막 도구 결과를 보지 못한 채 답 없이 멈췄다.
 * - 도구 정의는 그대로 넘긴다. Bedrock Converse 는 대화에 toolUse 가 있으면 toolConfig 를 요구한다.
 * - 웹 검색은 끈다. Gemini 는 webSearch 면 google_search 를 붙여 마지막 답에서 새로 검색한다.
 * - 이 응답의 도구 호출은 실행하지 않는다.
 */
async function answerFromGathered(
  conversation: readonly ConverseMessage[],
  options: AgentLoopOptions,
  finalCase: FinalAnswerCase
): Promise<{ roundText: string; end: AgentLoopEnd }> {
  try {
    const request = withInstruction(conversation, finalCase.instruction);
    const { roundText, result } = await converseRound(request, { ...options, webSearch: false });
    if (result === null) return { roundText, end: "aborted" };
    // 출력 한도로 잘린 답을 "답했다" 고 알리면, 사용자는 끝까지 받은 줄 안다.
    if (result.stopReason === MAX_TOKENS_STOP) return { roundText, end: "truncated" };
    // 글 뒤에 도구를 부른 응답("더 찾아보겠습니다")은 답을 마친 게 아니다. 예전 한도 안내를 띄운다.
    const isAnswered = roundText.trim() !== "" && toolUseBlocks(result).length === 0;
    return { roundText, end: isAnswered ? finalCase.answered : finalCase.unanswered };
  } catch (error) {
    // 마지막 답은 덤이다. 실패해도(컨텍스트 초과 등) 그때까지의 도구 기록은 예전처럼 남긴다.
    // 던지면 채팅 뷰가 응답을 기록하지 않아, 모델이 다음 턴에 한 일을 모른다.
    console.error("[agent-loop] 도구 한도 뒤 마지막 답 호출 실패:", error);
    return { roundText: "", end: finalCase.unanswered };
  }
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<AgentLoopResult> {
  const { signal, hooks } = options;
  const conversation = [...options.messages];
  let text = "";
  let failures: ToolFailureState = { consecutive: 0, byTool: {} };
  const toolCalls: ToolCallRecord[] = [];
  // 끝나는 길이 여럿이라 결과는 여기서만 만든다.
  const finish = (end: AgentLoopEnd): AgentLoopResult => ({ text, end, toolCalls });
  const answerAndFinish = async (finalCase: FinalAnswerCase): Promise<AgentLoopResult> => {
    const final = await answerFromGathered(conversation, options, finalCase);
    text += final.roundText;
    return finish(final.end);
  };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) return finish("aborted");

    const { roundText, result } = await converseRound(conversation, options);
    text += roundText;
    if (result === null) return finish("aborted");

    conversation.push({ role: "assistant", content: toAssistantContent(result.contentBlocks) });
    const blocks = toolUseBlocks(result);
    if (blocks.length === 0) return finish(result.stopReason === MAX_TOKENS_STOP ? "truncated" : "done");

    const toolResults: unknown[] = [];
    let hasTooManyFailures = false;
    for (const block of blocks) {
      if (signal.aborted) return finish("aborted");
      const output = await hooks.executeTool(block, signal);
      // 중지로 끝난 도구도 남긴다. 끝까지 돈 내장 도구는 이미 볼트를 바꿨다.
      toolCalls.push(toToolCallRecord(block, output));
      // 중지로 끝난 도구의 결과는 실패로 세지 않는다. 세면 중지가 "도구 실패" 로 끝날 수 있다.
      if (signal.aborted) return finish("aborted");
      const tracked = updateToolFailureState(failures, block.name, output, MAX_TOOL_FAILURES);
      failures = tracked.state;
      if (tracked.shouldStop) hasTooManyFailures = true;
      toolResults.push({ toolResult: { toolUseId: block.toolUseId, name: block.name, content: [{ text: output }] } });
    }

    conversation.push({ role: "user", content: toolResults });
    hooks.onNextRound();
    // 실패 한도에 닿아도 이 응답의 호출은 끝까지 실행하고 다음 라운드만 막는다.
    // 예전에는 노트 20개를 한 번에 읽다 없는 경로 3개가 이어지면, 읽은 노트까지 버리고 답 없이 멈췄다.
    if (hasTooManyFailures) return answerAndFinish(TOOL_FAILURE_CASE);
  }

  return answerAndFinish(ROUND_LIMIT_CASE);
}
