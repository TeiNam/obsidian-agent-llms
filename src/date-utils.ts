// 날짜 문자열 helper

/**
 * Date → 기기 시간대 기준 "YYYY-MM-DD" 문자열 (월/일 2자리 zero-pad).
 * toISOString 은 UTC 라서 한국 시간 오전 9시 전에는 하루 전 날짜가 나온다.
 */
export function buildDateStr(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
