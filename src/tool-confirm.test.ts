import { describe, it, expect, vi } from "vitest";
import { ToolConfirmModal } from "./modals/tool-confirm-modal";
import { VIEW_I18N } from "./chat-view-i18n";
import { DESTRUCTIVE_TOOLS, needsToolConfirmation } from "./tool-confirm-utils";
import { ToolExecutor } from "./obsidian-tools";
import { TOOLS } from "./tool-definitions";
import type { ToolChangePreview } from "./tool-change-preview";

/**
 * ToolConfirmModal 연동 테스트
 *
 * Property 1: Fault Condition - 파괴적 도구 실행 전 확인 모달 표시
 *   confirmToolExecution=true + 파괴적 도구 → 확인 필요
 *   모달 승인 시 도구 실행, 거부 시 실행 중단
 *
 * Property 2: Preservation - 비파괴적 도구 및 설정 비활성화 시 동작 보존
 *   confirmToolExecution=false → 모든 도구 즉시 실행
 *   비파괴적 도구 → 설정과 관계없이 즉시 실행
 *
 * Validates: Requirements 2.1, 3.1, 3.2
 */

// --- DESTRUCTIVE_TOOLS 상수 검증 ---

describe("DESTRUCTIVE_TOOLS 상수", () => {
  it("기본 파일 도구 5개 + 템플릿 도구 2개 + Second Brain 쓰기 도구 4개가 정의되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toHaveLength(11);
  });

  it("AI 변경 원장이 되돌리기용으로 기록하는 도구는 모두 확인 대상이다", () => {
    // 두 목록은 따로 관리된다. 원장에만 넣으면 확인 설정을 켜도 그 도구가 승인 없이 파일을 바꾼다.
    const executor = new ToolExecutor(
      {} as any,
      {} as any,
      () => "templates",
      () => ({ wikiFolder: "wiki" }) as any,
    );
    const input = {
      path: "a.md",
      source_path: "a.md",
      destination_path: "b.md",
      output_path: "c.md",
      name: "t",
      topic: "t",
      title: "t",
    };
    const tracked = TOOLS.map((tool) => tool.name).filter(
      (name) => executor["changePathsForTool"](name, input).length > 0,
    );

    expect(tracked).toContain("save_template");
    expect(tracked.filter((name) => !DESTRUCTIVE_TOOLS.includes(name))).toEqual([]);
  });

  it("종합 노트의 실행 취소 기록 범위는 실제로 만드는 경로와 같다", () => {
    // 범위가 다르면 되돌리기가 만든 노트를 모른다.
    const executor = new ToolExecutor({} as any, {} as any, () => "templates", () => ({ wikiFolder: "wiki" }) as any);

    expect(executor["changePathsForTool"]("synthesize_topic", { topic: "CI/CD" })).toEqual(["wiki/CI-CD.md"]);
  });

  it("볼트에 쓰기를 수행하는 Second Brain 도구가 모두 포함되어 있다", () => {
    // 이 도구들이 빠져 있으면 확인 설정을 켜도 LLM이 노트를 확인 없이 생성·수정한다.
    for (const tool of ["create_wiki_note", "update_index", "synthesize_topic", "architect"]) {
      expect(DESTRUCTIVE_TOOLS).toContain(tool);
    }
  });

  it("edit_note가 포함되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toContain("edit_note");
  });

  it("create_note가 포함되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toContain("create_note");
  });

  it("delete_file이 포함되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toContain("delete_file");
  });

  it("move_file이 포함되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toContain("move_file");
  });

  it("append_to_note가 포함되어 있다", () => {
    expect(DESTRUCTIVE_TOOLS).toContain("append_to_note");
  });
});

// --- Property 1: Fault Condition ---
// confirmToolExecution=true + 파괴적 도구 → 확인 필요 (true 반환)

