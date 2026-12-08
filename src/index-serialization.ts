// 색인 직렬화 — 인메모리 항목과 저장 문자열(`{ schemaVersion, entries }` JSON) 사이를 옮긴다
//
// 순수 함수만 둔다. 파일 읽기·쓰기는 index-persistence.ts, 벡터 인코딩은 index-vector-codec.ts,
// 임베딩 구성 비교와 인메모리 색인 교체는 VaultIndexer 가 맡는다.

import type { SerializedIndex, StoredEntry, VaultIndexEntry } from "./types";
import { CURRENT_INDEX_SCHEMA_VERSION } from "./types";
import { fromStoredEntry, toStoredEntry } from "./index-vector-codec";

/**
 * 인덱스를 직렬화한다 (Req 8.1).
 *
 * `{ schemaVersion, entries }` 형태로 출력하며, entries의 각 항목은
 * buildEntry가 생성한 chunks/outlinks/backlinks/tags/frontmatter를 이미 포함한다.
 */
export function serializeIndex(
  index: ReadonlyMap<string, VaultIndexEntry>,
  embeddingSignature: string | null
): string {
  const payload: SerializedIndex = {
    schemaVersion: CURRENT_INDEX_SCHEMA_VERSION,
    entries: Array.from(index.values(), toStoredEntry),
  };
  // 임베딩 구성 시그니처와 차원을 함께 저장한다. 로드 시 현재 설정과 비교해
  // 임베딩 모델 변경(벡터 공간 변경)을 감지하기 위한 정보다.
  if (embeddingSignature !== null) {
    payload.embeddingSignature = embeddingSignature;
  }
  const dimension = detectIndexDimension(index.values());
  if (dimension !== null) {
    payload.embeddingDimension = dimension;
  }
  return JSON.stringify(payload);
}

/** 인덱스에서 관측되는 임베딩 차원(첫 유효 벡터 기준). 벡터가 없으면 null. */
function detectIndexDimension(entries: Iterable<VaultIndexEntry>): number | null {
  for (const entry of entries) {
    for (const chunk of entry.chunks ?? []) {
      if (chunk.embedding && chunk.embedding.length > 0) return chunk.embedding.length;
    }
    if (entry.embedding && entry.embedding.length > 0) return entry.embedding.length;
  }
  return null;
}

/**
 * 직렬화된 인덱스 문자열을 풀어 항목 배열로 돌려준다. 인메모리 인덱스는 건드리지 않는다.
 *
 * 처리 규칙:
 * - 최상위가 배열(버전 없음)이면 레거시로 판단하여 마이그레이션한다.
 *   기존 필드 값은 보존하고, 누락된 chunks/outlinks/backlinks/tags는 빈 배열,
 *   frontmatter는 빈 객체로 초기화한다 (Req 8.2, 8.3, 8.4).
 * - `{ schemaVersion, entries }` 형태이면 그대로 로드하되, 누락된 optional 필드는
 *   방어적으로 빈 값으로 보정한다.
 * - JSON 파싱에 실패하면 오류를 로그에 기록만 하고 null 을 돌려준다. 호출자는 기존 인메모리
 *   인덱스를 변경하거나 삭제하지 않는다(비파괴 보존, Req 8.5, 8.6).
 *
 * @returns 풀지 못했으면 null. `loaded` 는 버전 포함 객체 형태일 때만 있다(레거시 배열에는 없다).
 */
export function parseSerializedIndex(
  data: string
): { entries: VaultIndexEntry[]; loaded?: SerializedIndex } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (error) {
    // 파싱 실패: 오류 로그만 남기고 기존 인덱스를 그대로 보존한다 (Req 8.5, 8.6)
    console.error("인덱스 로드 실패: JSON 파싱 오류", error);
    return null;
  }

  let stored: StoredEntry[];
  if (Array.isArray(parsed)) {
    // 레거시(버전 없는 배열) 데이터 → 마이그레이션 (Req 8.2~8.4)
    stored = parsed as StoredEntry[];
  } else if (parsed && typeof parsed === "object" && Array.isArray((parsed as SerializedIndex).entries)) {
    // 버전 포함 객체 형태 → 그대로 로드 (누락 optional 필드는 방어적으로 보정)
    stored = (parsed as SerializedIndex).entries;
  } else {
    // 예기치 못한 형태: 비파괴 보존 (Req 8.6)
    console.error("인덱스 로드 실패: 알 수 없는 직렬화 형식");
    return null;
  }
  let entries: VaultIndexEntry[];
  try {
    entries = stored.map((entry) => normalizeEntry(fromStoredEntry(entry)));
  } catch (error) {
    // 벡터를 풀 수 없으면 파일이 손상된 것이다. 적용하지 않아야 호출자가 백업을 읽고 덮어쓰지 않는다.
    console.error("인덱스 로드 실패: 벡터를 읽을 수 없음", error);
    return null;
  }
  return Array.isArray(parsed) ? { entries } : { entries, loaded: parsed as SerializedIndex };
}

/**
 * Index_Entry의 누락된 optional 필드를 빈 값으로 보정한다.
 * 레거시 마이그레이션과 버전 포함 데이터 로드에서 공통으로 사용한다.
 */
function normalizeEntry(entry: VaultIndexEntry): VaultIndexEntry {
  return {
    ...entry,
    chunks: entry.chunks ?? [],
    outlinks: entry.outlinks ?? [],
    backlinks: entry.backlinks ?? [],
    tags: entry.tags ?? [],
    frontmatter: entry.frontmatter ?? {},
  };
}
