import { describe, it, expect } from "vitest";
import { DEFAULT_READ_LIMITS, attachmentShownLengths, readLimitsFor } from "./note-reader";

describe("readLimitsFor", () => {
  it("문맥 예산에 비례한다. 한글은 글자마다 한 토큰이라 노트 하나는 예산의 1/4, read_notes 한 번은 1/2 글자다", () => {
    expect(readLimitsFor(800_000)).toEqual({ noteChars: 200_000, bundleChars: 400_000 });
    // 128K 모델(출력 32K)의 대화 예산. 예전 하한 4만·10만 자는 한글이면 이 모델의 예산을 넘었다.
    expect(readLimitsFor(93_000)).toEqual({ noteChars: 23_250, bundleChars: 46_500 });
  });

  it("예산이 0 이하이면 한도도 0 이다. 음수 길이로 자르면 끝에서부터 잘린다", () => {
    expect(readLimitsFor(-5_000)).toEqual({ noteChars: 0, bundleChars: 0 });
  });

  it("예산을 셀 수 없으면 기본 한도다", () => {
    expect(readLimitsFor(Number.NaN)).toEqual(DEFAULT_READ_LIMITS);
  });
});

describe("attachmentShownLengths", () => {
  const limits = { noteChars: 100, bundleChars: 150 };

  it("이모지(서로게이트 쌍)를 반으로 쪼개지 않는다", () => {
    const shown = attachmentShownLengths(new Map([["a.md", "x".repeat(99) + "😀"]]), limits);

    expect(shown.get("a.md")).toBe(99);
  });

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
