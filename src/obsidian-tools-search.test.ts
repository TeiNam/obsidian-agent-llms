import { describe, it, expect, vi } from "vitest";
import * as fc from "fast-check";
import { TFile } from "obsidian";
import { ToolExecutor } from "./obsidian-tools";
import { SEARCH_RESULT_I18N } from "./search-result-i18n";
import type { VaultIndexer, GraphRagResult, GraphRagSearchItem } from "./vault-indexer";
import { TOOL_I18N } from "./tool-result-i18n";

/**
 * Graph_RAG_Search 결과 렌더링 속성 테스트
 *
 * searchVault()는 private 이므로 공개 API execute("search_vault", ...)를 통해 구동한다.
 * VaultIndexer.search()가 생성된 GraphRagResult를 반환하도록 가짜 인덱서를 주입한다.
 *
 * Validates: Requirements 7.2, 7.3, 7.4
 */

// 영숫자 문자열 생성기 — 렌더링 포맷(라벨/구두점)과의 충돌을 피하기 위해
// 제목/경로/발췌를 영숫자로 제한하여 substring 단언을 견고하게 한다.
const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");

// 노트 파일이 하나도 없는 앱. 검색 결과의 절을 찾으려다 실패하면 맞은 조각으로 물러나는 경로다.
const NO_FILES_APP = {
  vault: { getAbstractFileByPath: () => null },
  metadataCache: { getFileCache: () => null },
} as any;

function alnum(minLength: number, maxLength: number): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...ALNUM), { minLength, maxLength })
    .map((chars) => chars.join(""));
}

// 단일 GraphRagSearchItem 생성기 (시드/이웃 혼합 생성)
const itemArb: fc.Arbitrary<GraphRagSearchItem> = fc
  .record({
    path: alnum(1, 20).map((s) => `folder/${s}.md`),
    title: alnum(1, 20),
    // 발췌는 짧은 것과 2,000자 상한을 넘는 것을 섞는다. fast-check 는 기본 크기에서 배열을
    // 10개 안팎으로만 만들어, 최대 길이만 늘려서는 상한을 넘는 발췌가 생성되지 않는다.
    excerpt: fc.oneof(alnum(0, 50), alnum(2001, 2100)),
    combinedScore: fc.double({ min: 0, max: 1, noNaN: true }),
    vectorScore: fc.double({ min: 0, max: 1, noNaN: true }),
    isSeed: fc.boolean(),
    neighborHop: fc.integer({ min: 1, max: 10 }),
    seedTitle: alnum(1, 20),
    seedPath: alnum(1, 20).map((s) => `folder/${s}.md`),
  })
  .map((r): GraphRagSearchItem => {
    if (r.isSeed) {
      return {
        path: r.path,
        title: r.title,
        excerpt: r.excerpt,
        combinedScore: r.combinedScore,
        vectorScore: r.vectorScore,
        hop: 0,
        isSeed: true,
        seedPath: null,
        seedTitle: null,
      };
    }
    // 이웃 결과는 연결된 시드 식별 정보(제목/경로)와 hop 수를 포함한다 (Req 7.4)
    return {
      path: r.path,
      title: r.title,
      excerpt: r.excerpt,
      combinedScore: r.combinedScore,
      vectorScore: r.vectorScore,
      hop: r.neighborHop,
      isSeed: false,
      seedPath: r.seedPath,
      seedTitle: r.seedTitle,
    };
  });

// search()가 반환할 GraphRagResult 생성기 (항목 1개 이상 보장)
const resultArb: fc.Arbitrary<GraphRagResult> = fc
  .array(itemArb, { minLength: 1, maxLength: 8 })
  .map((items) => ({ items }));

// 주입할 가짜 인덱서: 생성된 결과를 그대로 반환한다.
function makeExecutor(result: GraphRagResult): ToolExecutor {
  const fakeIndexer = { search: async () => result } as unknown as VaultIndexer;
  return new ToolExecutor(NO_FILES_APP, fakeIndexer, () => "templates");
}

