// 볼트 파일 한 개를 색인 항목(VaultIndexEntry)으로 만든다
//
// 본문 정규화(HTML 태그·프론트매터 제거), 제목·발췌, 청크 분할과 청크별 임베딩(같은 텍스트의
// 조각은 예전 벡터를 다시 쓴다), 키워드 검색용 텍스트를 맡는다. 만든 항목을 색인에 기록하는
// 일(삭제 세대 확인 등)은 VaultIndexer 가 한다.

import type { TFile } from "obsidian";
import type { IndexChunk, VaultIndexEntry } from "./types";
import { firstChunkVector } from "./index-vector-codec";
import { splitIntoChunkSlices, type ChunkConfig } from "./graph-rag/chunker";
import {
  extractMetadata,
  stripFrontmatter,
  type MetadataSource,
  type ExtractedMetadata,
} from "./graph-rag/graph-extractor";

/** 발췌(excerpt) 최대 길이. 검색 결과 미리보기와 LLM 컨텍스트에 사용된다. */
const EXCERPT_MAX_CHARS = 500;

/** TFile 테스트 더블처럼 extension이 비어 있어도 경로에서 확장자를 복원한다. */
export function fileExtension(file: TFile): string {
  const explicit = typeof file.extension === "string" ? file.extension : "";
  if (explicit !== "") return explicit.toLowerCase();
  const dot = file.path.lastIndexOf(".");
  return dot < 0 ? "" : file.path.slice(dot + 1).toLowerCase();
}

