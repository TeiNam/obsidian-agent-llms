import { describe, it, expect, vi } from "vitest";
import { pageRange, pageText, readPdfPages, type PdfDocument } from "./pdf-reader";

/** 쪽마다 글 한 덩이를 가진 가짜 PDF 문서 */
function fakeDocument(pages: readonly string[]): PdfDocument {
  return {
    numPages: pages.length,
    getPage: async (pageNumber: number) => ({
      getTextContent: async () => ({ items: [{ str: pages[pageNumber - 1], hasEOL: false }] }),
    }),
    destroy: vi.fn(async () => undefined),
  };
}

const cutNotice = (page: number, rest: string) => `[cut ${page} ${rest}]`;

describe("pageRange", () => {
  it("비면 전체, 한 쪽이나 범위는 그 쪽만, 끝이 넘치면 마지막 쪽까지다", () => {
    expect(pageRange(undefined, 12)).toEqual({ from: 1, to: 12 });
    expect(pageRange(" ", 12)).toEqual({ from: 1, to: 12 });
    expect(pageRange("5", 12)).toEqual({ from: 5, to: 5 });
    expect(pageRange("3 - 10", 12)).toEqual({ from: 3, to: 10 });
    expect(pageRange("3-200", 12)).toEqual({ from: 3, to: 12 });
  });

  it.each(["0", "13", "10-3", "셋째 쪽", "1,3"])("%s 는 받지 않는다", (raw) => {
    expect(pageRange(raw, 12)).toBeNull();
  });
});

describe("pageText", () => {
  it("글 조각을 잇고 줄 끝 표시는 줄바꿈으로 바꾼다", () => {
    const items = [{ str: "첫 줄", hasEOL: true }, { str: "둘째" }, { str: " 줄" }, { type: "beginMarkedContent" }];

    expect(pageText(items)).toBe("첫 줄\n둘째 줄");
  });
});

describe("readPdfPages", () => {
  it("고른 쪽의 글을 쪽 표시와 함께 모은다", async () => {
    const text = await readPdfPages(fakeDocument(["하나", "둘", "셋"]), { from: 2, to: 3 }, 1_000, cutNotice);

    expect(text).toBe("[p. 2]\n둘\n\n[p. 3]\n셋");
  });

  it("상한을 넘으면 그 쪽에서 자르고, 잘린 쪽부터 이어 읽을 범위를 붙인다", async () => {
    const pages = ["가".repeat(30), "나".repeat(30), "다".repeat(30)];

    const text = await readPdfPages(fakeDocument(pages), { from: 1, to: 3 }, 50, cutNotice);

    expect(text).toContain("[p. 1]");
    expect(text).not.toContain("다");
    expect(text?.endsWith("[cut 2 2-3]")).toBe(true);
  });

  it("글이 한 자도 없으면(스캔한 PDF) null", async () => {
    expect(await readPdfPages(fakeDocument(["", " "]), { from: 1, to: 2 }, 1_000, cutNotice)).toBeNull();
  });
});
