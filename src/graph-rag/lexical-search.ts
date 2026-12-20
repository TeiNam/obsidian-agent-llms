// ============================================
// 어휘 검색 (BM25) — 순수 함수
// ============================================
// 하이브리드 검색의 어휘 쪽이다. 질의를 토큰으로 쪼개 후보마다 BM25 점수를 내고, 질의어가
// 가장 많이 나온 청크와 그 주변 발췌·헤딩을 찾는다.
//
// Vault I/O도 임베딩 호출도 하지 않는다. 순위 규칙만 담아 테스트 가능하게 둔다.

import type { VaultIndexEntry } from "../types";
import { contentHash } from "../content-hash";

/**
 * 어휘 적중 구간의 길이(문자).
 *
 * 적중어 주변만 담아야 맞은 문자열이 보인다. 청크 전체(최대 2,000자)를 돌려주면 적중어가
 * 뒤쪽에 묻힌다. 채팅 도구는 이 창을 통째로 담은 절이 2,000자 이하면 그 절 전체를 보인다.
 */
const LEXICAL_WINDOW_CHARS = 500;

/**
 * 텍스트에 질의어가 몇 번 나오는지.
 *
 * **라틴 토큰은 단어 경계로 센다.** 부분문자열로 세면 `is`가 `this`·`list`·`history`에
 * 걸려 무관한 노트가 어휘 상위로 올라가고, 예약 슬롯이 그 노트를 결과에 밀어넣어 관련
 * 있는 dense 결과를 밀어낸다.
 *
 * CJK는 경계 규칙을 그대로 쓸 수 없다(띄어쓰기 없이 붙는다). 그쪽은 부분문자열로 센다 —
 * 한글 2자 토큰은 그 자체로 의미 단위인 경우가 많다.
 *
 */
function countTerm(text: string, term: string): number {
  return termCounter(term)(text);
}

/** 한 질의어의 셈 함수. 정규식을 한 번만 만들어 여러 노트에 쓴다(countTerm과 같은 규칙). */
function termCounter(term: string): (text: string) => number {
  if (term === "") return () => 0;

  const boundary = boundaryPattern(term);
  // match는 전역 정규식의 lastIndex를 0에서 시작하므로 같은 객체를 다시 써도 된다.
  if (boundary !== null) return (text) => text.match(boundary)?.length ?? 0;

  return (text) => {
    let count = 0;
    for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) count++;
    return count;
  };
}

/**
 * 질의어가 텍스트에서 처음 나오는 위치. 없으면 -1.
 *
 * `countTerm`과 **같은 규칙**을 쓴다. `indexOf`로 찾으면 라틴 토큰에서 부분문자열 위치가
 * 나온다 — 청크 앞에 `this`가 있고 실제 `is`가 500자 뒤에 있으면 발췌 창이 엉뚱한 곳을
 * 잘라 정작 적중어가 빠진다.
 */
function firstTermIndex(text: string, term: string): number {
  if (term === "") return -1;

  const boundary = boundaryPattern(term);
  if (boundary !== null) {
    const match = boundary.exec(text);
    // 패턴이 앞 경계 글자를 함께 잡으므로 그 길이만큼 건너뛴다.
    return match === null ? -1 : match.index + match[1].length;
  }

  return text.indexOf(term);
}

/** 라틴 토큰의 단어 경계 정규식. 라틴이 아니면 null(부분문자열로 센다). */
function boundaryPattern(term: string): RegExp | null {
  if (!/^[a-z0-9]+$/.test(term)) return null;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // lookbehind는 iOS 16.4 미만에서 SyntaxError다. 앞 경계는 그룹으로 잡는다.
  return new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, "g");
}

/** 질의를 어휘 검색용 토큰으로 쪼갠다. */
export function splitQueryTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

/** BM25 포화 계수와 길이 보정 계수(표준값). */
const BM25_K1 = 1.2;
const BM25_B = 0.75;

/**
 * 후보마다 질의어 빈도를 **한 번만** 세어 IDF 가중치와 BM25 점수를 낸다.
 *
 * 예전에는 IDF를 구할 때 한 번, 점수를 낼 때 또 한 번, 하이브리드 검색이 IDF를 다시 구할 때
 * 또 한 번 모든 노트의 전체 본문을 훑었다. 1만 노트에서는 검색마다 화면이 멈춘다.
 *
 * @returns 질의어별 IDF 가중치와, 점수가 0보다 큰 후보(점수 내림차순, 동점 시 경로 오름차순)
 */
export function rankLexical(
  terms: readonly string[],
  candidates: ReadonlyMap<string, VaultIndexEntry>
): { weights: Map<string, number>; scored: Array<{ entry: VaultIndexEntry; score: number }> } {
  const counters = terms.map(termCounter);
  const documents = terms.map(() => 0);
  const rows: Array<{ entry: VaultIndexEntry; length: number; frequencies: number[] }> = [];
  let totalLength = 0;
  for (const entry of candidates.values()) {
    const text = entry.searchText || `${entry.title}\n${entry.excerpt}`.toLowerCase();
    const frequencies = counters.map((count) => count(text));
    frequencies.forEach((frequency, i) => {
      if (frequency > 0) documents[i]++;
    });
    const length = Math.max(1, text.length);
    totalLength += length;
    rows.push({ entry, length, frequencies });
  }

  const total = candidates.size;
  // 표준 BM25 IDF. 모든 문서에 있는 단어는 낮고, 드문 단어는 높다.
  const weights = new Map(
    terms.map((term, i) => [term, Math.log(1 + (total - documents[i] + 0.5) / (documents[i] + 0.5))])
  );
  const averageLength = totalLength / Math.max(1, total);

  const scored: Array<{ entry: VaultIndexEntry; score: number }> = [];
  for (const { entry, length, frequencies } of rows) {
    const lengthNorm = 1 - BM25_B + BM25_B * (length / averageLength);
    const title = entry.title.toLowerCase();
    let score = 0;
    terms.forEach((term, i) => {
      const weight = weights.get(term) ?? 0;
      // 제목 매치는 BM25 본문 점수와 별도로 강하게 보상한다.
      if (counters[i](title) > 0) score += 3 * weight;
      const frequency = frequencies[i];
      if (frequency > 0) {
        // BM25 포화식: 같은 흔한 단어를 반복해도 점수가 선형으로 커지지 않는다.
        score += weight * (frequency * (BM25_K1 + 1)) / (frequency + BM25_K1 * lengthNorm);
      }
    });
    if (score > 0) scored.push({ entry, score });
  }

  // 점수 내림차순, 동점 시 경로 오름차순
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0;
  });
  return { weights, scored };
}

