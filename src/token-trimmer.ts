import type { ConverseMessage, ToolDefinition } from "./types";

// ASCII(영문·숫자·기호) 몇 자가 한 토큰인지. 한글·한자·가나는 estimateTextTokens 가 글자마다 한 토큰으로 센다.
export const CHARS_PER_TOKEN = 2.5;
/** 이 코드 미만은 ASCII 다 */
const ASCII_END = 0x80;

/**
 * 글의 토큰 수 어림. ASCII 는 CHARS_PER_TOKEN 자에 한 토큰, 그 밖의 글자는 UTF-16 단위마다 한 토큰이다.
 * Claude 는 한글·한자를 글자마다 한 토큰 꼴로 쓴다. 모든 글자를 2.5자로 나누면 한글 대화를 2배 넘게 적게 센다.
 */
export function estimateTextTokens(text: string): number {
  let ascii = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < ASCII_END) ascii++;
  }
  return Math.ceil(ascii / CHARS_PER_TOKEN + (text.length - ascii));
}

// 컨텍스트 윈도우 기본값 (토큰 단위, 200K)
// messageTokenBudget()에 contextWindow 파라미터가 전달되지 않을 때 사용
const DEFAULT_CONTEXT_WINDOW = 200_000;
// 컨텍스트 윈도우의 80%를 메시지 허용 한도로 설정
const CONTEXT_USAGE_RATIO = 0.8;
// 이름으로 한도를 알 수 없는 모델에 쓰는 값. 실제보다 크게 잡으면 요청이 거절된다.
const FALLBACK_CONTEXT_WINDOW = 128_000;
// Claude 5 이후 모델 이름(opus·sonnet·haiku·fable·mythos). 두 자리 버전도 받는다.
const CLAUDE_5_OR_LATER = /claude-(?:opus|sonnet|haiku|fable|mythos)-(?:[5-9]|\d{2,})/i;
// 모델 이름 패턴별 컨텍스트 한도(토큰). 위에서부터 처음 맞는 것을 쓴다.
// Claude 5 이후와 GPT-6 이후는 Bedrock 모델 카드(2026-12 확인) 값이다. 4.x 이하 Claude 는 200K 로 둔다.
const CONTEXT_WINDOWS: ReadonlyArray<readonly [RegExp, number]> = [
  [/gemini/i, 1_048_576],
  [/gpt-4\.1/i, 1_047_576],
  [/gpt-5/i, 400_000],
  [/gpt-(?:[6-9]|\d{2,})/i, 1_050_000],
  [CLAUDE_5_OR_LATER, 1_000_000],
  [/claude|\bo[134](-|$)/i, 200_000],
  [/nova-(pro|lite|premier)/i, 300_000],
];
// 이름으로 최대 출력을 알 수 없는 모델에 남기는 답의 몫(예전 최대 토큰 기본값)
const FALLBACK_OUTPUT_TOKENS = 32_000;
// 모델 이름 패턴별 최대 출력(토큰). 요청에는 싣지 않고(공급자가 모델 최대값을 쓴다) 입력 예산에서 답의 몫으로만 뺀다.
// 4.x 이하 Claude 는 가장 큰 64K 로 둔다. 실제보다 크게 잡으면 입력 예산이 줄 뿐 요청은 거절되지 않는다.
const OUTPUT_LIMITS: ReadonlyArray<readonly [RegExp, number]> = [
  [/gemini/i, 65_536],
  [/gpt-(?:[5-9]|\d{2,})/i, 128_000],
  [CLAUDE_5_OR_LATER, 128_000],
  [/claude/i, 64_000],
  [/\bo[134](-|$)/i, 100_000],
];

/**
 * 모델의 컨텍스트 한도(토큰) 추정값. 대화 자르기와 사용량 표시에 쓴다.
 *
 * shortcut: 모델 이름으로 추정한다. 공급자 API로 한도를 조회하게 되면 그 값으로 바꾼다.
 * Ollama 는 서버가 모델을 띄운 문맥 길이가 실제 한도라, 답하기 전에 따로 읽는다(ollama-context.ts).
 */
export function contextWindowFor(modelId: string): number {
  return CONTEXT_WINDOWS.find(([pattern]) => pattern.test(modelId))?.[1] ?? FALLBACK_CONTEXT_WINDOW;
}

/** 모델이 한 번에 낼 수 있는 출력(토큰) 추정값. 입력 예산에서 답의 몫을 남길 때 쓴다. */
export function maxOutputTokensFor(modelId: string): number {
  return OUTPUT_LIMITS.find(([pattern]) => pattern.test(modelId))?.[1] ?? FALLBACK_OUTPUT_TOKENS;
}
// 시스템 프롬프트 등 기본 예약 토큰 수
const BASE_RESERVED_TOKENS = 3000;
// 최소 유지할 메시지 수 (마지막 user + assistant 쌍)
const MIN_MESSAGES = 2;

