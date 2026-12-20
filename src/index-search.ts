// 볼트 색인 검색 (Graph_RAG_Search) — 벡터 시드 → 그래프 이웃 → 통합 점수 → 어휘 검색과 순위 융합
//
// VaultIndexer.search 가 그때의 색인·클라이언트·설정을 넘겨 부른다. 색인은 읽기만 한다.

import type { IAiClient, Locale, VaultIndexEntry } from "./types";
import type { GraphRagResult, GraphRagSearchItem } from "./vault-indexer";
import { toolI18n } from "./tool-result-i18n";
import {
  searchWithDiagnostics,
  compareVectors,
  type NoteVectorScore,
} from "./graph-rag/vector-search";
import { traverseGraph, MAX_GRAPH_CANDIDATES } from "./graph-rag/graph-traversal";
import { combineAndRank } from "./graph-rag/score-combiner";
import { filterIndex, isFilterEmpty, type SearchFilter } from "./graph-rag/entry-filter";
import { fuseRanks, reserveSlots } from "./graph-rag/rank-fusion";
import { bestLexicalChunk, rankLexical, splitQueryTerms } from "./graph-rag/lexical-search";
import { contentHash } from "./content-hash";

/**
 * 검색 결과에 실을 적중 본문의 최대 길이.
 *
 * 청크 크기는 사용자 설정이고 상한이 MAX_CHUNK_SIZE(100만 자)다. 적중 본문은 그대로
 * LLM 프롬프트에 들어가므로(toSearchHits → 종합·모순·결정 추출) 경계를 두지 않으면
 * 설정 하나로 프롬프트가 무제한 커진다.
 *
 * 기본 청크 크기(2000)와 같게 잡아 기본 설정에서는 아무것도 잘리지 않는다.
 */
export const MATCHED_TEXT_MAX_CHARS = 2000;

/**
 * 적중 청크에서 검색 결과에 실을 필드를 뽑는다.
 *
 * 본문이 빈 청크(레거시 폴백)에는 matchedText를 붙이지 않는다 — 빈 문자열을 실으면
 * 소비자의 `matchedText || excerpt` 폴백이 의도대로 동작하지만, 필드가 있는데 비어
 * 있는 상태는 "맞은 내용이 없다"와 구분되지 않아 읽는 쪽을 헷갈리게 한다.
 */
function matchedFields(
  match: { heading: string | null; text: string; chunkHash?: string } | null
): { heading: string | null; matchedText?: string; chunkHash?: string } {
  if (match === null) return { heading: null };
  const text = match.text.trim().slice(0, MATCHED_TEXT_MAX_CHARS);
  return {
    heading: match.heading,
    ...(text === "" ? {} : { matchedText: text }),
    ...(match.chunkHash ? { chunkHash: match.chunkHash } : {}),
  };
}

/**
 * 발췌·앵커에 실을 청크를 고른다.
 *
 * 임베딩 청크가 질의어를 담고 있으면 그것을 쓴다(두 신호가 일치). 담고 있지 않고 어휘
 * 청크가 있으면 어휘 청크를 쓴다 — 정확 문자열은 확인 가능하고, 사용자가 근거를 눈으로
 * 확인할 수 있는 쪽이 낫다. 어휘 청크가 없으면(순수 의미 질의) 임베딩 청크를 쓴다.
 */
function pickMatchedChunk(
  dense: { heading: string | null; text: string; chunkHash?: string } | null,
  lexical: { heading: string | null; text: string; chunkHash?: string } | null,
  terms: readonly string[]
): { heading: string | null; text: string; chunkHash?: string } | null {
  if (dense === null) return lexical;
  if (lexical === null) return dense;

  const lower = dense.text.toLowerCase();
  const denseHasTerm = terms.some((term) => lower.includes(term));
  return denseHasTerm ? dense : lexical;
}

/**
 * 융합에 넣을 어휘 검색 후보의 **최소** 수. limit보다 넉넉히 뽑아야 융합에 쓸 재료가
 * 생긴다 — limit=5로 요청했을 때 어휘 후보도 5개만 뽑으면 정답이 어휘 6위인 경우를
 * 못 살린다. limit이 이 값보다 크면 limit을 쓴다(그러지 않으면 limit=100 요청에서
 * 31위 이후가 어휘 신호를 아예 받지 못한다).
 */
const LEXICAL_POOL_SIZE = 30;

