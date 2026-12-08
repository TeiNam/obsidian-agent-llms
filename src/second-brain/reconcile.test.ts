// 모순해결(reconcile) 비파괴 단위 테스트 (Reconcile — Unit Tests)
// ====================================================================
// 모킹한 Vault + IAiClient 스텁으로 다음을 검증한다.
// - runReconcile은 어떤 노트도 생성·수정·삭제하지 않는다(비파괴, Req 8.2)
// - 모순 0건이면 "모순 없음" 안내 문구를 반환한다(Req 8.5)
// - parseContradictionReport는 파싱 실패 시 예외 없이 빈 배열을 반환한다(Req 8.3)
//
// LLM 호출은 고정 응답 스텁(converseLight → { text })으로 대체하고, Vault 쓰기 API는
// vi.fn() 스파이로 감싸 "호출되지 않음"을 단언한다. 검색은 items가 있는 GraphRagResult를
// 반환하는 인덱서 스텁으로 대체하여 LLM 호출 경로까지 진입하게 한다.

import { describe, it, expect, vi } from "vitest";
import {
  parseContradictionReport,
  parseContradictionResult,
  runReconcile,
  runReconcileDetailed,
} from "./reconcile";
import type { SecondBrainContext } from "./scheduler";
import type { GraphRagResult, GraphRagSearchItem, VaultIndexer } from "../vault-indexer";
import type { IAiClient } from "../types";
import { TOOL_I18N } from "../tool-result-i18n";
import { RECONCILE_I18N } from "./reconcile-i18n";

// --- 테스트 더블 구성 헬퍼 ----------------------------------------------------

/** 검색 히트(GraphRagSearchItem) 생성 헬퍼 — second-brain이 쓰지 않는 필드도 채운다. */
function makeItem(overrides: Partial<GraphRagSearchItem> = {}): GraphRagSearchItem {
  return {
    path: "Notes/example.md",
    title: "예시 노트",
    excerpt: "이것은 발췌입니다.",
    combinedScore: 0.9,
    vectorScore: 0.8,
    hop: 0,
    isSeed: true,
    seedPath: null,
    seedTitle: null,
    ...overrides,
  };
}

/** create/modify/delete를 vi.fn() 스파이로 감싼 모킹 Vault. */
function makeMockVault() {
  return {
    // 쓰기성 API — runReconcile은 이들 중 무엇도 호출하면 안 된다(비파괴).
    create: vi.fn(async () => undefined),
    modify: vi.fn(async () => undefined),
    // processIfChanged가 쓰는 원자적 쓰기. 단일 스레드 테스트에서는 읽기-변환-쓰기를
    // 이어붙이면 관찰 가능한 동작이 같다.
    process: vi.fn(async (f: any, fn: (data: string) => string) => {
      const next = fn(f.content ?? "");
      f.content = next;
      return next;
    }),
    delete: vi.fn(async () => undefined),
    createFolder: vi.fn(async () => undefined),
    // 읽기성 API(혹시 모를 접근 대비) — 호출돼도 무해
    getMarkdownFiles: vi.fn(() => []),
    cachedRead: vi.fn(async () => ""),
    getAbstractFileByPath: vi.fn(() => null),
  };
}

/**
 * SecondBrainContext 테스트 더블 구성.
 * @param searchResult indexer.search가 반환할 결과
 * @param llmText converseLight가 반환할 고정 텍스트
 */
function makeContext(searchResult: GraphRagResult, llmText: string) {
  const vault = makeMockVault();

  const indexer = {
    search: vi.fn(async () => searchResult),
  } as unknown as VaultIndexer;

  const converseLight = vi.fn(async () => ({ text: llmText }));
  const aiClient = { converseLight } as unknown as IAiClient;

  const ctx: SecondBrainContext = {
    app: { vault } as unknown as SecondBrainContext["app"],
    indexer,
    aiClient,
    settings: {
      enabled: true,
      wikiFolder: "Second Brain",
      schedulerEnabled: false,
      schedulerIntervalHours: 24,
      lastScheduledRun: 0,
      accessLog: {},
      reviewSurfaced: {},
    },
    wikiFolder: "Second Brain",
    persist: vi.fn(async () => undefined),
  };

  return { ctx, vault, converseLight, indexer };
}

