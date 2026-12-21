import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_TOOL_ROUNDS } from "./agent-loop";
import { exportChatToVault } from "./chat-export";
import { VIEW_I18N } from "./chat-view-i18n";

describe("exportChatToVault", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("대화를 역할별 마크다운으로 바꿔 내보낸 시각을 이름으로 볼트 루트에 저장한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 2, 3, 4));
    const create = vi.fn(async () => undefined);

    await exportChatToVault({ vault: { create } } as never, [
      { role: "user", content: "질문", timestamp: 1 },
      { role: "assistant", content: "답", timestamp: 2 },
    ], VIEW_I18N.en);

    expect(create).toHaveBeenCalledWith(
      "Chat Export 2026-01-02 03-04.md",
      "## User\n질문\n\n---\n\n## Assistant\n답\n\n---\n",
    );
  });

  it("다시 연 대화처럼 답에서 쓴 도구를 한 줄로 적고, 모델용 결과 발췌는 넣지 않는다", async () => {
    const create = vi.fn(async (_path: string, _data: string) => undefined);

    await exportChatToVault({ vault: { create } } as never, [
      { role: "user", content: "고쳐 줘", timestamp: 1, attachments: ["a.md"] },
      { role: "assistant", content: "고쳤습니다", timestamp: 2, toolCalls: [{ name: "edit_note", input: "a.md", result: "발췌" }] },
    ], VIEW_I18N.en);

    const markdown = create.mock.calls[0][1];
    expect(markdown).toContain(`## Assistant\n고쳤습니다\n\n> ${VIEW_I18N.en.toolsUsedSummary(1, "edit_note")}\n`);
    expect(markdown).not.toContain("발췌");
  });

  it("다시 연 대화처럼 답 끝의 오류·한도 안내도 도구 줄 앞에 적는다", async () => {
    const create = vi.fn(async (_path: string, _data: string) => undefined);
    const t = VIEW_I18N.en;

    await exportChatToVault({ vault: { create } } as never, [
      { role: "user", content: "요약해 줘", timestamp: 1 },
      {
        role: "assistant", content: "일부만", timestamp: 2, end: "round-limit-answered", error: "timeout",
        toolCalls: [{ name: "read_note", input: "a.md", result: "" }],
      },
    ], t);

    const markdown = create.mock.calls[0][1];
    expect(markdown).toContain(
      `## Assistant\n일부만\n\n> ${t.error("timeout")}\n\n> ${t.toolRoundLimitAnswered(MAX_TOOL_ROUNDS)}\n\n> ${t.toolsUsedSummary(1, "read_note")}\n`,
    );
  });

  it("여러 줄인 오류도 인용 안에 둔다. 빈 줄이나 제목 줄이 대화 제목처럼 빠져나오지 않는다", async () => {
    // 서버 오류 본문은 여러 줄일 수 있다. 둘째 줄부터 인용 밖에 나오면 내보낸 노트의 구조가 깨진다.
    const create = vi.fn(async (_path: string, _data: string) => undefined);

    await exportChatToVault({ vault: { create } } as never, [
      { role: "user", content: "질문", timestamp: 1 },
      { role: "assistant", content: "답", timestamp: 2, error: "Bad request\n\n## Details\nfield" },
    ], VIEW_I18N.en);

    const markdown = create.mock.calls[0][1];
    expect(markdown).toContain("## Assistant\n답\n\n> Error: Bad request\n> \n> ## Details\n> field\n");
    expect(markdown).not.toMatch(/^## Details/m);
  });

  it("대화가 비었으면 파일을 만들지 않는다", async () => {
    const create = vi.fn();

    await exportChatToVault({ vault: { create } } as never, [], VIEW_I18N.en);

    expect(create).not.toHaveBeenCalled();
  });
});
