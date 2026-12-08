import { describe, expect, it } from "vitest";
import { MAX_SESSIONS, upsertSession } from "./chat-sessions";
import type { ChatMessage, ChatSession } from "./types";

const question = (content: string, timestamp: number): ChatMessage => ({ role: "user", content, timestamp });
const session = (id: string, createdAt: number): ChatSession => ({
  id, title: id, createdAt, updatedAt: createdAt, messages: [question(id, createdAt)],
});

describe("upsertSession", () => {
  it("새 대화는 첫 질문을 제목으로 맨 앞에 넣고, 넘겨받은 목록은 바꾸지 않는다", () => {
    const sessions = [session("old", 1)];
    const messages = [question("새 질문", 100)];

    const next = upsertSession(sessions, messages, 200);

    expect(next.map((s) => [s.id, s.title, s.createdAt, s.updatedAt])).toEqual([
      ["session-200", "새 질문", 100, 200],
      ["old", "old", 1, 1],
    ]);
    expect(sessions).toHaveLength(1);
    expect(next[0].messages).not.toBe(messages);
  });

  it("다시 연 대화를 저장하면 새로 만들지 않고 그 세션을 갱신해 맨 앞으로 옮긴다", () => {
    // 예전에는 다시 연 대화를 새 id 로 한 번 더 저장해, 50개 상한 때문에 진짜 예전 대화가 밀려났다.
    const sessions = [session("a", 1), session("reopened", 50)];
    const continued = [question("reopened", 50), { role: "assistant" as const, content: "이어진 답", timestamp: 60 }];

    const next = upsertSession(sessions, continued, 300);

    expect(next.map((s) => s.id)).toEqual(["reopened", "a"]);
    expect(next[0].messages).toEqual(continued);
    expect(next[0].updatedAt).toBe(300);
  });

  it(`${MAX_SESSIONS}개를 넘으면 가장 뒤의 세션부터 버린다`, () => {
    const sessions = Array.from({ length: MAX_SESSIONS }, (_, i) => session(`s${i}`, i + 1));

    const next = upsertSession(sessions, [question("새 질문", 1000)], 2000);

    expect(next).toHaveLength(MAX_SESSIONS);
    expect(next[0].id).toBe("session-2000");
    expect(next.at(-1)?.id).toBe(`s${MAX_SESSIONS - 2}`);
  });
});