describe("Graph_RAG_Search 결과 렌더링 (Property 22)", () => {
  // Feature: graph-rag-knowledge-base, Property 22: 검색 결과 렌더링은 필수 정보와 관계 정보를 포함한다
  it("렌더링 출력은 각 결과의 제목/경로/통합 점수(백분율)/발췌와 Seed/Neighbor 구분을 포함하며, 이웃은 연결 시드와 hop을 포함한다", async () => {
    await fc.assert(
      fc.asyncProperty(resultArb, async (result) => {
        const executor = makeExecutor(result);
        const rendered = await executor.execute("search_vault", { query: "x" });

        for (const item of result.items) {
          // 제목 포함 (Req 7.2)
          expect(rendered).toContain(item.title);
          // 볼트 상대 경로 포함 (Req 7.2)
          expect(rendered).toContain(item.path);
          // 통합 점수가 0.0~1.0 → 백분율로 렌더링됨 (Req 7.2)
          const scorePercent = `${(item.combinedScore * 100).toFixed(1)}%`;
          expect(rendered).toContain(scorePercent);
          // 발췌는 최대 2,000자 (Req 7.2)
          expect(rendered).toContain(item.excerpt.slice(0, 2000));
          if (item.excerpt.length > 2000) expect(rendered).not.toContain(item.excerpt.slice(0, 2001));

          if (item.isSeed) {
            // Seed/Neighbor 구분 — 시드 라벨 (Req 7.3)
            expect(rendered).toContain("[Seed]");
          } else {
            // 이웃 결과는 연결된 시드 식별 정보와 hop 수를 포함 (Req 7.4)
            expect(rendered).toContain("[Neighbor");
            const seedRef = item.seedTitle || item.seedPath || "";
            expect(rendered).toContain(seedRef);
            expect(rendered).toContain(`${item.hop} hop`);
          }
        }
      }),
      { numRuns: 100 }
    );
  });
});

/**
 * Graph_RAG_Search 빈 결과/실패 메시지 단위 테스트 (예시 기반)
 *
 * Property 22와 동일하게 공개 API execute("search_vault", ...)를 통해 구동하며,
 * 가짜 VaultIndexer를 주입해 빈 결과/실패/유효하지 않은 쿼리 경로를 검증한다.
 *
 * Validates: Requirements 7.5, 7.6
 */

// 임의의 search 구현을 받아 ToolExecutor를 생성하는 헬퍼
function makeExecutorWith(search: VaultIndexer["search"]): ToolExecutor {
  const fakeIndexer = { search } as unknown as VaultIndexer;
  return new ToolExecutor(NO_FILES_APP, fakeIndexer, () => "templates");
}

describe("Graph_RAG_Search 빈 결과/실패 메시지 (단위)", () => {
  // Req 7.5: 결과가 비어 있으면 인덱싱 안내 메시지를 반환한다.
  it("indexer.search가 빈 결과({ items: [] })를 반환하면 빈 결과 안내 메시지를 반환한다", async () => {
    const executor = makeExecutorWith(async () => ({ items: [] }));

    const rendered = await executor.execute("search_vault", { query: "안녕" });

    // 결과가 없음을 명확히 안내하고, 인덱싱이 필요할 수 있음을 알린다.
    expect(rendered).toContain(TOOL_I18N.en.searchNoResults(""));
  });

  // Req 7.6: 검색 자체가 실패(throw)하면 빈/부분 결과를 정상으로 위장하지 않고
  // 명확한 TOOL_I18N.en.searchFailed("") 오류 메시지를 반환한다.
  it("indexer.search가 Error를 throw하면 검색 실패 오류 메시지를 반환한다", async () => {
    const executor = makeExecutorWith(async () => {
      throw new Error("boom");
    });

    const rendered = await executor.execute("search_vault", { query: "안녕" });

    // 검색 실패 메시지와 원본 오류 메시지를 포함한다.
    expect(rendered).toContain(TOOL_I18N.en.searchFailed(""));
    expect(rendered).toContain("boom");
    // 빈 결과 안내 메시지를 성공인 것처럼 반환하지 않는다.
    expect(rendered).not.toContain(TOOL_I18N.en.searchNoResults(""));
  });

  // Req 4.7: 빈/공백 쿼리로 검색을 수행하지 않은 경우 안내 메시지를 반환한다.
  it("invalidQuery=true 결과면 쿼리 입력 안내 메시지를 반환한다", async () => {
    const executor = makeExecutorWith(async () => ({ items: [], invalidQuery: true }));

    const rendered = await executor.execute("search_vault", { query: "   " });

    // 빈 쿼리 안내 — 빈 결과 안내가 아닌 쿼리 입력 안내를 우선한다.
    expect(rendered).toContain(TOOL_I18N.en.searchQueryEmpty);
    expect(rendered).not.toContain(TOOL_I18N.en.searchNoResults(""));
  });
});

