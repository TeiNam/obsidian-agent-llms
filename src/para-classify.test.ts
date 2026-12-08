import { describe, it, expect, vi } from "vitest";

vi.mock("obsidian", () => ({
  TFile: class {},
  TFolder: class {},
  Notice: class {},
}));

import { TFile } from "obsidian";
import {
  parseCategory,
  planParaMoves,
  applyParaMoves,
  PARA_MAX_CLASSIFICATIONS,
} from "./para-organizer";
import { I18N } from "./settings-tab-i18n";

// ============================================
// P.A.R.A 분류 응답 파싱 회귀 테스트
// ============================================
// 배경(리뷰 확인 결함):
//  1) 분류 실패 시 무조건 "resources"로 이동해 사용자 폴더 구조를 임의 재배치했다.
//  2) 단순 includes 매칭은 실패 응답("cannot choose projects, areas, ...")도
//     첫 카테고리로 오판해 노트를 잘못 옮긴다.

describe("parseCategory: 정상 응답", () => {
  it("카테고리 단어만 있는 응답을 인식한다", () => {
    expect(parseCategory("projects")).toBe("projects");
    expect(parseCategory("areas")).toBe("areas");
    expect(parseCategory("resources")).toBe("resources");
    expect(parseCategory("archives")).toBe("archives");
  });

  it("대소문자·공백·구두점을 허용한다", () => {
    expect(parseCategory("  Projects  ")).toBe("projects");
    expect(parseCategory("ARCHIVES.")).toBe("archives");
    expect(parseCategory("**areas**")).toBe("areas");
    expect(parseCategory('"resources"')).toBe("resources");
  });

  it("마지막 줄에서 분류를 철회한 응답은 앞선 후보를 채택하지 않는다", () => {
    // 뒤로 계속 거슬러 올라가면 "projects"를 채택해 노트를 잘못 옮긴다.
    expect(parseCategory("projects\nCorrection: I cannot classify this note.")).toBeNull();
  });

  it("글자 없는 줄(구분선)은 건너뛰고 판정한다", () => {
    expect(parseCategory("archives\n---")).toBe("archives");
  });

  it("추론 서두 뒤 마지막 줄의 결론을 사용한다", () => {
    // 추론 모델은 사고 과정을 쓴 뒤 마지막에 답을 적는 경우가 있다.
    expect(parseCategory("이 노트는 진행 중인 작업으로 보입니다.\nprojects")).toBe("projects");
    expect(parseCategory("Let me think...\n\nAnswer:\narchives")).toBe("archives");
  });
});

describe("parseCategory: 실패 응답을 정상 분류로 오인하지 않는다", () => {
  it("카테고리 단어가 문장에 섞인 실패 응답은 null이다", () => {
    // 핵심 회귀 케이스 — includes 매칭이면 "projects"로 오판한다.
    expect(parseCategory("cannot choose projects, areas, resources, or archives")).toBeNull();
    expect(parseCategory("I am unable to classify this note into projects")).toBeNull();
  });

  it("빈/공백 응답은 null이다", () => {
    expect(parseCategory("")).toBeNull();
    expect(parseCategory("   \n  ")).toBeNull();
  });

  it("카테고리가 아닌 단어는 null이다", () => {
    expect(parseCategory("unknown")).toBeNull();
    expect(parseCategory("misc")).toBeNull();
  });

  it("null/undefined 입력을 안전하게 처리한다", () => {
    expect(parseCategory(undefined as unknown as string)).toBeNull();
    expect(parseCategory(null as unknown as string)).toBeNull();
  });
});

describe("PARA_MAX_CLASSIFICATIONS: 호출 상한", () => {
  it("노트당 1회 LLM 호출이므로 상한이 정의되어 있다", () => {
    // 상한이 없으면 대형 볼트에서 비용·소요 시간이 통제 불가로 커진다.
    expect(PARA_MAX_CLASSIFICATIONS).toBeGreaterThan(0);
    expect(Number.isInteger(PARA_MAX_CLASSIFICATIONS)).toBe(true);
  });
});

// ============================================
// 호출 예산 회귀 테스트 (굶주림 방지)
// ============================================
// 기존 구현은 "파일 수" 상한(slice)이었다. 앞자리 파일이 LLM 호출 없이 건너뛰어도
// 슬롯을 점거하므로, 재실행할 때마다 같은 파일들이 앞에 오고 뒤쪽 파일은 영구히
// 처리되지 않았다. 지금은 실제 LLM "호출 수"만 예산에서 차감한다.

interface FakeFile {
  path: string;
  name: string;
  basename: string;
  extension: string;
}

