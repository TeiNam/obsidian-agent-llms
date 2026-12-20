import { describe, expect, it } from "vitest";
import { headingSections, type SectionHeading } from "./note-section";

/** Obsidian HeadingCache 를 흉내 낸다. offset 은 헤딩 줄의 시작 위치다. */
function headingsOf(content: string): SectionHeading[] {
  return [...content.matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({
    heading: m[2],
    level: m[1].length,
    offset: m.index ?? 0,
  }));
}

const DOC = "# A\nintro\n## B\nb1\n### B1\nb2\n## C\nc1\n";

describe("headingSections", () => {
  it("헤딩 줄부터 같은 수준 이하의 다음 헤딩 전까지 주고, 하위 헤딩은 포함한다", () => {
    expect(headingSections(DOC, headingsOf(DOC), "B")).toEqual(["## B\nb1\n### B1\nb2"]);
  });

  it("마지막 절은 본문 끝까지 가고 끝 공백은 뺀다", () => {
    expect(headingSections(DOC, headingsOf(DOC), "C")).toEqual(["## C\nc1"]);
  });

  it("같은 이름의 절은 문서 순서대로 모두 준다", () => {
    const doc = "## 메모\n첫째\n## 메모\n둘째\n";
    expect(headingSections(doc, headingsOf(doc), "메모")).toEqual(["## 메모\n첫째", "## 메모\n둘째"]);
  });

  it("없는 헤딩이면 빈 배열", () => {
    expect(headingSections(DOC, headingsOf(DOC), "Z")).toEqual([]);
  });

  it("앞뒤 공백과 마크다운 # 표시를 붙여 넘겨도 찾는다", () => {
    expect(headingSections(DOC, headingsOf(DOC), " ## B ")).toEqual(["## B\nb1\n### B1\nb2"]);
  });

  it("# 로 시작하는 헤딩 이름은 그대로 맞춘다", () => {
    // `## # 회고`의 헤딩 이름은 "# 회고"다. 앞의 #을 먼저 벗기면 `## 회고` 절이 잘못 나온다.
    const doc = "## # 회고\n가\n## 회고\n나\n";
    expect(headingSections(doc, headingsOf(doc), "# 회고")).toEqual(["## # 회고\n가"]);
  });
});