/**
 * 어휘 목록에만 있는 후보에게 보장할 결과 자리 수.
 *
 * 2로 둔 이유: 정확 문자열 질의의 정답은 보통 한두 개다. 더 늘리면 어휘 상위권이 dense
 * 결과를 밀어내기 시작하고, dense가 이 플러그인의 주 신호다.
 */
const LEXICAL_RESERVED_SLOTS = 2;

/**
 * 융합에서 어휘 목록에 주는 가중치. dense가 이 플러그인의 주 신호이므로 보조로 둔다.
 *
 * 1.0으로 두면 어떤 단어를 여러 번 반복한 노트가 의미적으로 더 맞는 노트를 밀어낼 수
 * 있다. 0.5면 어휘 1위가 dense 4위권 정답을 상위로 끌어올리기에는 충분하면서
 * (0.5/61 + 1/64 > 1/61), dense 1위를 뒤집지는 못한다.
 */
const LEXICAL_FUSION_WEIGHT = 0.5;

/**
 * 벡터 검색 시 확보할 최소 시드 수.
 * limit이 이보다 작아도 그래프 순회의 출발점을 충분히 확보하기 위한 하한이다.
 */
const SEED_MIN_COUNT = 10;

/** 검색이 읽는 인덱서 상태. VaultIndexer.search 가 부를 때마다 만든다. */
export interface IndexSearchState {
  index: Map<string, VaultIndexEntry>;
  client: IAiClient;
  locale: Locale | undefined;
  useEmbeddings: boolean;
  staleIndex: boolean;
  /** 그래프 순회 깊이. 쿼리 임베딩을 받은 **뒤에** 읽으므로, 그 사이 바뀐 설정을 따른다. */
  traversalDepth: () => number;
}

/**
 * Graph_RAG_Search 파이프라인:
 * 1. 입력 검증 — limit이 1~100 밖이면 오류 (Req 6.7), 빈/공백 쿼리는 빈 결과+무효 표시 (Req 4.7)
 * 2. 임베딩 0개 인덱스 → 키워드 검색 폴백 + 폴백 표시 (Req 4.6)
 * 3. Vector_Search — 쿼리 임베딩으로 시드 상위 10개 확보 (Req 4.5)
 * 4. Graph_Traversal — depth>=1이면 BFS 이웃 확장, depth=0이면 생략(시드만, Req 5.2)
 * 5. ScoreCombiner — 통합 점수 산출 및 재정렬 (Req 6.1~6.4, 6.8)
 * 6. limit 적용 — 통합 점수 상위 limit개 반환 (Req 6.5, 6.6)
 */
