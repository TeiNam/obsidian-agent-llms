import { describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { buildToolChangePreview } from "./tool-change-preview";
import { ToolExecutor } from "./obsidian-tools";
import { VIEW_I18N } from "./chat-view-i18n";

/**
 * 확인 모달의 "바뀔 내용" 미리보기.
 *
 * 미리보기는 아무것도 쓰지 않고 계산한다. edit_note 는 실제 수정과 같은 계산(planNoteEdit)을
 * 써야 미리보기가 실제로 일어날 일과 어긋나지 않는다.
 */

const t = VIEW_I18N.en;

/** 경로 → 본문. 목록에 없는 경로는 파일이 없는 것으로 본다. */
function deps(files: Record<string, string> = {}) {
  const vault = {
    getAbstractFileByPath: (path: string) => {
      if (!(path in files)) return null;
      const file = new TFile();
      file.path = path;
      return file;
    },
    read: vi.fn(async (file: TFile) => files[file.path]),
  };
  const app = { vault } as any;
  const executor = new ToolExecutor(app, {} as any, () => "templates", () => ({ wikiFolder: "wiki" }) as any);
  return { app, executor, t, vault };
}

const preview = (toolName: string, input: Record<string, unknown>, files?: Record<string, string>) =>
  buildToolChangePreview(toolName, input, deps(files));

describe("buildToolChangePreview: edit_note", () => {
  it("find/replace 는 바뀌는 줄만 지울 줄·새 줄로 보여준다", async () => {
    const result = await preview(
      "edit_note",
      { path: "a.md", find: "TODO", replace: "DONE" },
      { "a.md": "# 제목\n- TODO 보고서\n끝\n" },
    );

    expect(result).toEqual({ summary: t.toolPreviewEdit("a.md"), lines: ["- - TODO 보고서", "+ - DONE 보고서"] });
  });

  it("CRLF 노트에 LF 로 보낸 여러 줄 find 도 실제 수정처럼 찾는다", async () => {
    const result = await preview(
      "edit_note",
      { path: "a.md", find: "첫 줄\n둘째 줄", replace: "새 줄" },
      { "a.md": "# 제목\r\n첫 줄\r\n둘째 줄\r\n" },
    );

    expect(result?.lines).toEqual(["- 첫 줄", "- 둘째 줄", "+ 새 줄"]);
  });

  it("전체 교체(content)는 지금 노트와 새 본문의 차이를 보여준다", async () => {
    const result = await preview("edit_note", { path: "a.md", content: "# 제목\n새 본문\n" }, { "a.md": "# 제목\n옛 본문\n" });

    expect(result).toEqual({ summary: t.toolPreviewEdit("a.md"), lines: ["- 옛 본문", "+ 새 본문"] });
  });

  it("실행기처럼 null 인자는 생략으로 본다", async () => {
    const result = await preview("edit_note", { path: "a.md", find: "초안", replace: "최종본", content: null }, { "a.md": "초안" });

    expect(result?.lines).toEqual(["- 초안", "+ 최종본"]);
  });

  it("find 가 노트에 없으면 수정이 실패하고 아무것도 바뀌지 않는다고 알린다", async () => {
    const result = await preview("edit_note", { path: "a.md", find: "없는 글", replace: "X" }, { "a.md": "본문" });

    expect(result).toEqual({ summary: t.toolPreviewFindMissing, lines: [] });
  });

  it("바뀌는 것이 없으면 그렇게 알린다", async () => {
    for (const input of [{ find: "본문", replace: "본문" }, { content: "본문" }]) {
      expect(await preview("edit_note", { path: "a.md", ...input }, { "a.md": "본문" })).toEqual({
        summary: t.toolPreviewUnchanged,
        lines: [],
      });
    }
  });

  it("노트가 없거나 인자가 잘못되면 null 이라 모달은 예전처럼 JSON 만 보여준다", async () => {
    expect(await preview("edit_note", { path: "missing.md", find: "a", replace: "b" })).toBeNull();
    expect(await preview("edit_note", { path: "a.md", find: [], replace: "b" }, { "a.md": "a" })).toBeNull();
    expect(await preview("edit_note", { path: "a.md", find: "a" }, { "a.md": "a" })).toBeNull();
  });

  it("읽기가 실패해도 던지지 않고 null 을 준다 — 승인을 막지 않는다", async () => {
    const failing = deps({ "a.md": "a" });
    failing.vault.read.mockRejectedValue(new Error("디스크 오류"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await buildToolChangePreview("edit_note", { path: "a.md", find: "a", replace: "b" }, failing)).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe("buildToolChangePreview: 새 내용을 쓰는 도구", () => {
  it("append_to_note 는 덧붙일 줄을 새 줄로 보여준다", async () => {
    expect(await preview("append_to_note", { path: "a.md", content: "첫째\n둘째" }, { "a.md": "본문" })).toEqual({
      summary: t.toolPreviewAppend("a.md"),
      lines: ["+ 첫째", "+ 둘째"],
    });
  });

  it("create_note 는 만들 경로와 본문을 새 줄로 보여준다", async () => {
    expect(await preview("create_note", { path: "new.md", content: "# 새 노트" })).toEqual({
      summary: t.toolPreviewCreate("new.md"),
      lines: ["+ # 새 노트"],
    });
  });

  it("save_template 은 템플릿 폴더 안 경로를 보여주고, 같은 이름이 있으면 덮어쓸 차이를 보여준다", async () => {
    const input = { name: "회의록", content: "# {{제목}}" };

    expect(await preview("save_template", input)).toEqual({
      summary: t.toolPreviewCreate("templates/회의록.md"),
      lines: ["+ # {{제목}}"],
    });
    expect(await preview("save_template", input, { "templates/회의록.md": "# 옛 양식" })).toEqual({
      summary: t.toolPreviewEdit("templates/회의록.md"),
      lines: ["- # 옛 양식", "+ # {{제목}}"],
    });
  });

  it("create_wiki_note 는 위키 폴더 안 경로와 본문을 보여준다", async () => {
    expect(await preview("create_wiki_note", { title: "Raft", body: "합의 알고리즘", category: "concepts" })).toEqual({
      summary: t.toolPreviewCreate("wiki/concepts/Raft.md"),
      lines: ["+ 합의 알고리즘"],
    });
  });

  it("apply_template 은 만들 경로만 보여준다 — 변수를 치환한 본문은 JSON 의 변수로 확인한다", async () => {
    expect(
      await preview("apply_template", { template_name: "회의록", output_path: "meetings/a.md", variables: { 제목: "주간" } }),
    ).toEqual({ summary: t.toolPreviewCreate("meetings/a.md"), lines: [] });
  });
});

describe("buildToolChangePreview: 경로만 바뀌는 도구와 그 밖의 도구", () => {
  it("delete_file 은 휴지통으로 보낸다고, move_file 은 어디서 어디로 옮기는지 알린다", async () => {
    expect(await preview("delete_file", { path: "old.md" })).toEqual({ summary: t.toolPreviewDelete("old.md"), lines: [] });
    expect(await preview("move_file", { source_path: "inbox/a.md", destination_path: "Projects/a.md" })).toEqual({
      summary: t.toolPreviewMove("inbox/a.md", "Projects/a.md"),
      lines: [],
    });
  });

  it("update_index·synthesize_topic·architect·MCP 도구는 미리보기 없이 JSON 만 보여준다", async () => {
    for (const name of ["update_index", "synthesize_topic", "architect", "mcp_files_write_file"]) {
      expect(await preview(name, { topic: "t", path: "a.md", content: "x" }, { "a.md": "본문" })).toBeNull();
    }
  });
});

describe("buildToolChangePreview: 큰 노트", () => {
  it("줄 수와 줄 길이를 잘라 모달이 멈추지 않게 한다", async () => {
    const content = Array.from({ length: 1000 }, (_, i) => `줄 ${i}`).join("\n");
    const many = await preview("create_note", { path: "big.md", content });

    expect(many?.lines).toHaveLength(41);
    expect(many?.lines.at(-1)).toBe(t.toolPreviewMoreLines(960));

    const long = await preview("create_note", { path: "long.md", content: "가".repeat(10_000) });
    expect(long?.lines).toHaveLength(1);
    expect(long?.lines[0].length).toBeLessThan(400);
  });

  it("긴 diff 도 지울 줄과 새 줄을 따로 잘라 양쪽이 모두 보인다", async () => {
    const before = Array.from({ length: 100 }, (_, i) => `옛 ${i}`).join("\n");
    const after = Array.from({ length: 100 }, (_, i) => `새 ${i}`).join("\n");
    const result = await preview("edit_note", { path: "a.md", content: after }, { "a.md": before });

    expect(result?.lines.filter((line) => line.startsWith("- "))).toHaveLength(40);
    expect(result?.lines.filter((line) => line.startsWith("+ "))).toHaveLength(40);
    expect(result?.lines.filter((line) => line === t.toolPreviewMoreLines(60))).toHaveLength(2);
  });
});
