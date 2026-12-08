import { describe, it, expect } from "vitest";
import { addTagsToNote, mergeTags, parseTagResponse } from "./tag-generator";

describe("parseTagResponse", () => {
  it("쉼표로 나눈 한 줄 응답을 태그로 읽는다", () => {
    expect(parseTagResponse("project-management, AI, meeting-notes")).toEqual([
      "project-management",
      "AI",
      "meeting-notes",
    ]);
  });

  it("목록 기호·#·백틱·tags: 접두어를 떼고, 공백은 하이픈으로 바꾼다", () => {
    // 공백이 든 태그는 Obsidian 에서 태그가 끊긴다.
    expect(parseTagResponse("tags: - #AI\n- `machine learning`\n- notes")).toEqual([
      "AI",
      "machine-learning",
      "notes",
    ]);
  });

  it("다섯 개까지만 쓰고, 대소문자만 다른 중복은 하나로 친다", () => {
    expect(parseTagResponse("a, B, b, c, d, e, f")).toEqual(["a", "B", "c", "d", "e"]);
  });
});

describe("mergeTags", () => {
  it("사용자가 단 태그를 그대로 두고 새 태그만 뒤에 붙인다", () => {
    expect(mergeTags(["AI", "My Tag"], ["ai", "#my tag", "new"])).toEqual(["AI", "My Tag", "new"]);
  });
});

/** processFrontMatter 와 metadataCache 만 흉내 낸 앱. 본문은 다루지 않는다. */
function makeApp(frontmatter: Record<string, unknown>) {
  const writes: Record<string, unknown>[] = [];
  const app = {
    metadataCache: { getFileCache: () => ({ frontmatter: { ...frontmatter } }) },
    fileManager: {
      processFrontMatter: async (_file: unknown, fn: (fm: Record<string, unknown>) => void) => {
        const fm = { ...frontmatter };
        fn(fm);
        writes.push(fm);
      },
    },
  };
  return { app, writes };
}

describe("addTagsToNote", () => {
  it("frontmatter 의 tags 만 바꾸고 다른 속성은 그대로 둔다", async () => {
    // 예전 구현은 본문의 #include·#fff 같은 토큰을 지우고 파일 전체를 덮어썼다.
    const { app, writes } = makeApp({ tags: ["AI"], status: "draft" });

    const added = await addTagsToNote(app as never, {} as never, ["ai", "rag"]);

    expect(added).toEqual(["rag"]);
    expect(writes).toEqual([{ tags: ["AI", "rag"], status: "draft" }]);
  });

  it("문자열로 적힌 tags 도 목록으로 읽어 합친다", async () => {
    const { app, writes } = makeApp({ tags: "AI, notes" });

    await addTagsToNote(app as never, {} as never, ["rag"]);

    expect(writes).toEqual([{ tags: ["AI", "notes", "rag"] }]);
  });

  it("더할 태그가 없으면 파일을 쓰지 않는다", async () => {
    // processFrontMatter 는 YAML 을 다시 써서 서식을 바꿀 수 있다.
    const { app, writes } = makeApp({ tags: ["AI", "rag"] });

    const added = await addTagsToNote(app as never, {} as never, ["ai", "RAG"]);

    expect(added).toEqual([]);
    expect(writes).toEqual([]);
  });
});
