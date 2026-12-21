// 지난 턴의 기억 — 답에서 쓴 도구와 질문에 붙인 파일을 짧게 남기고, 보낼 때 그 턴의 글로 펼친다
//
// 도구 호출은 한 응답(에이전트 루프) 안에만 있고 첨부는 가장 최근 질문에만 실린다. 그래서 다음 턴이나
// 다시 연 대화에서 모델은 무엇을 읽고 바꿨는지 모른 채 같은 일을 되풀이하거나 앞말과 어긋났다.
// 공급자별 tool_use·tool_result 블록은 다시 보내지 않고 일반 텍스트로 펼친다 — 네 백엔드가 모두 받는다.
// 첨부는 경로만 남긴다. 예전 첨부 내용을 매번 다시 보내면 비용이 든다.

import type { AgentLoopEnd } from "./agent-loop";
import type { ViewLang } from "./chat-view-i18n";
import { getErrorMessage } from "./error-utils";
import { isToolError } from "./tool-failure-tracker";
import type { ChatMessage, ContentBlockToolUse, ToolCallRecord } from "./types";

/** 답 하나에 남기는 도구 호출 수. 한 달 치 노트를 읽은 답도 다음 턴이 무엇을 읽었는지 안다. */
export const MAX_TOOL_RECORDS = 50;
/** 도구 결과 발췌 한도(글자) */
export const TOOL_RESULT_EXCERPT_CHARS = 1000;
/** 결과를 위 한도까지 남기는 앞쪽 호출 수. 뒤쪽은 짧게 줄여 세션 파일이 불어나지 않게 한다(세션 수 상한은 MAX_SESSIONS). */
const FULL_TOOL_RECORDS = 10;
/** 앞쪽 뒤 호출의 결과 발췌 한도(글자) */
const SHORT_TOOL_RESULT_CHARS = 100;
/** 도구 입력 요약 한도(글자) */
const TOOL_INPUT_SUMMARY_CHARS = 200;
/** 경로 목록 요약 한도(글자). read_notes 로 한 달 치를 읽어도 경로가 다 남는다. */
const TOOL_PATHS_SUMMARY_CHARS = 1000;
/** 질문 하나에 남기는 첨부 경로 수 */
export const MAX_ATTACHMENT_RECORDS = 20;
/** 답에 남기는 오류 메시지 한도(글자) */
const ERROR_RECORD_CHARS = 500;

/** 답이 끝난 모습. 다시 열 때 같은 한도·오류 안내를 그리려고 남긴다 */
export interface AnswerOutcome {
  end?: AgentLoopEnd;
  error?: unknown;
  /** Ollama 가 모델을 너무 작은 문맥으로 띄웠으면 그 길이(smallOllamaContext), 아니면 null */
  ollamaSmallContext?: number | null;
}

/** 도구 호출 하나를 대화 기록용으로 줄인다. 입력은 경로나 잘린 JSON, 결과는 앞부분만 남긴다. */
export function toToolCallRecord(block: ContentBlockToolUse, output: string): ToolCallRecord {
  return {
    name: block.name,
    input: inputSummary(block.input),
    ...(isToolError(output) ? { failed: true } : {}),
    result: excerpt(output, TOOL_RESULT_EXCERPT_CHARS),
  };
}

/** 입력 요약: 경로, 경로 목록, 그 밖에는 잘린 JSON. */
function inputSummary(input: ContentBlockToolUse["input"] | null | undefined): string {
  // 일부 공급자는 인자 JSON 이 null 이어도 그대로 넘긴다. 기록 때문에 루프가 멈추면 안 된다.
  const path: unknown = input?.path;
  if (typeof path === "string") return excerpt(path, TOOL_INPUT_SUMMARY_CHARS);
  const paths: unknown = input?.paths;
  if (Array.isArray(paths) && paths.every((p) => typeof p === "string")) {
    return excerpt(paths.join(", "), TOOL_PATHS_SUMMARY_CHARS);
  }
  return excerpt(JSON.stringify(input) ?? "", TOOL_INPUT_SUMMARY_CHARS);
}

