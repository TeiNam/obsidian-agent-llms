import { describe, it, expect } from "vitest";
import { buildDateStr } from "./date-utils";

describe("buildDateStr", () => {
  it("월과 일을 두 자리로 맞춘다", () => {
    expect(buildDateStr(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(buildDateStr(new Date(2026, 11, 31))).toBe("2026-12-31");
  });

  it("UTC 가 아니라 기기 시간대의 날짜를 쓴다", () => {
    // 현지 자정 직후. UTC 로 바꾸면 동쪽 시간대에서는 전날이 된다.
    expect(buildDateStr(new Date(2026, 2, 1, 0, 30))).toBe("2026-03-01");
  });
});
