// Ollama 서버가 모델을 띄운 문맥 길이를 읽어 둔다
//
// Ollama 는 모델을 띄울 때 문맥 길이를 정한다. 기본값은 GPU 메모리에 따라 4K·32K·256K 이고, 앱 설정이나
// OLLAMA_CONTEXT_LENGTH 로 바꾼다. 모델 이름으로는 알 수 없어 예전에는 128K 로 어림하고 노트를 읽어 넣었다.
// 실제 문맥이 4K 면 서버가 넘친 앞쪽을 잘라, 모델은 지시문·도구 설명·노트의 일부만 보고 엉뚱하게 답했다.
// 그래서 답하기 전에 /api/ps 가 알려 주는 context_length 를 읽는다.

import { requestUrl } from "obsidian";
import { maxOutputTokensFor } from "./token-trimmer";

/** /api/ps 를 기다리는 한도 */
const PS_TIMEOUT_MS = 10_000;
/** 모델이 뜨기를 기다리는 한도. Ollama 의 기본 적재 한도(OLLAMA_LOAD_TIMEOUT 5분)와 같다. */
const LOAD_TIMEOUT_MS = 5 * 60_000;
/** 답의 몫은 문맥의 이 분의 1 이다. 4K 문맥에 32,000토큰을 남기면 입력 자리가 없다. */
const ANSWER_SHARE_DIVISOR = 4;
/** 문맥이 커도 답의 몫은 이만큼까지다(이름으로 모르는 모델의 몫과 같다). */
const MAX_ANSWER_TOKENS = 32_000;

interface OllamaPsResponse {
  models?: unknown;
}

/** 마지막으로 읽은 모델과 그 문맥 길이. 답할 때마다 다시 읽어 서버 설정이 바뀌어도 따라간다. */
let detected: { readonly model: string; readonly tokens: number | null } | null = null;

/** 이 모델을 띄운 문맥 길이(토큰). 아직 모르면 null 이다 — 이름으로 어림한다. */
export function knownOllamaContext(model: string): number | null {
  return detected !== null && detected.model === model ? detected.tokens : null;
}

/** 답의 몫(토큰). 문맥 길이를 알면 그 1/4(많아도 32,000), 모르면 이름으로 어림한다. */
export function ollamaAnswerTokens(model: string): number {
  const context = knownOllamaContext(model);
  if (context === null) return maxOutputTokensFor(model);
  return Math.min(MAX_ANSWER_TOKENS, Math.floor(context / ANSWER_SHARE_DIVISOR));
}

/**
 * 서버에 물어 이 모델의 문맥 길이를 새로 읽는다. 모델이 떠 있지 않으면 빈 요청으로 먼저 띄운다.
 * 알아내지 못하면 모른다고 두고, 던지지 않는다 — 감지는 덤이고 답은 이름으로 어림한 한도로 보낸다.
 */
export async function refreshOllamaContext(baseUrl: string, model: string, signal?: AbortSignal): Promise<void> {
  try {
    let entry = await loadedEntry(baseUrl, model, signal);
    if (entry === undefined && !signal?.aborted) {
      // 곧 답할 모델이라 어차피 뜬다. 먼저 띄워야 서버가 정한 길이를 /api/ps 에서 읽을 수 있다.
      const load = requestUrl({
        url: `${baseUrl}/api/generate`,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
        throw: false,
      });
      await settleWithin(load, LOAD_TIMEOUT_MS, signal);
      entry = await loadedEntry(baseUrl, model, signal);
    }
    // 중지했으면 서버의 답을 받지 못한 것이다. 모른다고 덮으면 전에 읽은 길이가 사라진다.
    if (signal?.aborted) return;
    detected = { model, tokens: contextLengthOf(entry) };
  } catch (error) {
    console.error("[ollama-context] 문맥 길이를 읽지 못했습니다:", error);
    detected = { model, tokens: null };
  }
}

/** /api/ps 에서 이 모델의 항목. 떠 있지 않으면 undefined, 묻지 못했으면 null 이다. */
async function loadedEntry(
  baseUrl: string,
  model: string,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null | undefined> {
  // 중지했으면 묻지 않는다. requestUrl 은 시작하면 멈출 수 없다.
  if (signal?.aborted) return null;
  const response = await settleWithin(
    requestUrl({ url: `${baseUrl}/api/ps`, method: "GET", throw: false }),
    PS_TIMEOUT_MS,
    signal
  );
  if (response === undefined || response.status < 200 || response.status >= 300) return null;
  const models = (response.json as OllamaPsResponse | undefined)?.models;
  if (!Array.isArray(models)) return null;
  const wanted = withTag(model);
  return models.find((raw): raw is Record<string, unknown> => {
    if (typeof raw !== "object" || raw === null) return false;
    const { name, model: id } = raw as Record<string, unknown>;
    return [name, id].some((value) => typeof value === "string" && withTag(value) === wanted);
  });
}

/** 태그 없는 이름은 Ollama 가 :latest 로 읽는다. 레지스트리 경로(hf.co/…/repo:Q4)의 콜론은 마지막 조각에서만 본다. */
function withTag(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1).includes(":") ? name : `${name}:latest`;
}

function contextLengthOf(entry: Record<string, unknown> | null | undefined): number | null {
  const length = entry?.context_length;
  return typeof length === "number" && Number.isSafeInteger(length) && length > 0 ? length : null;
}

/** promise 의 값을 기다린다. 실패하거나 시간이 지나거나 중지되면 undefined. requestUrl 은 멈출 수 없어 기다림만 멈춘다. */
function settleWithin<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T | undefined> {
  return new Promise((resolve) => {
    const finish = (value: T | undefined): void => {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      resolve(value);
    };
    const stop = (): void => finish(undefined);
    const timer = window.setTimeout(stop, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    // 기다림을 먼저 멈춰도 요청의 실패는 여기서 받는다. 받을 곳이 없으면 처리되지 않은 거부가 남는다.
    promise.then(finish, stop);
    if (signal?.aborted) stop();
  });
}