/**
 * 대화 기록에 남길 답. 글도 도구도 없으면 null.
 *
 * 도구만 쓰고 끝난 답(중지·도구 한도)도 남긴다 — 그래야 다음 턴의 모델이 이미 바꾼 노트를 안다.
 * 도구가 없으면 필드를 만들지 않아 예전과 같은 모양으로 저장된다.
 */
export function assistantRecord(
  text: string,
  toolCalls: readonly ToolCallRecord[],
  timestamp: number,
  outcome: AnswerOutcome = {}
): ChatMessage | null {
  if (!text && toolCalls.length === 0) return null;
  const kept = toolCalls
    .slice(0, MAX_TOOL_RECORDS)
    .map((call, i) => (i < FULL_TOOL_RECORDS ? call : { ...call, result: excerpt(call.result, SHORT_TOOL_RESULT_CHARS) }));
  return {
    role: "assistant",
    content: text,
    timestamp,
    ...(kept.length > 0 ? { toolCalls: kept } : {}),
    // 다시 연 대화에서도 한도·오류 안내를 그린다. 그러지 않으면 잘리거나 실패한 답이 다 쓴 답처럼 보인다.
    ...(outcome.end !== undefined && outcome.end !== "done" ? { end: outcome.end } : {}),
    ...(outcome.error !== undefined ? { error: excerpt(getErrorMessage(outcome.error), ERROR_RECORD_CHARS) } : {}),
    ...(typeof outcome.ollamaSmallContext === "number" ? { ollamaSmallContext: outcome.ollamaSmallContext } : {}),
  };
}

/** 대화 기록에 남길 질문. 붙인 파일(텍스트·바이너리)은 경로만 남기고 내용은 남기지 않는다. */
export function userRecord(text: string, timestamp: number, ...attached: ReadonlyMap<string, unknown>[]): ChatMessage {
  const paths = attached.flatMap((files) => [...files.keys()]).slice(0, MAX_ATTACHMENT_RECORDS);
  return { role: "user", content: text, timestamp, ...(paths.length > 0 ? { attachments: paths } : {}) };
}

/** 대화 기록의 메시지 하나를 모델이 볼 글로 펼친다. 기록이 없으면 본문 그대로다. */
export function messageTextForModel(message: ChatMessage, t: ViewLang): string {
  const notes: string[] = [];
  const attachments = recorded(message.attachments);
  if (attachments.length > 0) notes.push(t.memoryAttachments(attachments.join(", ")));
  const calls = recorded(message.toolCalls);
  if (calls.length > 0) notes.push([t.memoryToolsHeader, ...calls.map((call) => toolCallLine(call, t))].join("\n"));
  return [message.content, ...notes].filter((part) => part !== "").join("\n\n");
}

/** 다시 그린 답·내보낸 대화에 붙이는 한 줄: 쓴 도구 수와 이름. 도구가 없으면 빈 문자열 */
export function toolSummaryLine(toolCalls: readonly ToolCallRecord[] | undefined, t: ViewLang): string {
  // 문맥 한도로 실행하지 않은 호출은 답하는 동안에도 보이지 않았다. 다시 그릴 때도 세지 않는다.
  const calls = recorded(toolCalls).filter((call) => !call.skipped);
  if (calls.length === 0) return "";
  return t.toolsUsedSummary(calls.length, [...new Set(calls.map((call) => call.name))].join(", "));
}

function toolCallLine(call: ToolCallRecord, t: ViewLang): string {
  const marks = [call.failed ? t.memoryToolFailed : "", call.cut ? t.memoryToolCut : ""].filter((mark) => mark !== "");
  return `- ${call.name}(${call.input})${marks.map((mark) => ` [${mark}]`).join("")}: ${call.result}`;
}

// 세션 파일은 손으로 고치거나 동기화 중에 깨질 수 있다. 배열이 아니면 기록이 없는 것으로 본다.
function recorded<T>(value: readonly T[] | undefined): readonly T[] {
  return Array.isArray(value) ? (value as readonly T[]) : [];
}

/** 공백을 한 칸으로 줄이고 한도에서 자른다. 이모지 같은 글자를 반으로 쪼개지 않는다. */
function excerpt(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const code = flat.charCodeAt(max - 1);
  const end = code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
  return `${flat.slice(0, end)}…`;
}
