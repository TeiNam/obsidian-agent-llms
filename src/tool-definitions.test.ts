import { describe, expect, it } from "vitest";
import { chatTools, SECOND_BRAIN_TOOL_NAMES, TOOLS } from "./tool-definitions";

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

describe("read_note 정의", () => {
  it("offset 은 잘린 결과가 알려 준 heading·pages 와 함께 넘기라고 한다", () => {
    // PDF 의 잘림 안내는 잘린 쪽부터 시작하는 새 pages 를 준다. "같은 pages" 를 따르면 첫 쪽을 엉뚱한 자리부터 다시 읽는다.
    const tool = TOOLS.find((candidate) => candidate.name === "read_note");
    const schema = tool?.input_schema as { properties: Record<string, { description: string }> } | undefined;
    const description = schema?.properties.offset?.description ?? "";
    expect(description).toContain("with the heading or pages that result gives");
    expect(description).not.toContain("Keep the same");
  });
});

describe("chatTools", () => {
  it("Second Brain 이 꺼져 있으면 그 도구 8개를 빼고, 켜져 있으면 모두 보낸다", () => {
    // 꺼져 있으면 부를 수도 없는데 설명만 요청마다 1,000토큰쯤 차지했다.
    const names = TOOLS.map((tool) => tool.name);
    expect(SECOND_BRAIN_TOOL_NAMES).toHaveLength(8);
    for (const name of SECOND_BRAIN_TOOL_NAMES) expect(names).toContain(name);

    expect(chatTools(true)).toEqual(TOOLS);
    expect(chatTools(false).map((tool) => tool.name)).toEqual(names.filter((name) => !SECOND_BRAIN_TOOL_NAMES.includes(name)));
  });
});