/**
 * 어휘 질의어가 가장 많이 나온 청크를 찾는다.
 *
 * dense 검색과 달리 어휘 검색은 노트 단위 `searchText`로 점수를 낸다. 그래서 "어느 절이
 * 맞았는가"를 따로 찾아야 하고, 그러지 않으면 인용 앵커를 붙일 근거도 LLM에 줄 본문도
 * 도입부밖에 없다.
 *
 * 청크가 없거나 어느 청크에도 질의어가 없으면 null — 그때는 excerpt로 폴백한다.
 */
export function bestLexicalChunk(
  entry: VaultIndexEntry | undefined,
  terms: readonly string[],
  weights: ReadonlyMap<string, number> = new Map()
): { heading: string | null; text: string; chunkHash: string } | null {
  let best: { heading: string | null; text: string; hits: number; at: number } | null = null;

  for (const chunk of entry?.chunks ?? []) {
    const lower = chunk.text.toLowerCase();
    let hits = 0;
    let first = -1;
    for (const term of terms) {
      // 점수 규칙은 keywordSearch와 같아야 한다 — 다르면 "어휘가 맞은 청크"가 실제로
      // 순위를 올린 근거와 어긋난다. 위치도 같은 규칙으로 찾는다.
      const count = countTerm(lower, term);
      if (count === 0) continue;
      const at = firstTermIndex(lower, term);
      hits += count * (weights.get(term) ?? 1);
      if (at >= 0 && (first < 0 || at < first)) first = at;
    }
    if (hits === 0) continue;
    if (best === null || hits > best.hits) {
      const at = Math.max(0, first);
      best = {
        // 청크의 heading은 **청크 시작 지점**의 헤딩이다. 한 청크가 `# 개요`와 `## 결정`을
        // 함께 담고 적중어가 결정 절에 있으면, 발췌는 결정 절을 보여주면서 앵커는 개요를
        // 가리킨다. 적중 오프셋 앞쪽에서 마지막 헤딩을 찾아 그것을 쓴다.
        heading: headingAtOffset(chunk.text, at) ?? chunk.heading ?? null,
        text: chunk.text,
        hits,
        at,
      };
    }
  }

  if (best === null) return null;
  // 적중어 **주변**을 자른다. 청크 전체를 돌려주면 적중어가 뒤쪽에 묻혀, 앞부분부터
  // 읽는 모델이 정작 맞은 문자열을 놓친다.
  return {
    heading: best.heading,
    text: windowAround(best.text, best.at),
    chunkHash: contentHash(best.text),
  };
}

/**
 * 청크 안에서 적중 오프셋이 든 줄까지의 마지막 ATX 헤딩. 없으면 null.
 *
 * 청크 텍스트에는 헤딩 줄이 그대로 들어 있다(청커는 크기로 자른다). 그래서 청크 안에서
 * 절이 바뀌는 경우가 있고, 그때 청크 시작 헤딩을 앵커로 쓰면 다른 절을 가리킨다.
 *
 * 적중 줄은 끝까지 본다. 헤딩에는 주제어가 흔해 적중이 헤딩 줄 안에 자주 오는데, 줄 중간에서
 * 자르면 그 줄이 헤딩으로 잡히지 않거나(앞 절이 앵커가 된다) 이름이 잘린다.
 */
function headingAtOffset(text: string, offset: number): string | null {
  const lineEnd = text.indexOf("\n", offset);
  const before = text.slice(0, lineEnd === -1 ? text.length : lineEnd);
  let found: string | null = null;
  // chunker와 같은 규칙 — 닫는 표식은 앞에 공백이 있을 때만 벗긴다.
  for (const m of before.matchAll(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/gm)) {
    const heading = m[1].trim();
    if (heading !== "") found = heading;
  }
  return found;
}

/** 적중 위치가 보이도록 앞뒤 문맥을 남기고 자른다. 문단 경계는 맞추지 않는다(단순함 우선). */
function windowAround(text: string, at: number, size = LEXICAL_WINDOW_CHARS): string {
  if (text.length <= size) return text;
  // 적중어가 창의 앞 1/4 지점에 오게 해서 뒤쪽 문맥을 더 남긴다.
  const start = Math.max(0, Math.min(at - Math.floor(size / 4), text.length - size));
  const slice = text.slice(start, start + size);
  return (start > 0 ? "… " : "") + slice + (start + size < text.length ? " …" : "");
}

/** windowAround 가 붙인 앞뒤 생략 표시를 벗긴다. 창이 원문의 어느 절에 있는지 찾을 때 쓴다. */
export function withoutWindowMarks(text: string): string {
  const head = text.startsWith("… ") ? text.slice(2) : text;
  return head.endsWith(" …") ? head.slice(0, -2) : head;
}
