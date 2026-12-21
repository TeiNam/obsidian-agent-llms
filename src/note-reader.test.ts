import { describe, it, expect } from "vitest";
import { DEFAULT_READ_LIMITS, attachmentShownLengths, readLimitsFor } from "./note-reader";
import { CHARS_PER_TOKEN } from "./token-trimmer";

describe("readLimitsFor", () => {
  it("문맥 예산에 비례한다. 노트 하나는 예산의 1/4, read_notes 한 번은 1/2 이다", () => {
    // 1M 모델(최대 토큰 32,000)의 대화 예산
    const budget = 797_000;

    expect(readLimitsFor(budget)).toEqual({
      noteChars: Math.floor((budget * CHARS_PER_TOKEN) / 4),
      bundleChars: Math.floor((budget * CHARS_PER_TOKEN) / 2),
    });
  });

  it("작은 모델도 기본 한도는 보장한다", () => {
    expect(readLimitsFor(10_000)).toEqual(DEFAULT_READ_LIMITS);
  });

  it("예산을 셀 수 없으면 기본 한도다", () => {
    expect(readLimitsFor(Number.NaN)).toEqual(DEFAULT_READ_LIMITS);
  });
});

describe("attachmentShownLengths", () => {
  const limits = { noteChars: 100, bundleChars: 150 };

  it("파일마다 노트 한도까지, 모두 합쳐 묶음 한도까지 보낸다", () => {
    const shown = attachmentShownLengths(
      new Map([
        ["a.md", "x".repeat(120)],
        ["b.md", "x".repeat(80)],
        ["c.md", "x".repeat(10)],
      ]),
      limits
    );

    expect([...shown]).toEqual([
      ["a.md", 100],
      ["b.md", 50],
      ["c.md", 0],
    ]);
  });
});
