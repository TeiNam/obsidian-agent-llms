import type { ConverseMessage, ToolDefinition } from "./types";

// 토큰 추정 비율: 한국어 혼합 기준 약 2.5자/토큰
export const CHARS_PER_TOKEN = 2.5;

// 컨텍스트 윈도우 기본값 (토큰 단위, 200K)
// trimConversationHistory()에 contextWindow 파라미터가 전달되지 않을 때 사용
const DEFAULT_CONTEXT_WINDOW = 200_000;
// 컨텍스트 윈도우의 80%를 메시지 허용 한도로 설정
const CONTEXT_USAGE_RATIO = 0.8;
// 이름으로 한도를 알 수 없는 모델에 쓰는 값. 실제보다 크게 잡으면 요청이 거절된다.
const FALLBACK_CONTEXT_WINDOW = 128_000;
// 모델 이름 패턴별 컨텍스트 한도(토큰). 위에서부터 처음 맞는 것을 쓴다.
const CONTEXT_WINDOWS: ReadonlyArray<readonly [RegExp, number]> = [
  [/gemini/i, 1_048_576],
  [/gpt-4\.1/i, 1_047_576],
  [/gpt-5/i, 400_000],
  [/claude|\bo[134](-|$)/i, 200_000],
  [/nova-(pro|lite|premier)/i, 300_000],
];

/**
 * 모델의 컨텍스트 한도(토큰) 추정값. 대화 자르기와 사용량 표시에 쓴다.
 *
 * shortcut: 모델 이름으로 추정한다. 공급자 API로 한도를 조회하게 되면 그 값으로 바꾼다.
 * Ollama는 서버 설정(num_ctx)이 실제 한도라 여기서 알 수 없고, 넘치면 서버가 앞쪽을 자른다.
 */
export function contextWindowFor(modelId: string): number {
  return CONTEXT_WINDOWS.find(([pattern]) => pattern.test(modelId))?.[1] ?? FALLBACK_CONTEXT_WINDOW;
}
// 시스템 프롬프트 등 기본 예약 토큰 수
const BASE_RESERVED_TOKENS = 3000;
// 최소 유지할 메시지 수 (마지막 user + assistant 쌍)
const MIN_MESSAGES = 2;

/**
 * 메시지 배열의 토큰 수를 추정합니다.
 * 한국어 혼합 기준 약 2.5자/토큰 비율을 사용합니다.
 */
export function estimateTokens(messages: ConverseMessage[]): number {
  return Math.ceil(JSON.stringify(messages).length / CHARS_PER_TOKEN);
}

/**
 * 컨텍스트 윈도우 초과를 방지하기 위해 오래된 메시지를 제거합니다.
 * 원본 배열을 직접 수정(mutate)합니다.
 *
 * - 토큰 추정: JSON.stringify(messages).length / CHARS_PER_TOKEN
 * - 컨텍스트 윈도우의 80% 초과 시 가장 오래된 메시지부터 제거
 * - 시스템 프롬프트 + 도구 정의 토큰도 예약
 * - 최소 마지막 2개 메시지(user + assistant)는 유지
 * - Converse API 규약: 첫 메시지는 반드시 user 역할이어야 함
 */
export function trimConversationHistory(
  messages: ConverseMessage[],
  tools: ToolDefinition[],
  contextWindow = DEFAULT_CONTEXT_WINDOW
): void {
  const MAX_MESSAGE_TOKENS = contextWindow * CONTEXT_USAGE_RATIO;
  // 도구 정의 크기도 토큰 예약에 포함
  const toolTokens = Math.ceil(JSON.stringify(tools).length / CHARS_PER_TOKEN);
  const reservedTokens = BASE_RESERVED_TOKENS + toolTokens;

  // 메시지에 사용 가능한 실제 토큰 한도
  const availableTokens = MAX_MESSAGE_TOKENS - reservedTokens;

  let currentTokens = estimateTokens(messages);

  // 토큰 한도 초과 시 오래된 메시지부터 제거
  while (currentTokens > availableTokens && messages.length > MIN_MESSAGES) {
    messages.shift();
    currentTokens = estimateTokens(messages);
  }

  // Converse API 규약: 첫 메시지는 반드시 user 역할이어야 함
  // 트리밍 후 첫 메시지가 assistant인 경우 제거
  while (messages.length > MIN_MESSAGES && messages[0]?.role === "assistant") {
    messages.shift();
  }
}
