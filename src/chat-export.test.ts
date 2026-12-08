import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("대화가 비었으면 파일을 만들지 않는다", async () => {
    const create = vi.fn();

    await exportChatToVault({ vault: { create } } as never, [], VIEW_I18N.en);

    expect(create).not.toHaveBeenCalled();
  });
});
