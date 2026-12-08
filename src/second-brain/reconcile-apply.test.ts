// 모순해결(reconcile) 반영 단위 테스트
// ====================================================================
// 승인한 모순만 노트에 쓰는 applyReconciliations 와 생성 블록 병합(mergeReconcileBlock)을
// 검증한다. Vault 더블은 경로→파일 맵이고 process/modify 가 파일 내용을 실제로 바꾸므로,
// 반영 결과와 건드리지 않은 노트를 내용으로 확인한다. 만들거나 지우는 API 는 호출되면 안 된다.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import { applyReconciliations, mergeReconcileBlock, type Contradiction } from "./reconcile";
import { buildAiFirstNote, parseAiFirstNote } from "./ai-first-format";
import type { SecondBrainContext } from "./scheduler";
import { TOOL_I18N } from "../tool-result-i18n";
import { RECONCILE_I18N } from "./reconcile-i18n";

// --- applyReconciliations: 승인 후 반영 (Req 8.4) ------------------------------
// 승인된 Contradiction의 대상 노트만 갱신하고(learned_at + 정정안 본문), 승인되지 않은
// 노트는 일절 건드리지 않으며, 자동(스케줄러) 경로는 이 함수를 절대 호출하지 않음을 검증한다.

/** 모킹 TFile 생성 — instanceof TFile 분기를 통과하고 내용을 보유한다. */
function makeFile(path: string, content = ""): TFile {
  const f = new TFile();
  f.path = path;
  // 내용은 테스트 편의상 파일 객체에 함께 보관한다(실제 Obsidian은 Vault가 관리).
  (f as unknown as { content: string }).content = content;
  return f;
}

/**
 * applyReconciliations용 Vault 더블. 경로→파일 맵으로 getAbstractFileByPath/read/modify를 제공한다.
 * create/delete/createFolder는 호출되면 안 되므로(생성하지 않음) 스파이로 감싸 단언에 사용한다.
 */
function makeApplyVault(files: TFile[]) {
  const map = new Map<string, TFile>();
  for (const f of files) map.set(f.path, f);

  return {
    getAbstractFileByPath: vi.fn((p: string) => map.get(p) ?? null),
    read: vi.fn(async (f: TFile) => (f as unknown as { content: string }).content ?? ""),
    modify: vi.fn(async (f: TFile, content: string) => {
      (f as unknown as { content: string }).content = content;
    }),
    // processIfChanged가 쓰는 원자적 쓰기. 단일 스레드 테스트에서는 읽기-변환-쓰기를
    // 이어붙이면 관찰 가능한 동작이 같다.
    process: vi.fn(async (f: TFile, fn: (data: string) => string) => {
      const holder = f as unknown as { content: string };
      const next = fn(holder.content ?? "");
      holder.content = next;
      return next;
    }),
    create: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
    createFolder: vi.fn(async () => undefined),
    _map: map,
  };
}

