// 볼트의 PDF 를 글로 읽기 — Obsidian 에 든 PDF.js 로 쪽마다 글을 뽑아 [p. n] 표시와 함께 보낸다
//
// 스캔한 PDF 처럼 글 층이 없으면 읽을 글이 없다. 그때는 문제로 돌려준다(PDF 첨부를 읽는 모델이면 첨부로 읽힌다).

import { loadPdfJs, type TFile, type Vault } from "obsidian";
import { keptLength } from "./note-reader";
import { throwIfAborted } from "./abort-utils";

/** PDF.js 의 글 조각. 표시용 조각(marked content)에는 str 이 없다. */
interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfPage {
  getTextContent(): Promise<{ items: readonly PdfTextItem[] }>;
}

/** 여기서 쓰는 PDF.js 문서의 부분 */
export interface PdfDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPage>;
}

/** PDF.js 의 불러오기 작업. destroy 는 연 문서도 함께 닫는다(문서의 destroy 가 이것을 부른다). */
interface PdfLoadingTask {
  promise: Promise<PdfDocument>;
  destroy(): Promise<void>;
}

interface PdfJs {
  getDocument(source: { data: Uint8Array; cMapUrl: string; cMapPacked: boolean }): PdfLoadingTask;
}

/**
 * Obsidian 에 든 PDF.js CMap 폴더. Obsidian 의 PDF 보기도 같은 값을 쓴다(1.15 app.js 의 cMapUrl 로 확인).
 * 없으면 미리 정한 CMap 을 쓰는 한글·한자·가나 글꼴의 글을 뽑지 못하거나 깨진다.
 */
const OBSIDIAN_CMAP_URL = "/lib/pdfjs/cmaps/";

/** 읽을 쪽 범위(1부터, 양끝 포함) */
export interface PageRange {
  from: number;
  to: number;
}

/** PDF 를 읽을 때 쓰는 도구 결과 문구(ToolLabels 의 일부) */
export interface PdfReadLabels {
  pdfCut: (page: number, rest: string, offset: number) => string;
  pdfPages: (raw: string, pageCount: number) => string;
  pdfNoText: (path: string) => string;
  offsetPastEnd: (offset: number) => string;
}

/** pages 인자("5", "3-10"). 비면 전체, 끝이 넘치면 마지막 쪽까지. 형식이 틀리거나 시작 쪽이 없으면 null. */
export function pageRange(raw: string | undefined, pageCount: number): PageRange | null {
  if (raw === undefined || raw.trim() === "") return { from: 1, to: pageCount };
  const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(raw);
  if (!match) return null;
  const from = Number(match[1]);
  const to = Math.min(match[2] === undefined ? from : Number(match[2]), pageCount);
  return from >= 1 && from <= to ? { from, to } : null;
}

/** 한 쪽의 글 조각을 잇는다. 줄 끝 표시는 줄바꿈으로 바꾼다. */
export function pageText(items: readonly PdfTextItem[]): string {
  return items
    .map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : ""))
    .join("")
    .trim();
}

/**
 * range 쪽의 글을 쪽 표시와 함께 maxChars 까지 모은다. 넘치면 그 쪽에서 자르고 이어 읽을 범위와 offset 을 붙인다.
 * offset 은 첫 쪽에서 건너뛸 글자 수다(잘린 쪽을 이어 읽을 때). 글이 한 자도 없으면(스캔한 PDF) null,
 * 글은 있는데 offset 뒤에 남은 글이 없으면 빈 문자열이다.
 *
 * 글 없는 쪽(스캔한 쪽)에는 쪽 표시도 붙이지 않는다. 예전에는 빈 쪽의 표시가 한도를 채워,
 * 앞쪽이 스캔본인 PDF 를 글이 있는 쪽에 닿기 전에 "글이 없다"고 했다.
 */
export async function readPdfPages(
  doc: PdfDocument,
  range: PageRange,
  maxChars: number,
  cutNotice: (page: number, rest: string, offset: number) => string,
  offset = 0,
  signal?: AbortSignal
): Promise<string | null> {
  const blocks: string[] = [];
  let used = 0;
  let hasText = false;
  for (let page = range.from; page <= range.to; page++) {
    // 쪽이 수천 개인 PDF 도 Stop 을 누르면 다음 쪽부터 읽지 않는다.
    throwIfAborted(signal);
    const full = pageText((await (await doc.getPage(page)).getTextContent()).items);
    hasText = hasText || full !== "";
    const skipped = page === range.from ? offset : 0;
    const text = full.slice(skipped);
    if (text === "") continue;
    const mark = `[p. ${page}]\n`;
    const block = mark + text;
    const room = maxChars - used;
    if (block.length > room) {
      const keptChars = keptLength(block, Math.max(0, room));
      // 쪽 표시 뒤 글이 한 자도 못 들어갔으면 그 쪽은 시작하지 않은 것이다.
      const sent = Math.max(0, keptChars - mark.length);
      blocks.push(...(sent > 0 ? [block.slice(0, keptChars)] : []), cutNotice(page, `${page}-${range.to}`, skipped + sent));
      break;
    }
    blocks.push(block);
    used += block.length + 2;
  }
  return hasText ? blocks.join("\n\n") : null;
}

/** 볼트의 PDF 를 열어 pages 쪽을 maxChars 까지 읽는다(offset 은 첫 쪽에서 건너뛸 글자 수). 열다 실패해도 읽은 뒤에도 늘 닫는다. */
export async function readPdfFile(
  vault: Pick<Vault, "readBinary">,
  file: TFile,
  pages: string | undefined,
  maxChars: number,
  labels: PdfReadLabels,
  offset = 0,
  signal?: AbortSignal
): Promise<{ text: string } | { problem: string }> {
  const pdfjs = (await loadPdfJs()) as PdfJs;
  const data = new Uint8Array(await vault.readBinary(file));
  const task = pdfjs.getDocument({ data, cMapUrl: OBSIDIAN_CMAP_URL, cMapPacked: true });
  try {
    const doc = await task.promise;
    const range = pageRange(pages, doc.numPages);
    if (range === null) return { problem: labels.pdfPages(pages ?? "", doc.numPages) };
    const text = await readPdfPages(doc, range, maxChars, labels.pdfCut, offset, signal);
    if (text === null) return { problem: labels.pdfNoText(file.path) };
    return text === "" ? { problem: labels.offsetPastEnd(offset) } : { text };
  } finally {
    // 예전에는 연 문서만 닫아, 열다 실패한 PDF(깨진 파일·암호)는 PDF.js 워커가 붙잡고 있었다.
    try {
      await task.destroy();
    } catch (error) {
      // 닫다 실패해도 읽은 글은 돌려준다. PDF.js 워커가 문서를 붙잡고 있을 수 있어 남긴다.
      console.error("[pdf-reader] PDF 닫기 실패:", file.path, error);
    }
  }
}
