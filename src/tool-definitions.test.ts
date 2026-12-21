import { describe, expect, it } from "vitest";
import { TOOLS } from "./tool-definitions";

/**
 * 도구 설명 문구 테스트
 *
 * 모델은 도구 설명대로 인자를 고른다. 예전 search_vault 설명은 "지난달 회의록" 을 수정일
 * 필터의 예로 들어, 한 달 치 보고서를 나중에 몰아 고친 볼트에서 기간 질문이 빗나갔다.
 */

function searchVault() {
  const tool = TOOLS.find((candidate) => candidate.name === "search_vault");
  if (!tool) throw new Error("search_vault 정의가 없다");
  const schema = tool.input_schema as { properties: Record<string, { description: string }> };
  return { description: tool.description, properties: schema.properties };
}

describe("search_vault 정의", () => {
  it("기간 예시를 수정일이 아니라 프론트매터 날짜 범위로 든다", () => {
    const { description } = searchVault();
    expect(description).toContain("date>=YYYY-MM-DD");
    expect(description).not.toContain("last month's meeting notes");
  });

  it("수정일 필터는 파일의 마지막 수정 시각이고, 범위 연산자는 날짜도 비교한다고 알린다", () => {
    const { properties } = searchVault();
    expect(properties.modifiedAfter.description).toContain("last modified");
    expect(properties.modifiedBefore.description).toContain("last modified");
    expect(properties.properties.description).toContain("YYYY-MM-DD dates");
  });
});