describe("검색 결과 인용 앵커", () => {
  /** 헤딩과 적중 본문을 지정한 단일 결과. */
  function itemWithHeading(heading: string | null): GraphRagSearchItem {
    return {
      path: "folder/note.md",
      title: "노트",
      excerpt: "발췌",
      combinedScore: 0.9,
      vectorScore: 0.8,
      hop: 0,
      isSeed: true,
      seedPath: null,
      seedTitle: null,
      heading,
    };
  }

  it("헤딩이 있으면 경로 기반 앵커를 만든다", async () => {
    const rendered = await makeExecutor({ items: [itemWithHeading("결론")] }).execute(
      "search_vault",
      { query: "x" }
    );

    // 대상은 확장자를 뗀 **경로**다 — title은 인덱서가 뽑은 첫 H1이라 파일을 가리키지 않는다.
    expect(rendered).toContain("[[folder/note#결론]]");
  });

  it("헤딩에 파이프가 있으면 앵커를 붙이지 않는다", async () => {
    // 위키링크에서 `|`는 별칭 구분자이고 이스케이프 방법이 없다. `[[path#A | B]]`는 대상이
    // `path#A`가 되어 존재하지 않는 절이나 다른 절을 인용하게 만든다.
    const rendered = await makeExecutor({ items: [itemWithHeading("A | B")] }).execute(
      "search_vault",
      { query: "x" }
    );

    expect(rendered).not.toContain("[[folder/note#");
    expect(rendered).not.toContain("matched section");
  });

  it("헤딩이 없으면 앵커가 없다", async () => {
    const rendered = await makeExecutor({ items: [itemWithHeading(null)] }).execute(
      "search_vault",
      { query: "x" }
    );

    expect(rendered).not.toContain("Cite:");
  });
});

describe("검색 결과 문구의 언어", () => {
  const result: GraphRagResult = {
    items: [
      {
        path: "folder/note.md",
        title: "note",
        excerpt: "excerpt",
        combinedScore: 0.5,
        vectorScore: 0.5,
        hop: 0,
        isSeed: true,
        seedPath: null,
        seedTitle: null,
        heading: "Result",
      },
    ],
  } as GraphRagResult;

  function executorFor(locale: "en" | "ko"): ToolExecutor {
    const indexer = { search: async () => result } as unknown as VaultIndexer;
    return new ToolExecutor(NO_FILES_APP, indexer, () => "templates", undefined, undefined, () => locale);
  }

  it("en 과 ko 는 서로 다른 머리말과 인용 문구를 쓴다", async () => {
    const en = await executorFor("en").execute("search_vault", { query: "x" });
    const ko = await executorFor("ko").execute("search_vault", { query: "x" });

    expect(en).toContain(SEARCH_RESULT_I18N.en.header("Graph RAG", ""));
    expect(en).toContain("Cite: [[folder/note#Result]]");
    expect(ko).toContain(SEARCH_RESULT_I18N.ko.header("Graph RAG", ""));
    expect(ko).toContain("인용: [[folder/note#Result]]");
  });
});