export async function searchIndex(
  state: IndexSearchState,
  query: string,
  limit: number,
  filter: SearchFilter
): Promise<GraphRagResult> {
  // 1) limit 범위 검증 (Req 6.7) — 범위를 벗어나면 결과 없이 오류를 던진다
  if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
    throw new Error(toolI18n(state.locale).searchLimitRange(limit));
  }

  // 2) 빈/공백 쿼리 검증 (Req 4.7) — Vector_Search를 수행하지 않고 무효 표시와 함께 빈 결과 반환
  if (!query || query.trim() === "") {
    return { items: [], invalidQuery: true };
  }

  // 3) 인덱스가 비어 있으면 후보 0개 → 빈 결과 (Req 6.9)
  if (state.index.size === 0) {
    return { items: [] };
  }

  // 3-1) 필터 프리적용 — 시드·그래프 순회·키워드 폴백이 모두 같은 후보 집합을 쓴다.
  //      한 곳이라도 원본 인덱스를 보면 필터가 새어 조건 밖 노트가 이웃으로 들어온다.
  //      임베딩 비교 전에 줄이므로 결과 정확도와 속도를 함께 얻는다.
  const candidates = filterIndex(state.index, filter);
  const filteredOutCount = state.index.size - candidates.size;
  const filterInfo = isFilterEmpty(filter) ? {} : { filteredOutCount };

  if (candidates.size === 0) {
    return { items: [], ...filterInfo };
  }

  // 4) 임베딩이 인덱스에 하나도 없으면 키워드 검색으로 폴백 (Req 4.6)
  //    임베딩 구성 변경으로 벡터를 폐기한 경우도 이 경로를 타므로 stale 표시를 함께 전달한다.
  if (!state.useEmbeddings || !hasEmbeddings(candidates.values())) {
    const { items } = keywordSearch(query, limit, candidates);
    return {
      items,
      usedKeywordFallback: true,
      ...(state.staleIndex ? { staleEmbeddings: true } : {}),
      ...filterInfo,
    };
  }

  // 5) 쿼리 임베딩 생성 후 Vector_Search로 시드 확보 (Req 4.5)
  //    시드 수를 limit에 맞춰 확장한다. 과거에는 10으로 고정돼 limit 11~100이
  //    무의미했다(11위 이후는 그래프 이웃만 채울 수 있었다).
  const queryEmbedding = await state.client.getEmbedding(query);
  const entries = Array.from(candidates.values());
  const seedCount = Math.max(SEED_MIN_COUNT, Math.min(limit, entries.length));
  const diag = searchWithDiagnostics(queryEmbedding, entries, seedCount);
  const seeds: NoteVectorScore[] = diag.results;

  // 5-1) 임베딩 차원 불일치 감지 — 임베딩 모델이 바뀌면 기존 벡터는 비교 불가하다.
  //      비교 가능한 노트가 하나도 없으면 벡터 검색 결과가 무의미하므로 키워드 검색으로
  //      폴백하고, 사용자에게 재인덱싱이 필요함을 알린다.
  if (diag.comparableCount === 0 && diag.dimensionMismatchCount > 0) {
    const { items } = keywordSearch(query, limit, candidates);
    return { items, usedKeywordFallback: true, staleEmbeddings: true, ...filterInfo };
  }
  // 일부만 불일치하는 경우(재인덱싱 진행 중 등)는 비교 가능한 후보로 검색을 계속하되
  // 인덱스가 낡았음을 함께 보고한다.
  const staleEmbeddings = diag.dimensionMismatchCount > 0;

  // 시드가 없으면 후보 0개 → 빈 결과 (Req 6.9)
  if (seeds.length === 0) {
    return { items: [], ...(staleEmbeddings ? { staleEmbeddings } : {}), ...filterInfo };
  }

  // 6) Graph_Traversal — depth=0이면 순회를 생략하고 시드만 후보로 사용한다 (Req 5.1, 5.2)
  const neighbors =
    state.traversalDepth() >= 1
      ? traverseGraph(seeds, candidates, state.traversalDepth(), MAX_GRAPH_CANDIDATES)
      : [];

  // 6-1) 이웃 자신의 벡터 유사도를 계산해 결합 점수에 반영한다.
  //      이 값이 없으면 같은 시드에 연결된 무관한 이웃과 관련된 이웃이 동점이 된다.
  const neighborScores = new Map<string, number>();
  for (const neighbor of neighbors) {
    if (neighborScores.has(neighbor.path)) continue;
    const score = bestChunkSimilarity(state.index, queryEmbedding, neighbor.path);
    if (score !== null) neighborScores.set(neighbor.path, score);
  }

  // 7) ScoreCombiner — 통합 점수 산출 및 재정렬 (Req 6.1~6.4, 6.8)
  const combined = combineAndRank(seeds, neighbors, candidates, { neighborScores });

  // 7-1) 최소 관련성 임계값으로 후보가 전부 걸러진 경우 키워드 검색으로 폴백한다.
  //      인덱스는 정상인데 "검색 결과 없음"만 반환하면 사용자가 불필요한 재인덱싱을
  //      하게 되고, Second Brain 기능들(synthesize/reconcile/challenge/connect)이
  //      조용히 no-op이 된다. 임베딩 점수가 낮아도 키워드로는 찾을 수 있는 경우가 많다.
  if (combined.length === 0) {
    const { items } = keywordSearch(query, limit, candidates);
    return {
      items,
      usedKeywordFallback: true,
      ...(staleEmbeddings ? { staleEmbeddings } : {}),
      ...filterInfo,
    };
  }

  // 8) 어휘 검색과 순위 융합 (RRF).
  //
  //    dense 검색은 정확한 문자열에 약하다 — 에러 코드, 함수명, 버전 문자열, 사람
  //    이름처럼 "그 문자열이 그대로 들어 있는 노트 한 개"를 임베딩 유사도가 상위권
  //    밖으로 밀어내는 일이 흔하다. 어휘 검색은 그걸 정확히 잡는다.
  //
  //    과거에는 어휘 검색을 "임베딩이 아예 없을 때"의 폴백으로만 썼다. 즉 dense가
  //    아무것도 못 찾을 때만 쓰고, dense가 엉뚱한 것을 찾을 때는 쓰지 않았다.
  //    점수를 더하지 않고 순위만 섞는 이유는 rank-fusion.ts 주석에 있다.
  // 어휘로만 잡힌 결과의 적중 청크를 찾을 때 같은 질의어와 가중치를 쓴다.
  const {
    items: lexical,
    terms: lexicalTerms,
    weights: lexicalWeights,
  } = keywordSearch(query, Math.max(LEXICAL_POOL_SIZE, limit), candidates);
  const fused = fuseRanks([
    { name: "dense", paths: combined.map((r) => r.path) },
    { name: "lexical", paths: lexical.map((r) => r.path), weight: LEXICAL_FUSION_WEIGHT },
  ]);

  // 8-1) 어휘 전용 상위 후보의 자리를 보장한다.
  //
  //      가중치를 곱한 어휘 1위(0.5/61)는 dense 10위(1/70)보다도 낮다. 두 목록에 다
  //      있는 노트는 합산되어 올라가지만, 어휘에만 있는 노트는 limit으로 자를 때 항상
  //      사라진다 — 하이브리드를 넣은 이유가 바로 그 경우다(자세한 산수는 reserveSlots).
  const densePaths = new Set(combined.map((r) => r.path));
  // 예약은 limit - 1을 넘지 않는다. limit=1에서 하나를 예약하면 dense 1위가 밀려나고,
  // limit=2에서 둘을 예약하면 dense 결과가 전부 사라진다 — dense를 주 신호로 두는
  // 규약이 뒤집힌다.
  const reserveCount = Math.max(0, Math.min(LEXICAL_RESERVED_SLOTS, limit - 1));
  const lexicalOnly = lexical
    .filter((l) => !densePaths.has(l.path))
    .slice(0, reserveCount)
    .map((l) => l.path);

  // 융합 순위로 항목을 재구성한다. dense 쪽 메타데이터(hop/isSeed/시드 정보)는
  // 있으면 그대로 살리고, 어휘로만 잡힌 노트는 시드로 취급한다(그래프 경로가 없다).
  const denseByPath = new Map(combined.map((r) => [r.path, r]));
  const lexicalByPath = new Map(lexical.map((r) => [r.path, r]));

  // RRF 점수는 절대값에 의미가 없으므로 최고점을 1.0으로 상대 정규화한다.
  // combinedScore는 화면과 LLM에 백분율로 표시되는 값이어서 0.016 같은 원점수를
  // 그대로 실으면 "관련도 1.6%"로 오해를 만든다. 키워드 폴백 경로도 같은 규칙이다.
  const maxFused = fused.length > 0 ? fused[0].score : 0;

  const fusedByPath = new Map(fused.map((f) => [f.path, f]));
  const finalPaths = reserveSlots(fused.map((f) => f.path), lexicalOnly, limit);

  const items: GraphRagSearchItem[] = finalPaths.map((path) => {
    const f = fusedByPath.get(path);
    const d = denseByPath.get(path);
    const l = lexicalByPath.get(path);
    const base = d ?? l;
    const score = f?.score ?? 0;
    return {
      path,
      title: base?.title ?? path,
      excerpt: base?.excerpt ?? "",
      combinedScore: maxFused > 0 ? score / maxFused : 0,
      vectorScore: d?.vectorScore ?? 0,
      hop: d?.hop ?? 0,
      isSeed: d?.isSeed ?? true,
      seedPath: d?.seedPath ?? null,
      // 이웃 결과는 연결된 시드의 제목을 인덱스에서 조회해 채운다 (Req 7.4)
      seedTitle: d?.seedPath ? candidates.get(d.seedPath)?.title ?? null : null,
      // 적중 본문·헤딩의 출처를 고른다.
      //
      // 기본은 임베딩이 맞은 청크다. 다만 그 청크에 질의어가 **하나도 없고** 질의어가
      // 있는 청크가 따로 있으면 그쪽을 쓴다 — 에러 코드가 B절에 있는데 임베딩이 A절을
      // 골랐으면, 발췌에서 그 코드가 사라지고 인용 앵커도 A를 가리켜 하이브리드 검색의
      // 근거가 잘못 전달된다. 정확 문자열은 확인 가능한 신호이므로 그때는 그것을 따른다.
      ...matchedFields(
        pickMatchedChunk(
          d ? bestChunkMatch(state.index, queryEmbedding, path) : null,
          bestLexicalChunk(candidates.get(path), lexicalTerms, lexicalWeights),
          lexicalTerms
        )
      ),
    };
  });

  return {
    items,
    ...(staleEmbeddings ? { staleEmbeddings } : {}),
    ...filterInfo,
    ...(lexical.length > 0 ? { usedHybrid: true } : {}),
  };
}

