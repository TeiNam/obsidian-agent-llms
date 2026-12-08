// 검색 결과 어댑터 + 공유 LLM 규약 (Search Adapter & Shared LLM Conventions)
// ====================================================================
// VaultIndexer.search가 반환하는 GraphRagResult를 second-brain 능동 기능
// (synthesize/reconcile/thinking-tools)이 공통으로 쓰는 가벼운 SearchHit로
// 변환하는 순수 어댑터와, 모든 run* 래퍼가 공유하는 고정 시스템 프롬프트를
// 단일 출처로 제공한다.
//
// 설계 원칙:
// - 순수 함수: toSearchHits/hasNoHits는 부수효과가 없어 단위/속성 테스트가 쉽다.
// - 백엔드 무관: SECOND_BRAIN_SYSTEM_PROMPT는 백엔드별 표시 이름을 보간하지
//   않는다(스킬 본문과 동일한 브랜딩 무관 제약, Req 5.4).

import type { GraphRagResult } from "../vault-indexer";
import type { Locale } from "../types";

/** 검색 어댑터가 사용자에게 보이는 문구. */
export const SEARCH_ADAPTER_I18N = {
  en: {
    staleIndex:
      "\n\n⚠️ The embedding model changed, so the search index is outdated. Re-index the vault and run again for more accurate results.",
  },
  ko: {
    staleIndex:
      "\n\n⚠️ 임베딩 모델이 변경되어 검색 인덱스가 낡았습니다. 볼트를 다시 인덱싱한 뒤 재실행하면 더 정확한 결과를 얻을 수 있습니다.",
  },
  ja: {
    staleIndex:
      "\n\n⚠️ 埋め込みモデルが変更されたため、検索インデックスが古くなっています。ボールトを再インデックスしてから再実行すると、より正確な結果が得られます。",
  },
} as const;

/** synthesize/reconcile/thinking이 공유하는 가벼운 검색 히트 (점수·hop 등은 제외). */
export interface SearchHit {
  /** 노트의 볼트 루트 기준 경로 */
  path: string;
  /** 노트 제목 */
  title: string;
  /** 발췌(excerpt) */
  excerpt: string;
  /** 적중 절 제목. 없으면 노트 단위 출처다. */
  heading?: string | null;
  /** 실제 적중 청크의 콘텐츠 해시. */
  chunkHash?: string;
}

/**
 * GraphRagResult → SearchHit[] 변환 (순수 함수, Req 7.5 공유 토대).
 * items의 path/title과 LLM에 줄 본문만 추출한다(점수·hop은 종합/사고에 불필요).
 *
 * 본문은 **적중 청크를 우선**한다. `excerpt`는 노트 맨 앞 500자로 고정된 값이어서,
 * 검색이 뒤쪽 청크로 노트를 찾아낸 경우 정작 맞은 내용이 LLM에 전달되지 않는다 —
 * 종합·모순 점검·사고 도구가 모두 "검색은 찾았는데 근거는 못 본" 상태로 답한다.
 */
export function toSearchHits(result: GraphRagResult): SearchHit[] {
  // items가 없을 수도 있는 방어적 처리 — 빈 배열로 안전하게 수렴
  const items = result?.items ?? [];
  return items.map((item) => ({
    path: item.path,
    title: item.title,
    excerpt: item.matchedText || item.excerpt,
    ...(item.heading !== undefined ? { heading: item.heading } : {}),
    ...(item.chunkHash !== undefined ? { chunkHash: item.chunkHash } : {}),
  }));
}

/**
 * "관련 노트 없음" 판정 (순수 함수, Req 7.6 공유 토대).
 * - invalidQuery: 빈/공백 쿼리로 검색이 수행되지 않은 경우
 * - items.length === 0: 검색은 수행되었으나 진짜 0건인 경우
 * 두 경우를 모두 "결과 없음"으로 본다. 종합/사고 래퍼의 0건 분기가 공유한다.
 */
export function hasNoHits(result: GraphRagResult): boolean {
  if (!result) return true;
  if (result.invalidQuery) return true;
  return (result.items?.length ?? 0) === 0;
}

/**
 * 인덱스가 낡아(임베딩 모델 변경) 검색 근거를 신뢰할 수 없을 때 붙이는 경고 문구.
 *
 * Second Brain 기능은 검색 결과를 근거로 노트를 생성·수정하므로, 인덱스가 무효인
 * 상태를 사용자에게 알리지 않으면 낡은 근거로 만든 결과가 볼트에 기록된다.
 * 결과가 없으면 빈 문자열을 반환해 호출부가 무조건 이어붙일 수 있게 한다.
 */
export function staleIndexWarning(result: GraphRagResult, locale?: Locale): string {
  return result?.staleEmbeddings ? SEARCH_ADAPTER_I18N[locale ?? "en"].staleIndex : "";
}

/**
 * 모든 run* 래퍼가 converseLight의 systemPrompt 인자로 공유하는 고정 지침.
 * 백엔드 무관: 특정 백엔드 표시 이름을 하드코딩/보간하지 않는다(Req 5.4 제약 동일).
 */
export const SECOND_BRAIN_SYSTEM_PROMPT = [
  "You are an assistant for the user's personal knowledge base (Second Brain).",
  "Reason only from the note excerpts provided, and do not assert anything they do not support.",
  "When you refer to a note, use the wikilink format ([[Note title]]).",
  "Write clear, concise Markdown and state uncertainty honestly.",
  "Do not suggest overwriting notes without the user's explicit approval.",
].join("\n");