/** HTML 첨부파일에서 검색에 필요 없는 태그·스크립트를 제거한다. */
export function htmlToText(content: string): string {
  if (typeof DOMParser !== "undefined") {
    const document = new DOMParser().parseFromString(content, "text/html");
    document.querySelectorAll("script, style, noscript").forEach((node) => node.remove());
    return document.body.textContent ?? "";
  }

  // 테스트·비브라우저 환경 폴백. 실제 Obsidian 런타임은 DOMParser 경로를 사용한다.
  return content
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** buildEntry 가 읽는 인덱서 상태. */
export interface EntryBuildContext {
  /** 옵시디언 metadataCache 어댑터. 없으면 메타데이터 없이(빈 값) 본문 전체를 청킹한다. */
  metadataSource: MetadataSource | null;
  chunkConfig: ChunkConfig;
  /** 같은 경로의 기존 항목. 텍스트가 같은 조각은 그 벡터를 다시 쓴다. */
  previous: VaultIndexEntry | undefined;
  /**
   * 임베딩 사용 여부와 임베딩 호출. 값이 아닌 함수로 받아 조각마다 다시 읽는다 — 색인 도중
   * 임베딩이 꺼지거나(구성 변경) 클라이언트가 바뀌면 남은 조각부터 따른다.
   */
  shouldEmbed: () => boolean;
  getEmbedding: (text: string) => Promise<number[]>;
}

/** 색인할 본문. 마크다운이면 프론트매터를 뺀다(메타데이터 어댑터가 없으면 원문 전체). */
export function indexBody(file: TFile, content: string, metadataSource: MetadataSource | null): string {
  return fileExtension(file) === "md" && metadataSource
    ? stripFrontmatter(content, metadataSource, file.path)
    : content;
}

/**
 * 단일 노트의 Index_Entry를 생성한다(청크 + 링크/태그/프론트매터 메타데이터).
 *
 * 처리 흐름:
 * 1. 제목/발췌 추출 (기존 정책 유지)
 * 2. metadataSource가 있으면 extractMetadata로 outlinks/backlinks/tags/frontmatter 추출,
 *    없으면 빈 값으로 우아하게 저하 (Req 1.x, 2.x)
 * 3. stripFrontmatter로 프론트매터 제외 본문을 만든 뒤 splitIntoChunks로 분할 (Req 3.1, 3.3, 3.7)
 * 4. 각 청크에 대해 getEmbedding 호출. 단일 청크 실패는 격리하여 embedding=[],
 *    embedFailed=true로 기록하고 텍스트는 보존한다 (Req 3.6)
 * 5. searchText는 제목 + 본문 + 태그(단일 공백 구분)를 소문자로 결합 (Req 2.3)
 *
 * 빈/공백 본문은 호출자(indexVault/indexFile/forceIndexFile)에서 이미 스킵하므로
 * 여기서는 본문이 비어 있지 않다고 가정한다(빈 본문 청킹 계약은 Chunker 순수 함수에서 보장).
 *
 * 재인덱싱 시 호출자가 결과 Entry로 기존 Entry를 통째로 교체하므로,
 * 링크/태그/청크 목록은 항상 갱신 시점 상태와 일치하며 잔존 항목이 없다 (Req 1.4).
 */
export async function buildEntry(
  context: EntryBuildContext,
  file: TFile,
  content: string,
  readMtime?: number
): Promise<VaultIndexEntry> {
  const isMarkdown = fileExtension(file) === "md";
  // 1) 제목: 본문 첫 H1 헤딩, 없으면 파일명
  const titleMatch = isMarkdown ? content.match(/^#\s+(.+)$/m) : null;
  const title = titleMatch ? titleMatch[1] : file.basename;

  // 2) 메타데이터 추출 (어댑터 미주입 시 빈 값으로 저하)
  const metadata: ExtractedMetadata = isMarkdown && context.metadataSource
    ? extractMetadata(file.path, context.metadataSource)
    : { outlinks: [], backlinks: [], tags: [], frontmatter: {} };

  // 3) 프론트매터 제외 본문 추출 (어댑터 없으면 원문 전체를 본문으로 간주)
  const body = indexBody(file, content, context.metadataSource);

  // 발췌: 프론트매터를 제외한 본문 앞 500자.
  // 원문에서 자르면 YAML 블록이 발췌를 채워 LLM이 본문 내용을 보지 못한다.
  const excerpt = body.slice(0, EXCERPT_MAX_CHARS).trim();

  // 본문을 청크로 분할 (무손실 커버리지 보장, Req 3.7)
  const slices = splitIntoChunkSlices(body, context.chunkConfig);

  // 4) 청크별 임베딩 생성. 단일 청크 임베딩 실패는 격리한다 (Req 3.6)
  // 텍스트가 같은 조각은 예전 벡터를 다시 쓴다. 이름 변경·이동(moveEntry)과 일부만 고친
  // 편집에서 내용이 같은 조각까지 다시 돈을 내고 임베딩하지 않는다.
  const previousVectors = chunkVectors(context.previous);
  const chunks: IndexChunk[] = [];
  for (let i = 0; i < slices.length; i++) {
    const { text, charStart, heading } = slices[i];
    let embedding: number[] = previousVectors.get(text) ?? [];
    let embedFailed = false;
    if (embedding.length === 0 && context.shouldEmbed()) {
      try {
        embedding = await context.getEmbedding(text);
      } catch (error) {
        // 청크 임베딩 실패: 텍스트는 보존하고 실패 상태로 기록 후 계속 진행 (Req 3.6)
        embedding = [];
        embedFailed = true;
        console.error(
          `[VaultIndexer] 청크 임베딩 실패 (path=${file.path}, chunk=${i}):`,
          error
        );
      }
    }
    const chunk: IndexChunk = { index: i, text, embedding, charStart };
    // 헤딩이 없는 청크(문서 도입부)는 필드를 생략해 직렬화 크기를 늘리지 않는다.
    if (isMarkdown && heading !== null) chunk.heading = heading;
    if (embedFailed) chunk.embedFailed = true;
    chunks.push(chunk);
  }

  // 레거시 노트 단위 임베딩: 첫 유효 청크 임베딩을 폴백용으로 보존 (하위 호환)
  const legacyEmbedding = firstChunkVector(chunks);

  // 5) 키워드 검색용 텍스트: 제목 + 본문 + 태그(단일 공백 구분) (Req 2.3)
  const tagText = metadata.tags.join(" ");
  const searchText = `${title}\n${content}${tagText ? `\n${tagText}` : ""}`.toLowerCase();

  // 벡터가 없는 조각이 하나라도 있으면 불완전하다. 그냥 두면 mtime 기반 스킵 때문에
  // 그 조각은 영구히 재시도되지 않고 검색에서 빠지므로 needsReindex를 세워 다음
  // 인덱싱에서 반드시 재대상이 되게 한다(다시 색인할 때 성공한 조각은 다시 쓴다).
  //
  // 임베딩 호출을 아예 하지 않은 경우(useEmbeddings=false)도 포함해야 한다.
  // 임베딩 모델 접근 불가·모델 변경 직후 편집된 노트가 "벡터 없음 + 최신 mtime"으로
  // 굳으면, 접근이 복구되거나 재인덱싱을 해도 이 노트만 영구히 벡터를 못 갖는다.
  const incomplete = chunks.some((c) => c.embedding.length === 0);

  // lastModified는 "본문을 읽은 시점"의 mtime을 사용한다. 임베딩 호출이 끝난 뒤
  // file.stat.mtime을 읽으면, 그 사이 사용자가 편집한 내용에 최신 도장을 찍어
  // 다음 편집까지 낡은 본문이 인덱스에 남는다(TOCTOU).
  const stamp = readMtime ?? file.stat.mtime;

  return {
    path: file.path,
    embedding: legacyEmbedding,
    lastModified: stamp,
    // 임베딩을 확보하지 못했으면 재인덱싱 대상으로 표시한다. lastModified는 실제
    // 수정 시각을 유지해야 하므로(최근 노트 선별 등이 이 값을 읽는다) 별도 플래그를 쓴다.
    ...(incomplete ? { needsReindex: true } : {}),
    title,
    excerpt,
    searchText,
    chunks,
    outlinks: metadata.outlinks,
    backlinks: metadata.backlinks,
    tags: metadata.tags,
    frontmatter: metadata.frontmatter,
  };
}

/** 항목의 조각 텍스트 → 벡터. 벡터가 없는(실패·폐기된) 조각은 넣지 않는다. */
function chunkVectors(entry: VaultIndexEntry | undefined): Map<string, number[]> {
  const vectors = new Map<string, number[]>();
  for (const chunk of entry?.chunks ?? []) {
    if (chunk.embedding.length > 0) vectors.set(chunk.text, chunk.embedding);
  }
  return vectors;
}
