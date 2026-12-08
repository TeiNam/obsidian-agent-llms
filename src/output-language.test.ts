import { describe, it, expect } from "vitest";
import { outputLanguageInstruction } from "./output-language";

describe("outputLanguageInstruction", () => {
  it("사용자 언어를 이름으로 지시한다", () => {
    expect(outputLanguageInstruction("ko")).toContain("Korean");
    expect(outputLanguageInstruction("ja")).toContain("Japanese");
  });
  it("locale 이 없으면 영어", () => {
    expect(outputLanguageInstruction(undefined)).toContain("English");
  });
});
