// 색인 파일의 벡터 저장 형식 — 소수 텍스트 대신 Float32 바이트의 base64 문자열로 적는다.
//
// 소수 텍스트는 값 하나에 13~20자라, 1만 노트·수만 청크에서 JSON 문자열이 V8 한도(약 512MB)를 넘어
// 저장이 실패한다. base64 는 값 하나에 약 5.3자다. 임베딩 API 가 돌려주는 값은 원래 float32
// 정밀도라 잃는 정보가 사실상 없다.
//
// shortcut: 색인 전체를 여전히 문자열 하나로 저장한다. 3072차원이면 청크 약 3만 개에서 다시 한도에
// 닿으므로, 그보다 큰 볼트를 지원해야 하면 벡터를 바이너리 파일(adapter.writeBinary)로 나눈다.

import { arrayBufferToBase64, base64ToArrayBuffer } from "obsidian";
import type { IndexChunk, StoredEntry, StoredVector, VaultIndexEntry } from "./types";

// 바이트 순서는 기기 순서를 따른다. Obsidian 이 도는 기기(x86·ARM)는 모두 리틀 엔디언이다.
export function encodeVector(vector: readonly number[]): string {
  return arrayBufferToBase64(Float32Array.from(vector).buffer);
}

/** 저장된 벡터를 숫자 배열로 되돌린다. 풀 수 없는 값이면 예외를 던진다(파일 손상). */
export function decodeVector(stored: StoredVector | undefined): number[] {
  if (stored === undefined) return [];
  if (Array.isArray(stored)) return stored;
  if (typeof stored !== "string") throw new Error(`벡터 형식이 아닙니다: ${typeof stored}`);
  // 길이가 4바이트 배수가 아니면 Float32Array 가 RangeError 를 던진다.
  return Array.from(new Float32Array(base64ToArrayBuffer(stored)));
}

/** 노트 단위 벡터. 첫 유효 청크 벡터를 쓴다(청크가 없던 예전 색인과 폴백 검색용). */
export function firstChunkVector(chunks: readonly IndexChunk[] | undefined): number[] {
  return chunks?.find((chunk) => chunk.embedding.length > 0)?.embedding ?? [];
}

export function toStoredEntry(entry: VaultIndexEntry): StoredEntry {
  const hasChunkVector = firstChunkVector(entry.chunks).length > 0;
  return {
    ...entry,
    // 노트 벡터는 첫 청크 벡터의 사본이라, 청크 벡터가 있으면 적지 않고 읽을 때 다시 채운다.
    embedding: hasChunkVector ? undefined : encodeVector(entry.embedding),
    chunks: entry.chunks?.map((chunk) => ({ ...chunk, embedding: encodeVector(chunk.embedding) })),
  };
}

export function fromStoredEntry(stored: StoredEntry): VaultIndexEntry {
  const chunks = stored.chunks?.map((chunk) => ({ ...chunk, embedding: decodeVector(chunk.embedding) }));
  const fromChunks = firstChunkVector(chunks);
  return { ...stored, chunks, embedding: fromChunks.length > 0 ? fromChunks : decodeVector(stored.embedding) };
}