/** 이미지 한 장의 토큰 추정치. 공급자가 크기를 줄여 받으므로 바이트 수와 상관없다(Claude 기준 최대 약 1,600). */
const IMAGE_TOKENS = 1_600;
/** 문서(PDF 등) 바이트당 토큰. 글자를 뽑아 받으면 1MB 가 수만 토큰 안쪽이다. */
const DOCUMENT_BYTES_PER_TOKEN = 40;

/**
 * 메시지 배열의 토큰 수를 추정합니다.
 * JSON 으로 쓴 글을 estimateTextTokens 로 재고, 첨부(이미지·문서)는 따로 셉니다.
 */
export function estimateTokens(messages: readonly ConverseMessage[]): number {
  let attachmentTokens = 0;
  // 첨부 바이트를 JSON 으로 쓰면 1바이트가 숫자 3~4자가 된다. 200KB PDF 하나가 83만 토큰으로 잡혀 앞 대화가 다 잘렸다.
  const json = JSON.stringify(messages, (key, value: unknown) => {
    const bytes = attachmentBytes(key, value);
    if (bytes === null) return value;
    attachmentTokens += attachmentTokenEstimate(key === "image" ? "image" : "document", bytes);
    return key;
  });
  return estimateTextTokens(json) + attachmentTokens;
}

/** 첨부 하나의 토큰 어림. 대화 자르기와 사용량 고리(context-ring.ts)가 같은 값을 쓴다. */
export function attachmentTokenEstimate(kind: "image" | "document", byteLength: number): number {
  return kind === "image" ? IMAGE_TOKENS : Math.ceil(byteLength / DOCUMENT_BYTES_PER_TOKEN);
}

/** Converse 첨부 블록(`image`·`document` 의 source.bytes)이면 바이트 수, 아니면 null. */
function attachmentBytes(key: string, value: unknown): number | null {
  if (key !== "image" && key !== "document") return null;
  const bytes = (value as { source?: { bytes?: unknown } } | null)?.source?.bytes;
  return bytes instanceof Uint8Array ? bytes.byteLength : null;
}

/**
 * 대화 메시지에 쓸 수 있는 토큰. 문맥 한도의 80% 와 (한도 − 출력 몫) 중 작은 쪽에서
 * 시스템 프롬프트·도구 정의 몫을 뺀다. Claude·GPT 는 입력과 출력(모델 최대 출력)이 같은 한도를
 * 나눠 쓰고, 합이 넘으면 요청을 거절한다.
 * 시스템 프롬프트는 systemTokens 와 기본 예약 중 큰 쪽을 뺀다. 스킬·추가 지침이 붙으면 기본 예약을 넘는다.
 */
export function messageTokenBudget(
  tools: readonly ToolDefinition[],
  contextWindow = DEFAULT_CONTEXT_WINDOW,
  maxOutputTokens = 0,
  systemTokens = 0
): number {
  const toolTokens = tools.length === 0 ? 0 : estimateTextTokens(JSON.stringify(tools));
  const usable = Math.min(contextWindow * CONTEXT_USAGE_RATIO, contextWindow - maxOutputTokens);
  return usable - (Math.max(BASE_RESERVED_TOKENS, systemTokens) + toolTokens);
}

/**
 * 대화가 budgetTokens(보통 messageTokenBudget, 남길 자리가 있으면 그만큼 뺀 값) 안에 들도록 오래된 메시지를 제거합니다.
 * 원본 배열을 직접 수정(mutate)합니다.
 *
 * - 토큰 추정: estimateTokens (첨부 이미지·문서는 따로 센다)
 * - 최소 마지막 2개 메시지까지만 예산을 따져 지운다
 * - Converse API 규약: 첫 메시지는 반드시 user 역할이어야 함. 둘만 남아도 assistant 로 시작하면 지운다
 */
export function trimConversationHistory(messages: ConverseMessage[], budgetTokens: number): void {
  let currentTokens = estimateTokens(messages);

  // 토큰 한도 초과 시 오래된 메시지부터 제거
  while (currentTokens > budgetTokens && messages.length > MIN_MESSAGES) {
    messages.shift();
    currentTokens = estimateTokens(messages);
  }

  // 예전에는 둘이 남으면 멈춰 [assistant, user] 로 보냈고, Bedrock 은 그 요청을 거절했다.
  // 마지막 메시지(이번 질문)는 지우지 않는다.
  while (messages.length > 1 && messages[0]?.role === "assistant") {
    messages.shift();
  }
}