/** 이미 있다고 보는 P.A.R.A 폴더. 코드의 상수를 쓰지 않고 손으로 적는다. */
const PARA_ROOTS = ["01. Projects", "02. Areas", "03. Resources", "04. Archives"];

function makeFile(path: string): FakeFile {
  const name = path.slice(path.lastIndexOf("/") + 1);
  // applyParaMoves 는 instanceof TFile 로 원본이 아직 있는지 확인한다.
  return Object.assign(new TFile(), {
    path,
    name,
    basename: name.replace(/\.md$/, ""),
    extension: "md",
  });
}

function makeParaEnv(
  fileCount: number,
  existingTargets: Set<string> = new Set(),
  extraPaths: string[] = [],
  folders: string[] = PARA_ROOTS
) {
  const files: FakeFile[] = [
    ...Array.from({ length: fileCount }, (_, i) => makeFile(`note${i}.md`)),
    ...extraPaths.map(makeFile),
  ];
  const renamed: { from: string; to: string }[] = [];
  const createdFolders: string[] = [];
  const app = {
    vault: {
      configDir: ".obsidian",
      getMarkdownFiles: () => files,
      cachedRead: async () => "본문",
      // 노트는 경로로 찾고, 폴더와 이동 대상 충돌만 따로 제어한다.
      getAbstractFileByPath: (p: string) =>
        files.find((f) => f.path === p) ??
        (folders.includes(p) || createdFolders.includes(p) || existingTargets.has(p) ? {} : null),
      createFolder: async (p: string) => {
        createdFolders.push(p);
      },
    },
    fileManager: {
      renameFile: async (f: FakeFile, to: string) => {
        renamed.push({ from: f.path, to });
      },
    },
  };
  return { app, files, renamed, createdFolders };
}

function makePlugin(respond: () => string) {
  const calls = { count: 0 };
  const plugin = {
    aiClient: {
      converseLight: async () => {
        calls.count++;
        return { text: respond() };
      },
    },
  };
  return { plugin, calls };
}

describe("planParaMoves: 옮기지 않고 제안만 만든다", () => {
  it("볼트 루트의 노트만 분류하고 하위 폴더의 노트는 건드리지 않는다", async () => {
    // 이전 구현은 PARA 폴더 밖의 모든 노트를 대상으로 삼아
    // Work/Clients/acme.md 를 01. Projects/acme.md 로 옮겼다.
    const { app } = makeParaEnv(1, new Set(), ["Work/Clients/acme.md"]);
    const { plugin, calls } = makePlugin(() => "projects");

    const plan = await planParaMoves(app as never, plugin as never, I18N.ko);

    expect(calls.count).toBe(1);
    expect(plan.proposals).toEqual([{ from: "note0.md", to: "01. Projects/note0.md" }]);
  });

  it("분류만 하고 노트는 옮기지 않는다", async () => {
    const { app, renamed } = makeParaEnv(2);
    const { plugin } = makePlugin(() => "areas");

    const plan = await planParaMoves(app as never, plugin as never, I18N.ko);

    expect(plan.proposals).toEqual([
      { from: "note0.md", to: "02. Areas/note0.md" },
      { from: "note1.md", to: "02. Areas/note1.md" },
    ]);
    expect(renamed).toEqual([]);
  });

  it("취소 신호가 오면 남은 노트는 분류하지 않는다", async () => {
    // 모달을 닫아도 분류가 계속 돌면 아무도 보지 않을 결과에 호출 비용을 쓴다.
    const { app } = makeParaEnv(5);
    const controller = new AbortController();
    const { plugin, calls } = makePlugin(() => {
      if (calls.count === 2) controller.abort();
      return "resources";
    });

    const plan = await planParaMoves(app as never, plugin as never, I18N.ko, undefined, controller.signal);

    expect(calls.count).toBe(2);
    expect(plan.proposals.map((p) => p.from)).toEqual(["note0.md", "note1.md"]);
  });
});

describe("applyParaMoves: 승인한 제안만 옮긴다", () => {
  it("넘겨받은 제안만 옮긴다", async () => {
    const { app, renamed } = makeParaEnv(3);

    const result = await applyParaMoves(app as never, [
      { from: "note1.md", to: "02. Areas/note1.md" },
    ]);

    expect(renamed).toEqual([{ from: "note1.md", to: "02. Areas/note1.md" }]);
    expect(result.moved).toEqual([{ from: "note1.md", to: "02. Areas/note1.md" }]);
    expect(result.skipped).toEqual([]);
  });

  it("검토하는 사이 원본이 사라졌거나 대상에 같은 이름이 생겼으면 건너뛴다", async () => {
    const { app, renamed } = makeParaEnv(2, new Set(["03. Resources/note1.md"]));

    const result = await applyParaMoves(app as never, [
      { from: "gone.md", to: "01. Projects/gone.md" },
      { from: "note1.md", to: "03. Resources/note1.md" },
      { from: "note0.md", to: "04. Archives/note0.md" },
    ]);

    expect(renamed).toEqual([{ from: "note0.md", to: "04. Archives/note0.md" }]);
    expect(result.skipped).toEqual(["gone.md", "note1.md"]);
  });

  it("대상 폴더를 지웠으면 다시 만든 뒤 옮긴다", async () => {
    const { app, renamed, createdFolders } = makeParaEnv(1, new Set(), [], []);

    await applyParaMoves(app as never, [{ from: "note0.md", to: "01. Projects/note0.md" }]);

    expect(createdFolders).toContain("01. Projects");
    expect(renamed).toEqual([{ from: "note0.md", to: "01. Projects/note0.md" }]);
  });
});