describe("검색 결과 절 발췌", () => {
  const NOTE = "# 노트\n도입\n## 결론\n" + "가".repeat(300) + "\n" + "나".repeat(300) + "\n## 다음\n다음 절\n";

  interface NoteOptions {
    /** 메타데이터 캐시의 헤딩. 없으면 본문의 `#` 줄로 만든다(코드 펜스는 따지지 않는다). */
    headings?: Array<{ heading: string; level: number; position: { start: { offset: number } } }>;
    /** 같은 노트를 맞은 결과 수. 결과당 발췌 상한이 결과 수를 따르는지 볼 때 쓴다. */
    count?: number;
    /** 노트 읽기가 실패하게 한다. */
    readFails?: boolean;
  }

  /** 노트 한 개를 가진 앱과, 그 노트를 맞은 결과(기본 한 개)를 돌려주는 인덱서. */
  function executorWithNote(content: string, hit: Partial<GraphRagSearchItem>, options: NoteOptions = {}): ToolExecutor {
    const file = new TFile();
    file.path = "folder/note.md";
    const headings =
      options.headings ??
      [...content.matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({
        heading: m[2],
        level: m[1].length,
        position: { start: { offset: m.index ?? 0 } },
      }));
    const app = {
      vault: {
        getAbstractFileByPath: () => file,
        cachedRead: async () => {
          if (options.readFails) throw new Error("읽기 실패");
          return content;
        },
      },
      metadataCache: { getFileCache: () => ({ headings }) },
    } as any;
    const item: GraphRagSearchItem = {
      path: "folder/note.md",
      title: "note",
      excerpt: "도입",
      combinedScore: 0.5,
      vectorScore: 0.5,
      hop: 0,
      isSeed: true,
      seedPath: null,
      seedTitle: null,
      ...hit,
    };
    const items = Array.from({ length: options.count ?? 1 }, () => item);
    const indexer = { search: async () => ({ items }) } as unknown as VaultIndexer;
    return new ToolExecutor(app, indexer, () => "templates");
  }

  it("맞은 조각을 통째로 담은 절이 2,000자 이하면 절 전체를 보이고 다음 절은 보이지 않는다", async () => {
    const executor = executorWithNote(NOTE, { heading: "결론", matchedText: "나".repeat(300) });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain("가".repeat(300));
    expect(rendered).not.toContain("다음 절");
    expect(rendered).toContain("[[folder/note#결론]]");
  });

  it("Obsidian 이 헤딩으로 치지 않는 이름(코드 펜스 안의 # 주석)은 인용 헤딩으로 보이지 않는다", async () => {
    // 청커는 코드 펜스 안의 `# 설치` 주석도 헤딩으로 센다. 그 이름을 보이면 인용 앵커가 깨지고,
    // 모델이 read_note 에 넘겨 "헤딩 없음" 오류가 나며, 그 오류가 도구 실패 횟수에 쌓인다.
    const note = "## 준비\n```bash\n# 설치\nnpm i\n```\n";
    const headings = [{ heading: "준비", level: 2, position: { start: { offset: 0 } } }];
    const executor = executorWithNote(note, { heading: "설치", matchedText: "npm i" }, { headings });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).not.toContain("note#설치");
    expect(rendered).toContain("npm i");
  });

  it("코드 펜스 안 # 주석에서 맞았는데 같은 이름의 진짜 헤딩이 따로 있으면, 그 헤딩을 인용하지 않는다", async () => {
    // 청커는 펜스 안 `# 진행` 주석을 헤딩으로 센다. 노트에 `## 진행` 이 따로 있으면 예전에는
    // 맞은 글이 없는 그 절을 인용 앵커로 보였다.
    const note =
      "## 진행\n실제 진행 상황을 적은 문단입니다.\n## 코드\n```bash\n# 진행\necho \"배포 스크립트를 실행한다\"\n```\n";
    // Obsidian 은 펜스 안 줄을 헤딩으로 치지 않는다.
    const headings = [
      { heading: "진행", level: 2, position: { start: { offset: 0 } } },
      { heading: "코드", level: 2, position: { start: { offset: note.indexOf("## 코드") } } },
    ];
    const executor = executorWithNote(
      note,
      { heading: "진행", matchedText: "# 진행\necho \"배포 스크립트를 실행한다\"" },
      { headings }
    );

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).not.toContain("note#진행");
    expect(rendered).toContain("배포 스크립트를 실행한다");
  });

  it("펜스 안 # 주석 줄이 진짜 헤딩 줄과 겹쳐도, 맞은 글이 그 절에 없으면 인용하지 않는다", async () => {
    // `# 배포 진행 상황` 은 `## 배포 진행 상황` 줄의 일부라, 예전에는 주석 줄 하나로 그 절에서 온 것처럼 보였다.
    const note =
      "## 배포 진행 상황\n실제 배포 진행을 적은 문단입니다.\n## 코드\n```bash\n# 배포 진행 상황\necho \"배포 스크립트를 실행한다\"\n```\n";
    const headings = [
      { heading: "배포 진행 상황", level: 2, position: { start: { offset: 0 } } },
      { heading: "코드", level: 2, position: { start: { offset: note.indexOf("## 코드") } } },
    ];
    const executor = executorWithNote(
      note,
      { heading: "배포 진행 상황", matchedText: "# 배포 진행 상황\necho \"배포 스크립트를 실행한다\"" },
      { headings }
    );

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).not.toContain("note#배포 진행 상황");
    expect(rendered).toContain("배포 스크립트를 실행한다");
  });

  it("맞은 글이 다음 절로 넘어가도 시작한 절의 헤딩은 인용 앵커로 남긴다", async () => {
    // 청크는 크기로 잘려 절 경계를 넘는다. 맞은 글 전체가 한 절에 없다고 헤딩을 지우면 안 된다.
    const executor = executorWithNote(NOTE, { heading: "결론", matchedText: "나".repeat(300) + "\n## 다음\n다음 절" });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain("[[folder/note#결론]]");
  });

  it("노트를 읽지 못하면 헤딩을 지우지 않고 맞은 청크 본문을 보인다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const executor = executorWithNote(NOTE, { heading: "결론", matchedText: "맞은 청크 본문입니다" }, { readFails: true });
    const rendered = await executor.execute("search_vault", { query: "x" });
    expect(rendered).toContain("[[folder/note#결론]]");
    expect(rendered).toContain("맞은 청크 본문입니다");
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("결과가 많아 결과당 상한이 줄면 그보다 긴 절은 통째로 보이지 않는다", async () => {
    // 결과 20개면 결과당 1,000자다. 1,500자 절을 통째로 보이면 상한이 무의미해진다.
    const note = "## 긴 절\n" + "가".repeat(1500) + "\n";
    const executor = executorWithNote(note, { heading: "긴 절", matchedText: "가".repeat(300) }, { count: 20 });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).not.toContain("가".repeat(301));
  });

  it("어휘 창의 생략 표시가 붙어 있어도 그 절을 찾는다", async () => {
    const executor = executorWithNote(NOTE, { heading: "결론", matchedText: "… " + "나".repeat(100) + " …" });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain("가".repeat(300));
  });

  it("맞은 조각이 다음 절로 이어지면 맞은 조각을 보인다", async () => {
    // 청크는 여러 절에 걸칠 수 있다. 시작 절만 보이면 맞은 뒷부분이 빠진다.
    const matchedText = "나".repeat(300) + "\n## 다음\n다음 절";
    const executor = executorWithNote(NOTE, { heading: "결론", matchedText });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain(matchedText);
    expect(rendered).not.toContain("가".repeat(300));
  });

  it("같은 헤딩이 여럿이면 맞은 조각이 든 절을 보인다", async () => {
    const note = "## 메모\n첫째 " + "가".repeat(50) + "\n## 메모\n둘째 " + "나".repeat(50) + "\n";
    const executor = executorWithNote(note, { heading: "메모", matchedText: "나".repeat(50) });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain("둘째");
    expect(rendered).not.toContain("첫째");
  });

  it("절이 2,000자를 넘으면 맞은 조각을 2,000자까지만 보인다", async () => {
    const note = "## 긴 절\n" + "가".repeat(2500) + "\n";
    const executor = executorWithNote(note, { heading: "긴 절", matchedText: "가".repeat(2500) });

    const rendered = await executor.execute("search_vault", { query: "x" });

    expect(rendered).toContain("가".repeat(2000));
    expect(rendered).not.toContain("가".repeat(2001));
  });
});