describe("needsToolConfirmation - Fault Condition (Property 1)", () => {
  /**
   * Validates: Requirements 2.1
   */
  it("confirmToolExecution=true + edit_note → 확인 필요", () => {
    expect(needsToolConfirmation("edit_note", true)).toBe(true);
  });

  it("confirmToolExecution=true + create_note → 확인 필요", () => {
    expect(needsToolConfirmation("create_note", true)).toBe(true);
  });

  it("confirmToolExecution=true + delete_file → 확인 필요", () => {
    expect(needsToolConfirmation("delete_file", true)).toBe(true);
  });

  it("confirmToolExecution=true + move_file → 확인 필요", () => {
    expect(needsToolConfirmation("move_file", true)).toBe(true);
  });

  it("confirmToolExecution=true + append_to_note → 확인 필요", () => {
    expect(needsToolConfirmation("append_to_note", true)).toBe(true);
  });

  it("모든 파괴적 도구에 대해 confirmToolExecution=true이면 확인 필요", () => {
    for (const tool of DESTRUCTIVE_TOOLS) {
      expect(needsToolConfirmation(tool, true)).toBe(true);
    }
  });
});

// --- Property 2: Preservation ---
// confirmToolExecution=false → 모든 도구 즉시 실행 (false 반환)
// 비파괴적 도구 → 설정과 관계없이 즉시 실행 (false 반환)

describe("needsToolConfirmation - Preservation (Property 2)", () => {
  it("확인 설정이 켜져 있으면 MCP 도구도 확인하고, 꺼져 있으면 기존 동작을 유지한다", () => {
    expect(needsToolConfirmation("mcp_files_delete_file", true)).toBe(true);
    expect(needsToolConfirmation("mcp_search_fetch", true)).toBe(true);
    expect(needsToolConfirmation("mcp_files_delete_file", false)).toBe(false);
  });
  /**
   * Validates: Requirements 3.1
   */
  it("confirmToolExecution=false → 파괴적 도구도 즉시 실행", () => {
    for (const tool of DESTRUCTIVE_TOOLS) {
      expect(needsToolConfirmation(tool, false)).toBe(false);
    }
  });

  /**
   * Validates: Requirements 3.2
   */
  const NON_DESTRUCTIVE_TOOLS = ["search_vault", "read_note", "list_files"];

  it("비파괴적 도구는 confirmToolExecution=true여도 즉시 실행", () => {
    for (const tool of NON_DESTRUCTIVE_TOOLS) {
      expect(needsToolConfirmation(tool, true)).toBe(false);
    }
  });

  it("비파괴적 도구는 confirmToolExecution=false일 때도 즉시 실행", () => {
    for (const tool of NON_DESTRUCTIVE_TOOLS) {
      expect(needsToolConfirmation(tool, false)).toBe(false);
    }
  });

  it("알 수 없는 도구 이름은 확인 불필요", () => {
    expect(needsToolConfirmation("unknown_tool", true)).toBe(false);
    expect(needsToolConfirmation("unknown_tool", false)).toBe(false);
  });

  it("빈 문자열 도구 이름은 확인 불필요", () => {
    expect(needsToolConfirmation("", true)).toBe(false);
    expect(needsToolConfirmation("", false)).toBe(false);
  });
});

// --- 확인 모달의 "다음부터 묻지 않고 실행" ---

/** contentEl 대역. 만든 요소와 클릭 핸들러를 기록한다. */
function fakeElement(tag = "div", options: Record<string, unknown> = {}): any {
  const children: any[] = [];
  const listeners: Record<string, () => void> = {};
  const el: any = { tag, ...options, children, listeners, checked: false };
  const create = (childTag: string, childOptions: Record<string, unknown> = {}) => {
    const child = fakeElement(childTag, childOptions);
    children.push(child);
    return child;
  };
  el.createDiv = (childOptions?: Record<string, unknown>) => create("div", childOptions);
  el.createEl = (childTag: string, childOptions?: Record<string, unknown>) => create(childTag, childOptions);
  el.addEventListener = (type: string, listener: () => void) => { listeners[type] = listener; };
  el.empty = () => { children.length = 0; };
  el.addClass = vi.fn();
  el.setText = (text: string) => { el.text = text; };
  return el;
}