describe("planParaMoves: LLM 호출 예산", () => {
  it("네 폴더 모두 이름이 충돌하는 파일은 호출 없이 건너뛴다", async () => {
    // note0은 어떤 분류가 나와도 이동할 수 없다 → 호출 예산을 써서는 안 된다.
    const collide = new Set([
      "01. Projects/note0.md",
      "02. Areas/note0.md",
      "03. Resources/note0.md",
      "04. Archives/note0.md",
    ]);
    const { app } = makeParaEnv(3, collide);
    const { plugin, calls } = makePlugin(() => "resources");

    const result = await planParaMoves(app as never, plugin as never, I18N.ko);

    // note1, note2만 호출한다. note0에 호출을 쓰면 매 실행마다 예산을 낭비한다.
    expect(calls.count).toBe(2);
    expect(result.skipped).toContain("note0.md");
    expect(result.proposals.map((m) => m.from)).toEqual(["note1.md", "note2.md"]);
  });

  it("분류 실패는 skipped가 아니라 errors로 보고한다", async () => {
    const { app } = makeParaEnv(1);
    // 카테고리로 판별할 수 없는 응답 → 이동하지 않는다.
    const { plugin } = makePlugin(() => "I cannot decide.");

    const result = await planParaMoves(app as never, plugin as never, I18N.ko);

    expect(result.proposals).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.errors.some((e) => e.includes("note0.md") && e.includes("분류 실패"))).toBe(true);
  });

  it("형식 불일치가 연속돼도 중단하지 않고 뒤쪽 파일을 계속 처리한다", async () => {
    // 앞의 12개는 항상 분류 불가, 그 뒤는 정상인 볼트를 만든다.
    const { app } = makeParaEnv(15);
    let n = 0;
    const { plugin } = makePlugin(() => (n++ < 12 ? "I cannot decide." : "resources"));

    const result = await planParaMoves(app as never, plugin as never, I18N.ko);

    // 핵심: 앞의 실패가 뒤쪽 정상 파일을 굶겨서는 안 된다.
    expect(result.proposals.length).toBe(3);
    expect(result.errors.filter((e) => e.includes("분류 실패")).length).toBe(12);
  });

  it("호출 예외가 연속되면 중단하고 남은 파일을 보고한다", async () => {
    const { app } = makeParaEnv(30);
    const calls = { count: 0 };
    const plugin = {
      aiClient: {
        converseLight: async () => {
          calls.count++;
          throw new Error("AccessDeniedException");
        },
      },
    };

    const result = await planParaMoves(app as never, plugin as never, I18N.ko);

    // 상한(200)까지 태우지 않고 연속 예외 임계에서 멈춘다.
    expect(calls.count).toBeLessThan(30);
    expect(result.errors.some((e) => e.includes("연속 실패해 중단"))).toBe(true);
    expect(result.errors.some((e) => e.includes("중단으로"))).toBe(true);
  });
});

describe("planParaMoves: 오류 문구 언어", () => {
  // 검토 창에 그대로 보이는 문구다. 한국어로 고정하면 다른 언어 사용자는 무엇이 실패했는지 읽지 못한다.
  it("받은 언어의 문구로 분류 실패와 중단을 알린다", async () => {
    const { app } = makeParaEnv(30);
    let n = 0;
    const plugin = {
      aiClient: {
        converseLight: async () => {
          if (n++ === 0) return { text: "I cannot decide." };
          throw new Error("AccessDeniedException");
        },
      },
    };

    const result = await planParaMoves(app as never, plugin as never, I18N.en);

    expect(result.errors).toContain(I18N.en.paraPlanUnclassified("note0.md"));
    // 연속 실패 기준(10회)은 코드의 상수를 쓰지 않고 손으로 적는다.
    expect(result.errors).toContain(I18N.en.paraPlanBackendFailed(10));
    expect(result.errors.some((e) => /[가-힣]/.test(e))).toBe(false);
  });
});