describe("검색 결과 발췌 예산", () => {
  /** 맞은 본문이 같은 결과 count 개. 파일이 없는 앱이라 절은 찾지 않는다. */
  function executorWithResults(count: number, matchedText: string): ToolExecutor {
    const items: GraphRagSearchItem[] = Array.from({ length: count }, (_, i) => ({
      path: `folder/n${i}.md`,
      title: `n${i}`,
      excerpt: "",
      matchedText,
      combinedScore: 0.5,
      vectorScore: 0.5,
      hop: 0,
      isSeed: true,
      seedPath: null,
      seedTitle: null,
    }));
    const indexer = { search: async () => ({ items }) } as unknown as VaultIndexer;
    return new ToolExecutor(NO_FILES_APP, indexer, () => "templates");
  }

  it("결과가 10개 이하면 결과마다 2,000자까지 보인다", async () => {
    const rendered = await executorWithResults(10, "가".repeat(2500)).execute("search_vault", { query: "x" });

    expect(rendered).toContain("가".repeat(2000));
    expect(rendered).not.toContain("가".repeat(2001));
  });

  it("결과가 많으면 결과마다 보이는 길이를 줄인다", async () => {
    // 한 번의 검색이 대화를 채우면 이어지는 라운드에서 문맥 한도를 넘고, 라운드마다 다시 보내 비용도 커진다.
    const rendered = await executorWithResults(20, "가".repeat(2500)).execute("search_vault", { query: "x", limit: 20 });

    expect(rendered).toContain("가".repeat(1000));
    expect(rendered).not.toContain("가".repeat(1001));
  });

  it("결과가 아무리 많아도 결과마다 500자(예전 상한)는 보인다", async () => {
    const rendered = await executorWithResults(100, "가".repeat(2500)).execute("search_vault", { query: "x", limit: 100 });

    expect(rendered).toContain("가".repeat(500));
    expect(rendered).not.toContain("가".repeat(501));
  });
});
