// 줄 단위 텍스트 diff — 종합 노트 재생성 diff 와 도구 확인 모달 미리보기가 함께 쓴다

/**
 * 공통 앞뒤 줄을 뺀 한 덩어리 변경 구간을 지운 줄("- ")·새 줄("+ ") 순서로 돌려준다.
 * 두 텍스트가 같으면 빈 배열이다.
 */
export function diffLines(before: string, after: string): string[] {
  if (before === after) return [];
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start++;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }

  // ponytail: 단일 변경 창 diff다. 여러 산발 변경의 정밀 정렬이 필요해질 때 LCS로 교체한다.
  return [
    ...oldLines.slice(start, oldEnd).map((line) => `- ${line}`),
    ...newLines.slice(start, newEnd).map((line) => `+ ${line}`),
  ];
}