/** applyReconciliations 실행용 컨텍스트 더블. */
function makeApplyContext(files: TFile[]) {
  const vault = makeApplyVault(files);
  const ctx: SecondBrainContext = {
    app: { vault } as unknown as SecondBrainContext["app"],
    indexer: { search: vi.fn() } as unknown as SecondBrainContext["indexer"],
    aiClient: { converseLight: vi.fn() } as unknown as SecondBrainContext["aiClient"],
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
  return { ctx, vault };
}

/** 파일의 현재 내용을 읽는다(modify가 반영한 최신 값). */
function contentOf(f: TFile): string {
  return (f as unknown as { content: string }).content ?? "";
}

describe("applyReconciliations — 승인 후 반영 (Req 8.4)", () => {
  it("승인된 AI-first 노트의 learned_at을 now로 갱신하고 정정안을 병합한다", async () => {
    // 기존 learned_at이 과거인 AI-first 노트를 만든다.
    const original = buildAiFirstNote(
      {
        meta: { title: "노트 A", recency: "evergreen", confidence: "high", learnedAt: "2020-01-01" },
        body: "원래 본문입니다.",
      },
      "2020-01-01",
    );
    const fileA = makeFile("Second Brain/A.md", original);
    const { ctx, vault } = makeApplyContext([fileA]);

    const approved: Contradiction = {
      notePaths: ["Second Brain/A.md"],
      statements: ["X는 참", "X는 거짓"],
      suggestion: "X는 조건부로 참이다.",
    };

    const summary = await applyReconciliations(ctx, [approved], "2024-06-15");

    // 승인 노트만 1회 갱신. 원자적 쓰기(process)를 써야 한다 — read→modify 왕복은
    // 읽은 뒤 쓰기 전에 들어온 사용자 편집을 덮어쓴다.
    expect(vault.process).toHaveBeenCalledTimes(1);
    expect(vault.modify).not.toHaveBeenCalled();
    expect(vault.create).not.toHaveBeenCalled();

    const updated = contentOf(fileA);
    const parsed = parseAiFirstNote(updated);
    // learned_at이 now로 갱신됨 (Bi_Temporal)
    expect(parsed.meta.learnedAt).toBe("2024-06-15");
    // 정정안이 본문에 병합됨
    expect(updated).toContain("X는 조건부로 참이다.");
    // 기존 사용자 본문(User_Region) 보존
    expect(updated).toContain("원래 본문입니다.");
    expect(summary).toContain("Second Brain/A.md");
  });

  it("승인되지 않은 노트는 변경하지 않는다", async () => {
    const original = buildAiFirstNote(
      { meta: { title: "A", recency: "evergreen", confidence: "medium", learnedAt: "2020-01-01" }, body: "A 본문" },
      "2020-01-01",
    );
    const fileA = makeFile("Second Brain/A.md", original);
    const fileB = makeFile("Second Brain/B.md", "건드리면 안 되는 B 노트");
    const { ctx, vault } = makeApplyContext([fileA, fileB]);

    // approved에는 A.md만 포함된다.
    const approved: Contradiction = {
      notePaths: ["Second Brain/A.md"],
      statements: ["s"],
      suggestion: "정정안",
    };

    await applyReconciliations(ctx, [approved], "2024-06-15");

    // B.md는 읽기/쓰기 어느 것도 호출되지 않아야 한다.
    expect(vault.read).toHaveBeenCalledTimes(1);
    expect(vault.read).toHaveBeenCalledWith(fileA);
    expect(vault.process).toHaveBeenCalledTimes(1);
    expect(vault.process).toHaveBeenCalledWith(fileA, expect.any(Function));
    // B 노트 내용 불변
    expect(contentOf(fileB)).toBe("건드리면 안 되는 B 노트");
  });

  it("존재하지 않는 경로는 생성하지 않고 건너뛴다", async () => {
    const { ctx, vault } = makeApplyContext([]); // 어떤 노트도 없음

    const approved: Contradiction = {
      notePaths: ["Second Brain/없는노트.md"],
      statements: ["s"],
      suggestion: "정정안",
    };

    const summary = await applyReconciliations(ctx, [approved], "2024-06-15");

    expect(vault.process).not.toHaveBeenCalled();
    expect(vault.modify).not.toHaveBeenCalled();
    expect(vault.create).not.toHaveBeenCalled();
    expect(summary).toContain(RECONCILE_I18N.en.skipped(1));
  });

  it("비 AI-first 노트는 프론트매터 learned_at만 최소 갱신하고 본문(User_Region)을 보존한다", async () => {
    // 프론트매터가 없는 일반 노트
    const fileA = makeFile("Second Brain/plain.md", "# 일반 노트\n\n사용자가 직접 쓴 내용");
    const { ctx, vault } = makeApplyContext([fileA]);

    const approved: Contradiction = {
      notePaths: ["Second Brain/plain.md"],
      statements: ["s"],
      suggestion: "정정 제안",
    };

    await applyReconciliations(ctx, [approved], "2024-06-15");

    expect(vault.process).toHaveBeenCalledTimes(1);
    const updated = contentOf(fileA);
    // 최소 프론트매터로 learned_at이 추가됨
    expect(updated).toContain("learned_at: 2024-06-15");
    // 기존 사용자 본문 보존
    expect(updated).toContain("사용자가 직접 쓴 내용");
    // 정정안이 Sentinel_Block으로 병합됨
    expect(updated).toContain("정정 제안");
  });

  it("notePaths가 비어 있으면 아무 노트도 변경하지 않는다", async () => {
    const fileA = makeFile("Second Brain/A.md", "내용");
    const { ctx, vault } = makeApplyContext([fileA]);

    const summary = await applyReconciliations(
      ctx,
      [{ notePaths: [], statements: [], suggestion: "x" }],
      "2024-06-15",
    );

    expect(vault.process).not.toHaveBeenCalled();
    expect(vault.modify).not.toHaveBeenCalled();
    expect(summary).toBe(TOOL_I18N.en.reconcileNoTargets);
  });

  it("자동(스케줄러) 경로는 applyReconciliations을 호출하지 않는다", () => {
    // Req 8.4/11.4: 덮어쓰기성 반영은 명시적 사용자 승인 경로 전용이므로, 스케줄러 모듈은
    // applyReconciliations을 절대 참조하지 않아야 한다. 소스 정적 검사로 분리됨을 단언한다.
    const schedulerSource = readFileSync(
      resolve(process.cwd(), "src/second-brain/scheduler.ts"),
      "utf-8",
    );
    expect(schedulerSource).not.toContain("applyReconciliations");

    // 또한 runReconcile 본문에서도 호출되지 않는다(비파괴 리포트 전용).
    const reconcileSource = readFileSync(
      resolve(process.cwd(), "src/second-brain/reconcile.ts"),
      "utf-8",
    );
    const runReconcileBody = reconcileSource.slice(
      reconcileSource.indexOf("export async function runReconcile"),
      reconcileSource.indexOf("export async function applyReconciliations"),
    );
    expect(runReconcileBody).not.toContain("applyReconciliations(");
  });
});

// ============================================
// 프론트매터 손실 방지
// ============================================
/**
 * 과거에는 `parseAiFirstNote`가 성공하면 `buildAiFirstNote`로 재직렬화했다. 그 판정은
 * "프론트매터가 닫혀 있다"뿐이라 모든 일반 노트가 통과했고, 재직렬화가 아는 키만 남기고
 * 나머지를 지웠다. 모순 반영 대상은 검색에 걸린 사용자 노트이므로 실제 데이터 손실이다.
 */
describe("applyReconciliations — 프론트매터 보존", () => {
  const ORIGINAL = [
    "---",
    "aliases:",
    "  - 별칭 하나",
    "  - 별칭 둘",
    "cssclasses: [wide]",
    "내가만든키: 값",
    "# YAML 주석",
    "tags:",
    "  - work",
    "learned_at: 2020-01-01",
    "---",
    "",
    "# 내 노트",
    "",
    "직접 쓴 본문.",
  ].join("\n");

  it("모르는 키·목록형 값·주석을 지우지 않는다", async () => {
    const file = new TFile();
    file.path = "Notes/내 노트.md";

    let written = "";
    const ctx = {
      app: {
        vault: {
          read: async () => ORIGINAL,
          process: async (_f: TFile, fn: (c: string) => string) => {
            written = fn(ORIGINAL);
            return written;
          },
          getAbstractFileByPath: () => file,
        },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    await applyReconciliations(
      ctx,
      [{ notePaths: ["Notes/내 노트.md"], statements: [], suggestion: "정정안 본문" }],
      "2026-09-03"
    );

    // 프론트매터의 모든 키가 남아야 한다.
    expect(written).toContain("aliases:");
    expect(written).toContain("별칭 하나");
    expect(written).toContain("cssclasses: [wide]");
    expect(written).toContain("내가만든키: 값");
    expect(written).toContain("# YAML 주석");
    expect(written).toContain("- work");
    // learned_at만 갱신된다.
    expect(written).toContain("learned_at: 2026-09-03");
    expect(written).not.toContain("learned_at: 2020-01-01");
    // 사용자 본문과 정정안이 함께 있다.
    expect(written).toContain("직접 쓴 본문.");
    expect(written).toContain("정정안 본문");
  });

  it("CRLF 프론트매터를 중복 생성하지 않고 줄바꿈과 메타데이터를 보존한다", async () => {
    const original = [
      "---",
      "aliases: [k8s]",
      "learned_at: 2020-01-01",
      "---",
      "# 내 노트",
    ].join("\r\n");
    const file = new TFile();
    file.path = "Notes/CRLF.md";
    let written = "";
    const ctx = {
      app: {
        vault: {
          read: async () => original,
          process: async (_f: TFile, fn: (c: string) => string) => {
            written = fn(original);
            return written;
          },
          getAbstractFileByPath: () => file,
        },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    await applyReconciliations(
      ctx,
      [{ notePaths: [file.path], statements: [], suggestion: "정정안" }],
      "2026-09-03"
    );

    expect(written.match(/^---\r?$/gm)).toHaveLength(2);
    expect(written).toContain("aliases: [k8s]\r\n");
    expect(written).toContain("learned_at: 2026-09-03\r\n");
    expect(written).not.toContain("learned_at: 2020-01-01");
  });
});

// ============================================
// 같은 노트를 가리키는 여러 승인
// ============================================
/**
 * 정정안은 대상 노트마다 고정 키 `reconcile` Sentinel_Block에 upsert된다. 항목별로 따로
 * 반영하면 두 항목이 같은 노트를 가리킬 때 뒤엣것이 앞엣것을 교체한다 — 요약은 둘 다
 * 반영했다고 말하지만 노트에는 마지막 것만 남는다.
 */
describe("applyReconciliations — 노트 단위 병합", () => {
  /** 쓰기를 누적 반영하는 모킹 Vault. */
  function makeAccumulatingCtx(initial: string) {
    const file = new TFile();
    file.path = "A.md";
    let content = initial;

    const ctx = {
      app: {
        vault: {
          read: async () => content,
          process: async (_f: TFile, fn: (c: string) => string) => {
            content = fn(content);
            return content;
          },
          getAbstractFileByPath: (p: string) => (p === "A.md" ? file : null),
        },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    return { ctx, read: () => content };
  }

  it("같은 노트의 두 정정안이 모두 남는다", async () => {
    const { ctx, read } = makeAccumulatingCtx("# 노트\n\n본문.\n");

    await applyReconciliations(
      ctx,
      [
        { notePaths: ["A.md"], statements: [], suggestion: "첫 번째 정정" },
        { notePaths: ["A.md"], statements: [], suggestion: "두 번째 정정" },
      ],
      "2026-09-03"
    );

    const out = read();
    expect(out).toContain("첫 번째 정정");
    expect(out).toContain("두 번째 정정");
    // 여러 건이면 경계 표식으로 구분한다(번호 목록은 항목 경계가 모호하다).
    expect(out.match(/<!-- @item -->/g)).toHaveLength(2);
    // 사용자 본문은 보존된다.
    expect(out).toContain("본문.");
  });

  it("노트당 한 번만 쓴다", async () => {
    const file = new TFile();
    file.path = "A.md";
    let content = "# 노트\n";
    const process = vi.fn(async (_f: TFile, fn: (c: string) => string) => {
      content = fn(content);
      return content;
    });
    const ctx = {
      app: {
        vault: {
          read: async () => content,
          process,
          getAbstractFileByPath: () => file,
        },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    await applyReconciliations(
      ctx,
      [
        { notePaths: ["A.md"], statements: [], suggestion: "가" },
        { notePaths: ["A.md"], statements: [], suggestion: "나" },
      ],
      "2026-09-03"
    );

    expect(process).toHaveBeenCalledTimes(1);
  });

  it("같은 문구가 두 항목에 있으면 한 번만 넣는다", async () => {
    const { ctx, read } = makeAccumulatingCtx("# 노트\n");

    await applyReconciliations(
      ctx,
      [
        { notePaths: ["A.md"], statements: [], suggestion: "같은 정정" },
        { notePaths: ["A.md"], statements: [], suggestion: "같은 정정" },
      ],
      "2026-09-03"
    );

    const out = read();
    expect(out.match(/같은 정정/g)).toHaveLength(1);
    // 한 건이므로 번호를 붙이지 않는다.
    expect(out).not.toContain("1. 같은 정정");
  });

  it("한 건만 승인하면 기존 동작과 같다", async () => {
    const { ctx, read } = makeAccumulatingCtx("# 노트\n");

    const summary = await applyReconciliations(
      ctx,
      [{ notePaths: ["A.md"], statements: [], suggestion: "하나뿐" }],
      "2026-09-03"
    );

    expect(read()).toContain("하나뿐");
    expect(read()).not.toContain("1. 하나뿐");
    expect(summary).toContain(RECONCILE_I18N.en.updated(1));
  });

  it("대상 경로가 없으면 안내만 한다", async () => {
    const { ctx } = makeAccumulatingCtx("# 노트\n");

    const summary = await applyReconciliations(ctx, [], "2026-09-03");
    expect(summary).toBe(TOOL_I18N.en.reconcileNoTargets);
  });
});

// ============================================
// 실행 사이의 누적
// ============================================
/**
 * `upsertGeneratedBlock`은 Generated_Region 전체를 교체한다. 이번 승인분만으로 블록을
 * 만들면 다른 실행에서 승인한 정정이 조용히 사라진다 — 사용자가 명시적으로 승인한 것을
 * 다음 승인이 지우는 것이므로 합집합으로 다시 쓴다.
 */
describe("mergeReconcileBlock", () => {
  /** 블록을 다시 파싱해 항목 목록을 얻는다(왕복 검증용). */
  function roundTrip(block: string): string[] {
    // 항목이 하나면 표식이 없다.
    if (!block.includes("<!-- @item -->")) return block === "" ? [] : [block];
    return block
      .split("<!-- @item -->")
      .map((p) => p.trim())
      .filter((p) => p !== "");
  }

  it("한 건만 있으면 표식을 붙이지 않는다", () => {
    expect(mergeReconcileBlock(null, ["하나"])).toBe("하나");
  });

  it("두 건 이상은 경계 표식으로 구분한다", () => {
    const block = mergeReconcileBlock("첫 정정", ["둘째 정정"]);
    expect(roundTrip(block)).toEqual(["첫 정정", "둘째 정정"]);
  });

  it("기존 목록에 덧붙인다", () => {
    const first = mergeReconcileBlock(null, ["가", "나"]);
    expect(roundTrip(mergeReconcileBlock(first, ["다"]))).toEqual(["가", "나", "다"]);
  });

  it("같은 문구를 다시 승인해도 중복되지 않는다", () => {
    expect(mergeReconcileBlock("하나", ["하나"])).toBe("하나");
    const two = mergeReconcileBlock(null, ["가", "나"]);
    expect(mergeReconcileBlock(two, ["가", "나"])).toBe(two);
  });

  it("여러 줄짜리 정정안의 경계를 잃지 않는다", () => {
    // 번호 목록으로 나누면 줄 단위로 쪼개져 문장이 조각난다.
    const multi = "첫 줄\n둘째 줄";
    expect(mergeReconcileBlock(multi, [])).toBe(multi);
    expect(roundTrip(mergeReconcileBlock(multi, ["새 정정"]))).toEqual([multi, "새 정정"]);
  });

  it("정정안이 '1. '로 시작해도 접두어를 지우지 않는다", () => {
    // 번호 목록 직렬화의 실패 사례다 — 진짜 접두어를 목록 번호로 오인했다.
    const numbered = "1. 첫 항목을 고친다";
    const block = mergeReconcileBlock(numbered, ["다른 정정"]);
    expect(roundTrip(block)).toEqual([numbered, "다른 정정"]);
  });

  it("경계 표식이 섞인 정정안은 표식을 지우고 받는다", () => {
    const block = mergeReconcileBlock(null, ["앞<!-- @item -->뒤", "둘째"]);
    expect(roundTrip(block)).toEqual(["앞뒤", "둘째"]);
  });

  it("빈 입력은 빈 문자열이다", () => {
    expect(mergeReconcileBlock(null, [])).toBe("");
    expect(mergeReconcileBlock(null, ["", "   "])).toBe("");
  });

  it("여러 번 적용해도 멱등하다", () => {
    const once = mergeReconcileBlock(null, ["가", "나"]);
    expect(mergeReconcileBlock(once, ["가", "나"])).toBe(once);
    expect(mergeReconcileBlock(mergeReconcileBlock(once, []), [])).toBe(once);
  });
});

describe("applyReconciliations — 실행 사이 누적", () => {
  it("다른 실행에서 승인한 정정이 남는다", async () => {
    const file = new TFile();
    file.path = "A.md";
    let content = "# 노트\n\n본문.\n";
    const ctx = {
      app: {
        vault: {
          read: async () => content,
          process: async (_f: TFile, fn: (c: string) => string) => {
            content = fn(content);
            return content;
          },
          getAbstractFileByPath: () => file,
        },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    // 1차 실행
    await applyReconciliations(
      ctx,
      [{ notePaths: ["A.md"], statements: [], suggestion: "1차 정정" }],
      "2026-09-03"
    );
    // 2차 실행 — 다른 정정안
    await applyReconciliations(
      ctx,
      [{ notePaths: ["A.md"], statements: [], suggestion: "2차 정정" }],
      "2026-09-04"
    );

    expect(content).toContain("1차 정정");
    expect(content).toContain("2차 정정");
    expect(content).toContain("본문.");
    // learned_at은 최신 시점이다.
    expect(content).toContain("learned_at: 2026-09-04");
  });

  it("같은 정정안을 다시 승인하면 쓰지 않는다", async () => {
    const file = new TFile();
    file.path = "A.md";
    let content = "# 노트\n";
    const process = vi.fn(async (_f: TFile, fn: (c: string) => string) => {
      content = fn(content);
      return content;
    });
    const ctx = {
      app: {
        vault: { read: async () => content, process, getAbstractFileByPath: () => file },
      },
    } as unknown as Parameters<typeof applyReconciliations>[0];

    const item = { notePaths: ["A.md"], statements: [], suggestion: "같은 정정" };
    await applyReconciliations(ctx, [item], "2026-09-03");
    process.mockClear();
    // learned_at도 같으면 내용이 완전히 같아 쓰지 않는다.
    await applyReconciliations(ctx, [item], "2026-09-03");

    expect(process).not.toHaveBeenCalled();
  });
});
