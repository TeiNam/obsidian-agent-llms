// 볼트의 PDF 를 글로 읽기 — Obsidian 에 든 PDF.js 로 쪽마다 글을 뽑아 [p. n] 표시와 함께 보낸다
//
// 스캔한 PDF 처럼 글 층이 없으면 읽을 글이 없다. 그때는 문제로 돌려준다(PDF 첨부를 읽는 모델이면 첨부로 읽힌다).

import { loadPdfJs, type TFile, type Vault } from "obsidian";
import { keptLength } from "./note-reader";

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
  getDocument(source: { data: Uint8Array }): PdfLoadingTask;
}

/** 읽을 쪽 범위(1부터, 양끝 포함) */
export interface PageRange {
  from: number;
  to: number;
}

/** PDF 를 읽을 때 쓰는 도구 결과 문구(ToolLabels 의 일부) */
export interface PdfReadLabels {
  pdfCut: (page: number, rest: string) => string;
  pdfPages: (raw: string, pageCount: number) => string;
  pdfNoText: (path: string) => string;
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
 * range 쪽의 글을 쪽 표시와 함께 maxChars 까지 모은다. 넘치면 그 쪽에서 자르고 이어 읽을 범위를 붙인다.
 * 글이 한 자도 없으면(스캔한 PDF) null.
 */
export async function readPdfPages(
  doc: PdfDocument,
  range: PageRange,
  maxChars: number,
  cutNotice: (page: number, rest: string) => string
): Promise<string | null> {
  const blocks: string[] = [];
  let used = 0;
  let hasText = false;
  for (let page = range.from; page <= range.to; page++) {
    const text = pageText((await (await doc.getPage(page)).getTextContent()).items);
    hasText = hasText || text !== "";
    const block = `[p. ${page}]\n${text}`;
    const room = maxChars - used;
    if (block.length > room) {
      const kept = block.slice(0, keptLength(block, Math.max(0, room)));
      blocks.push(...(kept === "" ? [] : [kept]), cutNotice(page, `${page}-${range.to}`));
      break;
    }
    blocks.push(block);
    used += block.length + 2;
  }
  return hasText ? blocks.join("\n\n") : null;
}

/** 볼트의 PDF 를 열어 pages 쪽을 maxChars 까지 읽는다. 열다 실패해도 읽은 뒤에도 늘 닫는다. */
export async function readPdfFile(
  vault: Pick<Vault, "readBinary">,
  file: TFile,
  pages: string | undefined,
  maxChars: number,
  labels: PdfReadLabels
): Promise<{ text: string } | { problem: string }> {
  const pdfjs = (await loadPdfJs()) as PdfJs;
  const task = pdfjs.getDocument({ data: new Uint8Array(await vault.readBinary(file)) });
  try {
    const doc = await task.promise;
    const range = pageRange(pages, doc.numPages);
    if (range === null) return { problem: labels.pdfPages(pages ?? "", doc.numPages) };
    const text = await readPdfPages(doc, range, maxChars, labels.pdfCut);
    return text === null ? { problem: labels.pdfNoText(file.path) } : { text };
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
