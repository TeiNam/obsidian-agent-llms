// read_note 와 검색 발췌가 같이 쓰는 헤딩 절 자르기

/** Obsidian HeadingCache 에서 절을 자르는 데 필요한 것만 옮긴 모양. offset 은 헤딩 줄의 시작 위치다. */
export interface SectionHeading {
  heading: string;
  level: number;
  offset: number;
}

/**
 * 이름이 heading 인 절들을 문서 순서대로 돌려준다.
 *
 * 절은 헤딩 줄부터 그 뒤에 처음 나오는 같거나 높은 수준의 헤딩 전까지다(하위 헤딩 포함).
 * 이름은 앞뒤 공백만 무시하고 그대로 맞춘다. 맞는 것이 없을 때만 앞의 `##` 표시를 벗겨
 * 다시 맞춘다. 모델이 "## 결론"처럼 마크다운째 넘기는 경우가 있는데, 먼저 벗기면 이름이
 * `#`로 시작하는 헤딩(`## # 회고`)을 찾을 때 엉뚱한 절이 나온다.
 */
export function headingSections(
  content: string,
  headings: readonly SectionHeading[],
  heading: string
): string[] {
  return matchingIndexes(headings, heading).map((i) => {
    const { level, offset } = headings[i];
    const next = headings.slice(i + 1).find((h) => h.level <= level);
    return content.slice(offset, next?.offset ?? content.length).trimEnd();
  });
}

/** 헤딩 목록에 그 이름의 헤딩이 있는가. headingSections 와 같은 규칙으로 맞춘다. */
export function hasHeading(headings: readonly SectionHeading[], heading: string): boolean {
  return matchingIndexes(headings, heading).length > 0;
}

function matchingIndexes(headings: readonly SectionHeading[], heading: string): number[] {
  const wanted = heading.trim();
  const exact = indexesNamed(headings, wanted);
  return exact.length > 0 ? exact : indexesNamed(headings, wanted.replace(/^#{1,6}\s+/, ""));
}

function indexesNamed(headings: readonly SectionHeading[], name: string): number[] {
  if (name === "") return [];
  return headings.flatMap((h, i) => (h.heading.trim() === name ? [i] : []));
}