/** Vault 쓰기 스파이가 하나도 호출되지 않았음을 단언한다(비파괴 검증). */
function expectNoVaultWrites(vault: ReturnType<typeof makeMockVault>) {
  expect(vault.create).not.toHaveBeenCalled();
  expect(vault.modify).not.toHaveBeenCalled();
  expect(vault.delete).not.toHaveBeenCalled();
  expect(vault.createFolder).not.toHaveBeenCalled();
}

// --- runReconcile: 비파괴 (Req 8.2) ------------------------------------------

describe("runReconcile — 비파괴 (Req 8.2)", () => {
  it("모순이 있어도 어떤 노트도 생성·수정·삭제하지 않는다", async () => {
    const searchResult: GraphRagResult = {
      items: [
        makeItem({ path: "A.md", title: "노트 A", excerpt: "X는 참이다." }),
        makeItem({ path: "B.md", title: "노트 B", excerpt: "X는 거짓이다." }),
      ],
    };
    const llmText = JSON.stringify([
      {
        notePaths: ["A.md", "B.md"],
        statements: ["X는 참이다.", "X는 거짓이다."],
        suggestion: "두 노트의 진위를 재확인하십시오.",
      },
    ]);
    const { ctx, vault, converseLight } = makeContext(searchResult, llmText);

    const report = await runReconcile(ctx, "주제 X");

    // LLM 호출 경로에 진입했음을 확인(검색 결과가 있어 프롬프트를 구성)
    expect(converseLight).toHaveBeenCalledTimes(1);
    // 모순 리포트를 반환하되, 노트는 일절 변경하지 않는다
    expect(report).toContain(RECONCILE_I18N.en.reportTitle(1));
    expectNoVaultWrites(vault);
  });

  it("모순이 0건이어도 노트를 변경하지 않는다", async () => {
    const searchResult: GraphRagResult = {
      items: [makeItem({ path: "A.md", title: "노트 A" })],
    };
    // 빈 배열 → 모순 없음
    const { ctx, vault } = makeContext(searchResult, "[]");

    await runReconcile(ctx, "주제 X");

    expectNoVaultWrites(vault);
  });

  it("관련 노트가 없으면 LLM 호출 없이 노트를 변경하지 않는다", async () => {
    const searchResult: GraphRagResult = { items: [] };
    const { ctx, vault, converseLight } = makeContext(searchResult, "[]");

    const message = await runReconcile(ctx, "없는 주제");

    expect(converseLight).not.toHaveBeenCalled();
    expect(message).toBe(RECONCILE_I18N.en.noNotes("없는 주제"));
    expectNoVaultWrites(vault);
  });
});

// --- runReconcile: 모순 0건 안내 (Req 8.5) -----------------------------------