function allElements(el: any): any[] {
  return [el, ...el.children.flatMap(allElements)];
}

function openConfirmModal(preview: ToolChangePreview | null = null) {
  const t = VIEW_I18N.en;
  const plugin = { settings: { confirmToolExecution: true }, saveSettings: vi.fn(async () => {}) };
  const answers: boolean[] = [];
  const modal = new ToolConfirmModal({} as any, "delete_file", { path: "a.md" }, t, plugin as any, (approved) => {
    answers.push(approved);
  }, preview);
  (modal as any).contentEl = fakeElement();
  modal.onOpen();
  const elements = allElements((modal as any).contentEl);
  const checkbox = elements.find((el) => el.tag === "input");
  const button = (text: string) => elements.find((el) => el.tag === "button" && el.text === text);
  return { t, plugin, answers, checkbox, button, elements };
}

describe("ToolConfirmModal: 바뀔 내용 미리보기", () => {
  const paramsOf = (elements: any[]) => elements.find((el) => el.cls === "ba-tool-confirm-params");
  const linesWith = (elements: any[], cls: string) =>
    elements.filter((el) => String(el.cls ?? "").includes(cls)).map((el) => el.text);

  it("요약과 diff 줄을 보여주고, 파라미터 JSON 은 그 아래에 그대로 남긴다", () => {
    const { t, elements } = openConfirmModal({
      summary: "Edit a.md",
      lines: ["- 옛 줄", "+ 새 줄", "… 3 more line(s)"],
    });
    const summaryIndex = elements.findIndex((el) => el.text === "Edit a.md");

    expect(elements.some((el) => el.text === t.toolPreviewLabel)).toBe(true);
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(linesWith(elements, "mod-removed")).toEqual(["- 옛 줄"]);
    expect(linesWith(elements, "mod-added")).toEqual(["+ 새 줄"]);
    expect(linesWith(elements, "mod-more")).toEqual(["… 3 more line(s)"]);
    expect(paramsOf(elements).text).toBe(JSON.stringify({ path: "a.md" }, null, 2));
    expect(elements.indexOf(paramsOf(elements))).toBeGreaterThan(summaryIndex);
  });

  it("줄이 없는 미리보기는 요약만 보여준다", () => {
    const { elements } = openConfirmModal({ summary: "Move a.md to the trash", lines: [] });

    expect(elements.some((el) => el.text === "Move a.md to the trash")).toBe(true);
    expect(linesWith(elements, "ba-tool-confirm-diff")).toEqual([]);
  });

  it("미리보기가 없으면 예전처럼 파라미터 JSON 만 보여준다", () => {
    const { t, elements } = openConfirmModal();

    expect(elements.some((el) => el.text === t.toolPreviewLabel)).toBe(false);
    expect(paramsOf(elements).text).toBe(JSON.stringify({ path: "a.md" }, null, 2));
  });
});

describe("ToolConfirmModal: 다음부터 묻지 않기", () => {
  it("체크하고 거부하면 확인 설정을 끄지 않는다", () => {
    // 예전에는 거부를 눌러도 확인이 꺼져, 다음 도구는 묻지 않고 실행됐다.
    const { t, plugin, answers, checkbox, button } = openConfirmModal();
    checkbox.checked = true;
    button(t.toolConfirmDeny).listeners.click();

    expect(answers).toEqual([false]);
    expect(plugin.settings.confirmToolExecution).toBe(true);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("체크하고 실행하면 확인 설정을 끄고 저장한다", () => {
    const { t, plugin, answers, checkbox, button } = openConfirmModal();
    checkbox.checked = true;
    button(t.toolConfirmApprove).listeners.click();

    expect(answers).toEqual([true]);
    expect(plugin.settings.confirmToolExecution).toBe(false);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });
});
