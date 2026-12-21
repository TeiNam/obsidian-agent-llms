import { describe, expect, it } from "vitest";
import {
  MAX_ATTACHMENT_RECORDS,
  MAX_TOOL_RECORDS,
  TOOL_RESULT_EXCERPT_CHARS,
  assistantRecord,
  messageTextForModel,
  toToolCallRecord,
  toolSummaryLine,
  userRecord,
} from "./chat-memory";
import { VIEW_I18N } from "./chat-view-i18n";
import { formatToolError } from "./tool-failure-tracker";
import type { ChatMessage, ContentBlockToolUse, ToolCallRecord } from "./types";

const t = VIEW_I18N.en;
const call = (name: string, input: Record<string, unknown>): ContentBlockToolUse =>
  ({ type: "tool_use", toolUseId: name, name, input });
const record = (name: string, result = "ok"): ToolCallRecord => ({ name, input: "a.md", result });

describe("toToolCallRecord", () => {
  it("입력은 경로를, 경로가 없으면 잘린 JSON 을 남기고 결과는 공백을 줄여 앞부분만 남긴다", () => {
    const read = toToolCallRecord(call("read_note", { path: "notes/a.md", extra: 1 }), `# 제목\n\n${"가".repeat(5000)}`);
    expect(read).toEqual({
      name: "read_note",
      input: "notes/a.md",
      result: `# 제목 ${"가".repeat(TOOL_RESULT_EXCERPT_CHARS - 5)}…`,
    });

    const search = toToolCallRecord(call("search_notes", { query: "x".repeat(500) }), "결과");
    expect(search.input.startsWith('{"query":"xxx')).toBe(true);
    expect(search.input.length).toBeLessThan(250);
  });

  it("read_notes 는 읽은 경로를 모두 남긴다", () => {
    const paths = Array.from({ length: 20 }, (_, i) => `daily/2026-12-${String(i + 1).padStart(2, "0")}.md`);
    const record = toToolCallRecord(call("read_notes", { paths }), "본문");

    expect(record.input).toBe(paths.join(", "));
  });

  it("인자가 null 로 와도 멈추지 않는다", () => {
    const block = { type: "tool_use", toolUseId: "x", name: "list_files", input: null } as unknown as ContentBlockToolUse;
    expect(toToolCallRecord(block, "목록")).toEqual({ name: "list_files", input: "null", result: "목록" });
  });

  it("실패한 호출은 failed 로 표시하고, 성공이면 그 필드를 남기지 않는다", () => {
    expect(toToolCallRecord(call("edit_note", { path: "a.md" }), formatToolError("찾는 문자열이 없습니다")))
      .toMatchObject({ failed: true });
    expect(toToolCallRecord(call("read_note", { path: "a.md" }), "본문")).not.toHaveProperty("failed");
  });
});

describe("assistantRecord", () => {
  it("쓴 도구를 상한까지 답에 붙이고, 도구만 쓰고 끝난 답도 남긴다", () => {
    const many = Array.from({ length: MAX_TOOL_RECORDS + 5 }, (_, i) => record(`tool${i}`));

    expect(assistantRecord("답", many, 1)?.toolCalls).toHaveLength(MAX_TOOL_RECORDS);
    // 중지·한도로 글 없이 끝나도 이미 한 일을 다음 턴이 알아야 한다.
    expect(assistantRecord("", [record("edit_note")], 2)).toEqual({
      role: "assistant", content: "", timestamp: 2, toolCalls: [record("edit_note")],
    });
  });

  it("한 답에서 노트 20개를 읽어도 다음 턴이 모두 읽었다는 걸 알고, 앞 10개 뒤로는 결과를 짧게 남긴다", () => {
    const reads = Array.from({ length: 20 }, (_, i) => ({
      name: "read_note",
      input: `daily/2026-12-${String(i + 1).padStart(2, "0")}.md`,
      result: "가".repeat(TOOL_RESULT_EXCERPT_CHARS),
    }));
    const answer = assistantRecord("요약", reads, 1);
    const kept = answer?.toolCalls ?? [];

    expect(kept.map((c) => c.input)).toEqual(reads.map((c) => c.input));
    expect(kept[9].result).toBe(reads[9].result);
    expect(kept[10].result.length).toBeLessThanOrEqual(101);
    expect(messageTextForModel(answer as ChatMessage, t)).toContain("daily/2026-12-20.md");
  });

  it("글도 도구도 없으면 남기지 않고, 도구가 없으면 예전 모양 그대로다", () => {
    expect(assistantRecord("", [], 1)).toBeNull();
    expect(assistantRecord("답", [], 1)).toEqual({ role: "assistant", content: "답", timestamp: 1 });
    expect(assistantRecord("답", [], 1)).not.toHaveProperty("toolCalls");
  });
});