describe("runReconcile — 모순 0건 안내 (Req 8.5)", () => {
  it("LLM이 빈 배열을 반환하면 '모순 없음' 안내를 반환한다", async () => {
    const searchResult: GraphRagResult = { items: [makeItem()] };
    const { ctx } = makeContext(searchResult, "[]");

    const message = await runReconcile(ctx, "주제 X");

    expect(message).toBe(RECONCILE_I18N.en.noneFound);
  });

  it("LLM 응답이 파싱 불가면 '모순 없음'이 아니라 해석 실패를 보고한다", async () => {
    const searchResult: GraphRagResult = { items: [makeItem()] };
    // 손상된 JSON → 파싱 실패. 이를 "모순 없음"으로 보고하면 거짓 음성이 된다.
    const { ctx } = makeContext(searchResult, "이건 JSON이 아닙니다");

    const message = await runReconcile(ctx, "주제 X");

    // 모순이 없다는 결론 대신 해석 실패와 "아무것도 바꾸지 않았다"를 알린다.
    expect(message).toBe(TOOL_I18N.en.llmReplyInvalid);
  });

  it("응답이 길이 한도에서 잘렸으면 다시 실행하라는 말 대신 범위를 줄이라고 안내한다", async () => {
    // 잘린 응답은 같은 주제로 다시 실행해도 같은 길이에서 또 끊긴다. 이 호출의 길이 한도는
    // 설정에 없으므로 "최대 토큰을 늘려 주세요"도 따를 수 없는 안내다.
    const { ctx } = makeContext({ items: [makeItem()] }, '[{"noteA": "a.md", "claimA": "잘린');

    const message = await runReconcile(ctx, "주제 X");

    expect(message).toBe(TOOL_I18N.en.llmReplyCutOff);
  });

  it("LLM이 빈 배열([])을 반환하면 '모순 없음'으로 보고한다", async () => {
    const searchResult: GraphRagResult = { items: [makeItem()] };
    const { ctx } = makeContext(searchResult, "[]");

    const message = await runReconcile(ctx, "주제 X");

    expect(message).toBe(RECONCILE_I18N.en.noneFound);
  });

  it("빈 topic이면 안내 문구를 반환하고 검색하지 않는다", async () => {
    const searchResult: GraphRagResult = { items: [makeItem()] };
    const { ctx, indexer } = makeContext(searchResult, "[]");

    const message = await runReconcile(ctx, "   ");

    expect(message).toBe(RECONCILE_I18N.en.topicRequired);
    expect((indexer.search as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });
});

// --- parseContradictionReport: 견고성 (Req 8.3) ------------------------------

describe("parseContradictionReport — 견고성 (Req 8.3)", () => {
  it("유효한 JSON 배열을 Contradiction 목록으로 파싱한다", () => {
    const text = JSON.stringify([
      {
        notePaths: ["A.md", "B.md"],
        statements: ["참", "거짓"],
        suggestion: "정정안",
      },
    ]);

    const result = parseContradictionReport(text);

    expect(result).toEqual([
      {
        notePaths: ["A.md", "B.md"],
        statements: ["참", "거짓"],
        suggestion: "정정안",
      },
    ]);
  });

  it("코드펜스로 감싼 JSON 배열도 추출하여 파싱한다", () => {
    const text =
      "다음은 결과입니다:\n```json\n[{\"notePaths\":[\"A.md\"],\"statements\":[\"진술\"],\"suggestion\":\"정정\"}]\n```";

    const result = parseContradictionReport(text);

    expect(result).toHaveLength(1);
    expect(result[0].notePaths).toEqual(["A.md"]);
  });

  it("손상된(malformed) JSON이면 예외 없이 빈 배열을 반환한다", () => {
    expect(parseContradictionReport("[{ notePaths: }")).toEqual([]);
    expect(parseContradictionReport("[1, 2, 3")).toEqual([]);
  });

  it("JSON이지만 배열이 아니면 빈 배열을 반환한다", () => {
    expect(parseContradictionReport('{"notePaths":["A.md"]}')).toEqual([]);
    expect(parseContradictionReport('"문자열"')).toEqual([]);
  });

  it("빈/공백 입력이면 빈 배열을 반환한다", () => {
    expect(parseContradictionReport("")).toEqual([]);
    expect(parseContradictionReport("   ")).toEqual([]);
  });

  it("빈 JSON 배열([])이면 빈 배열을 반환한다(모순 없음)", () => {
    expect(parseContradictionReport("[]")).toEqual([]);
  });

  it("배열 안의 완전히 빈 항목은 제거한다", () => {
    const text = JSON.stringify([
      { notePaths: [], statements: [], suggestion: "" },
      { notePaths: ["A.md"], statements: [], suggestion: "" },
    ]);

    const result = parseContradictionReport(text);

    expect(result).toEqual([{ notePaths: ["A.md"], statements: [], suggestion: "" }]);
  });

  it("문자열이 아닌 입력도 예외 없이 빈 배열을 반환한다", () => {
    // 런타임 견고성: 타입을 우회한 비정상 입력도 throw하지 않는다.
    expect(parseContradictionReport(null as unknown as string)).toEqual([]);
    expect(parseContradictionReport(undefined as unknown as string)).toEqual([]);
    expect(parseContradictionReport(123 as unknown as string)).toEqual([]);
  });
});

// ============================================
// runReconcileDetailed — 구조화된 결과 (승인 UI용)
// ============================================
/**
 * 승인 화면은 모순 목록을 구조화된 형태로 받아야 한다. 문자열 리포트만 돌려주면
 * 화면이 그것을 다시 파싱해야 하는데, LLM 응답을 이미 한 번 파싱해 놓고 그 결과를
 * 버리고 사람이 읽을 문장을 재파싱하는 것은 되돌릴 이유가 없는 정보 손실이다.
 */
describe("runReconcileDetailed — 구조화된 결과", () => {
  const TWO = JSON.stringify([
    {
      notePaths: ["A.md", "B.md"],
      statements: ["A는 X라고 한다", "B는 Y라고 한다"],
      suggestion: "최신 근거인 B를 채택하고 A에 단서를 추가한다",
    },
    {
      notePaths: ["C.md"],
      statements: ["C는 Z를 두 번 다르게 적었다"],
      suggestion: "Z의 정의를 하나로 통일한다",
    },
  ]);

  /** 모순이 가리키는 노트가 검색 결과에도 있어야 통과한다(지어낸 경로 차단). */
  const HITS = {
    items: [
      makeItem({ path: "A.md" }),
      makeItem({ path: "B.md" }),
      makeItem({ path: "C.md" }),
    ],
  };

  it("리포트와 모순 목록을 함께 돌려준다", async () => {
    const { ctx, vault } = makeContext(HITS, TWO);

    const outcome = await runReconcileDetailed(ctx, "주제 X");

    expect(outcome.contradictions).toHaveLength(2);
    expect(outcome.contradictions[0].notePaths).toEqual(["A.md", "B.md"]);
    expect(outcome.contradictions[1].suggestion).toContain("통일");
    expect(outcome.report).not.toBe("");
    // 여전히 비파괴다 — 반영은 별도 단계(applyReconciliations)의 책임이다.
    expectNoVaultWrites(vault);
  });

  it("runReconcile은 같은 리포트 문자열을 돌려준다(래퍼)", async () => {
    const a = await runReconcileDetailed(
      makeContext({ items: [makeItem()] }, TWO).ctx,
      "주제 X"
    );
    const b = await runReconcile(makeContext({ items: [makeItem()] }, TWO).ctx, "주제 X");

    expect(b).toBe(a.report);
  });

  it("주제가 비면 빈 목록이다", async () => {
    const { ctx } = makeContext({ items: [makeItem()] }, TWO);

    expect((await runReconcileDetailed(ctx, "   ")).contradictions).toEqual([]);
  });

  it("관련 노트가 없으면 빈 목록이다", async () => {
    const { ctx } = makeContext({ items: [] }, TWO);

    expect((await runReconcileDetailed(ctx, "없는 주제")).contradictions).toEqual([]);
  });

  it("모순 0건이면 빈 목록이다", async () => {
    const { ctx } = makeContext({ items: [makeItem()] }, "[]");

    const outcome = await runReconcileDetailed(ctx, "주제 X");
    expect(outcome.contradictions).toEqual([]);
    expect(outcome.report).toContain(RECONCILE_I18N.en.noneFound);
  });

  it("응답 해석에 실패하면 빈 목록이고 '모순 없음'으로 오보고하지 않는다", async () => {
    // 승인 화면이 빈 목록을 "깨끗함"으로 오해하면 안 되므로 리포트가 실패를 명시한다.
    const { ctx } = makeContext({ items: [makeItem()] }, "JSON이 아닌 응답");

    const outcome = await runReconcileDetailed(ctx, "주제 X");
    expect(outcome.contradictions).toEqual([]);
    expect(outcome.report).toBe(TOOL_I18N.en.llmReplyInvalid);
  });
});

// ============================================
// 모순 대상 경로 제한
// ============================================
/**
 * 승인하면 applyReconciliations이 notePaths의 노트에 정정안을 기록한다. 지어낸 경로가
 * 통과하면 사용자가 승인한 정정이 엉뚱한 노트로 가거나 조용히 사라진다.
 */
describe("parseContradictionResult — 허용 경로", () => {
  const TEXT = JSON.stringify([
    { notePaths: ["A.md", "지어냄.md"], statements: ["x", "y"], suggestion: "합친다" },
    { notePaths: ["전부지어냄.md"], statements: ["z"], suggestion: "고친다" },
  ]);

  it("허용 집합에 없는 경로를 버린다", () => {
    const out = parseContradictionResult(TEXT, new Set(["A.md"]));

    expect(out.items).toHaveLength(1);
    expect(out.items[0].notePaths).toEqual(["A.md"]);
  });

  it("남는 경로가 없는 항목은 항목째로 버린다", () => {
    const out = parseContradictionResult(TEXT, new Set(["A.md"]));

    // 두 번째 항목은 대상이 하나도 실재하지 않아 적용할 노트가 없다.
    expect(out.dropped).toBe(1);
  });

  it("허용 집합을 주지 않으면 제한하지 않는다", () => {
    expect(parseContradictionResult(TEXT).items).toHaveLength(2);
  });
});

describe("runReconcileDetailed — 후보가 전부 무효인 경우", () => {
  it("'모순 없음'이 아니라 버렸다는 사실을 알린다", async () => {
    // 검색 히트는 Notes/example.md인데 LLM은 없는 노트를 가리킨다.
    const fabricated = JSON.stringify([
      { notePaths: ["지어냄.md"], statements: ["x", "y"], suggestion: "합친다" },
    ]);
    const { ctx, vault } = makeContext({ items: [makeItem()] }, fabricated);

    const outcome = await runReconcileDetailed(ctx, "주제 X");

    expect(outcome.contradictions).toEqual([]);
    expect(outcome.report).toContain(RECONCILE_I18N.en.allDropped(1));
    expect(outcome.report).not.toContain(RECONCILE_I18N.en.noneFound);
    expectNoVaultWrites(vault);
  });

  it("정말로 모순이 없으면 기존 안내를 그대로 쓴다", async () => {
    const { ctx } = makeContext({ items: [makeItem()] }, "[]");

    const outcome = await runReconcileDetailed(ctx, "주제 X");

    expect(outcome.report).toContain(RECONCILE_I18N.en.noneFound);
  });
});

describe("runReconcileDetailed — staleWarning", () => {
  it("낡은 인덱스 경고를 별 필드로 돌려준다", async () => {
    // 리포트 문자열에만 담으면 승인 화면 경로가 그것을 버린다 — 사용자는 검색이 낡은
    // 인덱스로 돌았다는 사실을 모른 채 노트 수정을 승인한다.
    const stale = {
      items: [makeItem({ path: "A.md" })],
      staleEmbeddings: true,
      usedKeywordFallback: true,
    };
    const text = JSON.stringify([
      { notePaths: ["A.md"], statements: ["x", "y"], suggestion: "합친다" },
    ]);
    const { ctx } = makeContext(stale, text);

    const outcome = await runReconcileDetailed(ctx, "주제 X");

    expect(outcome.contradictions).toHaveLength(1);
    expect(outcome.staleWarning).not.toBe("");
    // 리포트에도 여전히 들어 있다(도구 응답 경로용).
    expect(outcome.report).toContain(outcome.staleWarning.trim());
  });

  it("인덱스가 정상이면 빈 문자열이다", async () => {
    const { ctx } = makeContext({ items: [makeItem({ path: "A.md" })] }, "[]");

    expect((await runReconcileDetailed(ctx, "주제 X")).staleWarning).toBe("");
  });
});

describe("runReconcile — 표시 언어", () => {
  it("ja 리포트는 일본어 라벨로 쓰고 프롬프트에 출력 언어를 지시한다", async () => {
    const llmText = JSON.stringify([{ notePaths: ["A.md"], statements: ["x", "y"], suggestion: "z" }]);
    const { ctx, converseLight } = makeContext({ items: [makeItem({ path: "A.md" })] }, llmText);

    const report = await runReconcile({ ...ctx, locale: "ja" }, "主題");

    expect(report).toContain(RECONCILE_I18N.ja.reportTitle(1));
    expect(report).toContain(RECONCILE_I18N.ja.suggestion("z"));
    expect(report).not.toContain("모순");
    const prompt = (converseLight.mock.calls[0] as unknown as [string])[0];
    expect(prompt).toContain("Write all prose in Japanese");
  });
});