/**
 * 한 노트의 청크 중 쿼리와 가장 유사한 값을 반환한다(비교 가능한 임베딩이 없으면 null).
 * 그래프 이웃의 관련성을 결합 점수에 반영하기 위해 사용한다.
 */
function bestChunkSimilarity(
  index: ReadonlyMap<string, VaultIndexEntry>,
  queryEmbedding: number[],
  path: string
): number | null {
  return bestChunkMatch(index, queryEmbedding, path)?.score ?? null;
}

/**
 * 질의와 가장 잘 맞는 청크의 유사도와 소속 헤딩을 함께 찾는다.
 *
 * 반환 대상은 limit개(최대 100)뿐이라 이 재계산은 인덱스 전체 스캔이 아니다 —
 * NoteVectorScore에 청크 인덱스를 추가해 검색 경로 전체를 바꾸는 것보다 좁은 변경이다.
 */
function bestChunkMatch(
  index: ReadonlyMap<string, VaultIndexEntry>,
  queryEmbedding: number[],
  path: string
): { score: number; heading: string | null; text: string; chunkHash?: string } | null {
  const entry = index.get(path);
  if (!entry) return null;

  let best: {
    score: number;
    heading: string | null;
    text: string;
    chunkHash?: string;
  } | null = null;
  for (const chunk of entry.chunks ?? []) {
    const sim = compareVectors(queryEmbedding, chunk.embedding);
    if (sim === null) continue;
    if (best === null || sim > best.score) {
      best = {
        score: sim,
        heading: chunk.heading ?? null,
        text: chunk.text,
        chunkHash: contentHash(chunk.text),
      };
    }
  }
  // 청크 임베딩이 없으면 레거시 노트 단위 임베딩으로 폴백한다(헤딩·본문 정보는 없다).
  if (best === null) {
    const legacy = compareVectors(queryEmbedding, entry.embedding);
    if (legacy !== null) best = { score: legacy, heading: null, text: "" };
  }
  return best;
}

