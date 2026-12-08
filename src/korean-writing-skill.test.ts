import { describe, it, expect } from "vitest";
import { KOREAN_WRITING_SKILL } from "./korean-writing-skill";
import { SKILLS } from "./skills";

describe("한국어 윤문 스킬", () => {
  it("설정의 korean-writing 스킬이 이 본문을 쓴다", () => {
    expect(SKILLS.find((s) => s.id === "korean-writing")?.content).toBe(KOREAN_WRITING_SKILL);
  });

  it("내용·서법 보존 원칙을 담는다", () => {
    expect(KOREAN_WRITING_SKILL).toContain("## 지킬 것");
    expect(KOREAN_WRITING_SKILL).toContain("서법");
    expect(KOREAN_WRITING_SKILL).toContain("내용 앵커");
  });

  // 켜면 매 요청 시스템 프롬프트에 들어가므로 원본 규칙집 전체를 붙여 넣지 않는다.
  it("시스템 프롬프트에 넣기에 길지 않다", () => {
    expect(KOREAN_WRITING_SKILL.length).toBeLessThan(6000);
  });
});
