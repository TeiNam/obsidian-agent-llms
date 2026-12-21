// 검색 결과 발췌 — 결과 수에 맞춘 발췌 길이와, 맞은 글이 인용할 절에서 나왔는지 대보기

import { MATCHED_TEXT_MAX_CHARS } from "./index-search";

/** 한 번의 검색 결과에 싣는 발췌의 대략적 총량. 결과가 많으면 결과마다 발췌를 줄인다. */
const SEARCH_EXCERPT_BUDGET_CHARS = 20_000;
/** 결과가 아무리 많아도 결과마다 보이는 발췌 길이(1.0.1까지의 상한). */
const MIN_EXCERPT_CHARS = 500;

/**
 * 결과 수에 맞춘 결과당 발췌 상한. 10개까지는 2,000자이고, 더 많으면 줄인다(최소 500자).
 * 도구 결과는 루프 안에서 줄지 않고 라운드마다 다시 보내므로, 한 번의 검색이 대화를 채우면
 * 이어지는 라운드가 문맥 한도를 넘는다.
 */
export function excerptLimit(resultCount: number): number {
  const share = Math.floor(SEARCH_EXCERPT_BUDGET_CHARS / Math.max(1, resultCount));
  return Math.max(MIN_EXCERPT_CHARS, Math.min(MATCHED_TEXT_MAX_CHARS, share));
}

/** 맞은 글이 어느 절에서 나왔는지 대볼 줄의 최소 길이. 짧은 줄(`# 진행`, `---`)은 절마다 겹친다. */
const SECTION_PROBE_MIN_CHARS = 8;

/**
 * 맞은 글이 이 절들에서 나왔는지. 청크는 다음 절로 넘어가기도 하므로 통째 포함은 보지 않고,
 * 충분히 긴 줄 하나라도 절 안에 있으면 그렇다고 본다. 대볼 줄이 없으면 판단하지 않는다(true).
 * `#` 로 시작하는 줄은 대보지 않는다. 코드 블록의 `# 주석` 은 같은 이름의 헤딩 줄(`## 주석`)에 들어 있다.
 */
export function comesFromSections(sections: readonly string[], matched: string): boolean {
  const probes = matched
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= SECTION_PROBE_MIN_CHARS && !line.startsWith("#"));
  if (probes.length === 0) return true;
  return sections.some((section) => probes.some((probe) => section.includes(probe)));
}
