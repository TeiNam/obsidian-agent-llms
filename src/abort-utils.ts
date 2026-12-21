// AI 생성 중지 제어 유틸리티
// 스트리밍 취소(AbortSignal) 또는 DOMException(AbortError)를 일반 오류와 구분한다.

/**
 * AbortSignal/DOMException(AbortError) 기반 취소 여부 판별
 * @param error - 검사할 오류 값 (catch로 받은 unknown)
 * @param signal - 선택적 AbortSignal (전달 시 aborted 여부 우선 확인)
 * @returns 신호가 중단되었거나 오류가 AbortError이면 true, 아니면 false
 */
export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  return false;
}

/** 중지 오류의 메시지. 신호에 사유가 없을 때 쓴다. */
const STOPPED_MESSAGE = "The user stopped the response.";

/** 중지된 요청을 거부할 오류. 신호의 사유(보통 AbortError)를 그대로 쓴다 — isAbortError 가 알아본다. */
export function abortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason;
  return reason instanceof Error ? reason : new DOMException(STOPPED_MESSAGE, "AbortError");
}

/** 중지됐으면 중지 오류를 던진다. 오래 걸리는 읽기(노트 묶음, PDF 쪽)가 한 단계마다 부른다. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}
