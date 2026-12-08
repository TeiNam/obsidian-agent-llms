// 대화 세션 목록 갱신 — 같은 대화는 덮어쓰고, 새 대화는 맨 앞에 넣는다

import type { ChatMessage, ChatSession } from "./types";

/** 보관하는 세션 수. 넘으면 가장 오래 손대지 않은 세션부터 버린다. */
export const MAX_SESSIONS = 50;
/** 세션 제목으로 쓰는 첫 질문의 최대 글자 수 */
const TITLE_MAX_CHARS = 50;

/**
 * 현재 대화를 넣은 새 세션 목록을 돌려준다. 넘겨받은 목록과 메시지는 바꾸지 않는다.
 *
 * 같은 대화(첫 메시지 시각이 같다)는 새 세션을 만들지 않고 그 세션을 갱신해 맨 앞으로 옮긴다.
 * 예전에는 다시 연 대화를 새 id 로 한 번 더 저장해, 상한 때문에 진짜 예전 대화가 밀려났다.
 * 첫 메시지 시각은 대화와 함께 저장되므로 재시작한 뒤나 다른 기기에서도 같은 대화를 알아본다.
 */
export function upsertSession(
  sessions: readonly ChatSession[],
  messages: readonly ChatMessage[],
  now: number,
): ChatSession[] {
  const firstTimestamp = messages[0]?.timestamp;
  const existing = firstTimestamp ? sessions.find((s) => s.createdAt === firstTimestamp) : undefined;
  const session: ChatSession = {
    id: existing?.id ?? `session-${now}`,
    title: sessionTitle(messages),
    createdAt: firstTimestamp || now,
    updatedAt: now,
    messages: [...messages],
  };
  return [session, ...sessions.filter((s) => s !== existing)].slice(0, MAX_SESSIONS);
}

function sessionTitle(messages: readonly ChatMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  if (!first) return "Untitled";
  return first.content.length > TITLE_MAX_CHARS ? `${first.content.slice(0, TITLE_MAX_CHARS)}...` : first.content;
}