// 키워드 검색 (임베딩이 0개일 때 폴백, Req 4.6, 하이브리드의 어휘 쪽)
// 결과는 GraphRagSearchItem 형태로 반환하며, 모든 항목을 시드(hop 0)로 표시한다.
// combinedScore는 최고 점수를 1.0으로 하는 상대 정규화 값으로 산출한다(0.0~1.0 보장, Req 7.2).
// 하이브리드 경로가 적중 청크를 찾을 때 쓸 질의어와 IDF 가중치도 함께 돌려준다.
function keywordSearch(
  query: string,
  limit: number,
  candidates: Map<string, VaultIndexEntry>
): { items: GraphRagSearchItem[]; terms: string[]; weights: Map<string, number> } {
  const terms = splitQueryTerms(query);
  const { weights, scored } = rankLexical(terms, candidates);

  // 0.0~1.0 정규화 기준값 (최고 점수)
  const maxScore = scored.length > 0 ? scored[0].score : 0;

  const items = scored.slice(0, limit).map(({ entry, score }) => {
    // 어휘가 맞힌 청크를 찾아 적중 본문·헤딩으로 싣는다. excerpt(앞 500자)만 주면
    // Second Brain 경로들이 정확 문자열을 못 보고 도입부로 답한다.
    const hit = bestLexicalChunk(entry, terms, weights);
    return {
      path: entry.path,
      title: entry.title,
      excerpt: entry.excerpt,
      combinedScore: maxScore > 0 ? score / maxScore : 0,
      vectorScore: 0,
      hop: 0,
      isSeed: true,
      seedPath: null,
      seedTitle: null,
      ...matchedFields(hit),
    };
  });
  return { items, terms, weights };
}

/**
 * 임베딩을 가진 엔트리가 하나라도 있는지.
 *
 * @param entries 검사 대상. 인덱스 전체를 보려면 `index.values()` 를 넘긴다. 검색 경로는 **필터를 통과한
 *   후보**를 넘겨야 한다 — 인덱스 전체를 보면 "필터 결과가 전부 미색인 노트"인 경우
 *   임베딩이 있다고 판정하고 벡터 검색으로 들어가서, 비교 가능한 노트가 없어 빈 결과가
 *   나온다. 그 상황에서 필요한 건 키워드 폴백이다.
 */
export function hasEmbeddings(entries: Iterable<VaultIndexEntry>): boolean {
  for (const entry of entries) {
    if (entry.embedding.length > 0) return true;
  }
  return false;
}