describe("userRecord", () => {
  it("텍스트·바이너리 첨부의 경로만 상한까지 남기고 내용은 남기지 않는다", () => {
    const text = new Map([["notes/a.md", "첨부 본문"]]);
    const binary = new Map([["shot.png", new ArrayBuffer(4)]]);

    const message = userRecord("질문", 1, text, binary);

    expect(message).toEqual({ role: "user", content: "질문", timestamp: 1, attachments: ["notes/a.md", "shot.png"] });
    expect(JSON.stringify(message)).not.toContain("첨부 본문");

    const lots = new Map(Array.from({ length: MAX_ATTACHMENT_RECORDS + 3 }, (_, i) => [`n${i}.md`, ""]));
    expect(userRecord("질문", 1, lots).attachments).toHaveLength(MAX_ATTACHMENT_RECORDS);
  });

  it("첨부가 없으면 예전 모양 그대로다", () => {
    expect(userRecord("질문", 1, new Map(), new Map())).toEqual({ role: "user", content: "질문", timestamp: 1 });
    expect(userRecord("질문", 1, new Map())).not.toHaveProperty("attachments");
  });
});

describe("messageTextForModel", () => {
  it("답 뒤에 쓴 도구 목록을, 질문 뒤에 첨부한 파일 경로를 붙인다", () => {
    const answer: ChatMessage = {
      role: "assistant", content: "고쳤습니다", timestamp: 2,
      toolCalls: [{ name: "read_note", input: "a.md", result: "# 제목" }, { name: "edit_note", input: "a.md", failed: true, result: "없음" }],
    };
    const question: ChatMessage = { role: "user", content: "고쳐 줘", timestamp: 1, attachments: ["a.md", "shot.png"] };

    expect(messageTextForModel(answer, t)).toBe(
      `고쳤습니다\n\n${t.memoryToolsHeader}\n- read_note(a.md): # 제목\n- edit_note(a.md) [${t.memoryToolFailed}]: 없음`,
    );
    expect(messageTextForModel(question, t)).toBe(`고쳐 줘\n\n${t.memoryAttachments("a.md, shot.png")}`);
  });

  it("도구만 쓴 답은 목록만 보내고, 기록이 없거나 깨졌으면 본문 그대로다", () => {
    const toolsOnly: ChatMessage = { role: "assistant", content: "", timestamp: 1, toolCalls: [record("edit_note")] };
    expect(messageTextForModel(toolsOnly, t)).toBe(`${t.memoryToolsHeader}\n- edit_note(a.md): ok`);

    expect(messageTextForModel({ role: "user", content: "질문", timestamp: 1 }, t)).toBe("질문");
    // 손으로 고치거나 동기화로 깨진 세션 파일
    const broken = { role: "assistant", content: "답", timestamp: 1, toolCalls: "x", attachments: 3 } as unknown as ChatMessage;
    expect(messageTextForModel(broken, t)).toBe("답");
  });
});

describe("assistantRecord 의 끝난 이유와 오류", () => {
  it("한도·오류로 끝난 답은 끝난 이유와 오류 메시지를 남긴다", () => {
    expect(assistantRecord("쓰다 만 답", [], 1, { end: "truncated" })).toEqual({
      role: "assistant", content: "쓰다 만 답", timestamp: 1, end: "truncated",
    });
    expect(assistantRecord("읽은 만큼", [record("read_note")], 1, { end: "error", error: new Error("API error 500") }))
      .toMatchObject({ end: "error", error: "API error 500" });
  });

  it("정상으로 끝난 답은 예전 모양 그대로 저장한다", () => {
    expect(assistantRecord("답", [], 1, { end: "done" })).toEqual({ role: "assistant", content: "답", timestamp: 1 });
  });

  it("Ollama 문맥이 너무 작았던 답은 그 길이를 남겨, 다시 열어도 원인 경고를 그린다", () => {
    expect(assistantRecord("답", [], 1, { end: "context-limit-answered", ollamaSmallContext: 4096 }))
      .toEqual({ role: "assistant", content: "답", timestamp: 1, end: "context-limit-answered", ollamaSmallContext: 4096 });
    expect(assistantRecord("답", [], 1, { ollamaSmallContext: null })).toEqual({ role: "assistant", content: "답", timestamp: 1 });
  });
});

describe("문맥 한도로 잘리거나 실행하지 않은 호출", () => {
  it("잘린 결과는 모델에게 잘렸다고 알린다", () => {
    const answer: ChatMessage = {
      role: "assistant", content: "", timestamp: 1, toolCalls: [{ ...record("read_note", "# 앞부분"), cut: true }],
    };

    expect(messageTextForModel(answer, t)).toBe(`${t.memoryToolsHeader}\n- read_note(a.md) [${t.memoryToolCut}]: # 앞부분`);
  });

  it("실행하지 않은 호출은 쓴 도구로 세지 않는다", () => {
    const skipped = (name: string): ToolCallRecord => ({ ...record(name), skipped: true });

    expect(toolSummaryLine([record("read_note"), skipped("read_note"), skipped("edit_note")], t))
      .toBe(t.toolsUsedSummary(1, "read_note"));
    expect(toolSummaryLine([skipped("read_note")], t)).toBe("");
  });
});

describe("toolSummaryLine", () => {
  it("쓴 도구 수와 이름을 한 줄로 만들고, 없으면 빈 문자열이다", () => {
    expect(toolSummaryLine([record("read_note"), record("read_note"), record("edit_note")], t))
      .toBe(t.toolsUsedSummary(3, "read_note, edit_note"));
    expect(toolSummaryLine(undefined, t)).toBe("");
  });
});
