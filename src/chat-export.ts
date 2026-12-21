// 대화 내보내기 — 현재 대화를 마크다운 파일로 볼트 루트에 저장한다

import { Notice } from "obsidian";
import type { App } from "obsidian";
import type { ChatMessage } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { toolSummaryLine } from "./chat-memory";
import { storedAnswerNotices } from "./chat-message-render";

// 현재 대화를 마크다운 파일로 내보내기
export async function exportChatToVault(app: App, messages: readonly ChatMessage[], t: ViewLang): Promise<void> {
  // 내보낼 메시지가 없으면 알림
  if (messages.length === 0) {
    new Notice(t.exportEmpty);
    return;
  }

  // 메시지를 마크다운 포맷으로 변환
  const lines: string[] = [];
  for (const msg of messages) {
    const role = msg.role === "user" ? "User" : "Assistant";
    // 다시 연 대화처럼 오류·한도 안내 뒤에 쓴 도구를 한 줄로 적는다. 결과 발췌는 모델용이라 넣지 않는다.
    // 여러 줄인 오류(서버 오류 본문 등)도 줄마다 > 를 붙여 인용 안에 둔다.
    const notices = storedAnswerNotices(msg, t).map((notice) => `\n\n> ${notice.text.replace(/\n/g, "\n> ")}`).join("");
    const tools = toolSummaryLine(msg.toolCalls, t);
    lines.push(`## ${role}\n${msg.content}${notices}${tools ? `\n\n> ${tools}` : ""}\n\n---\n`);
  }
  const markdown = lines.join("\n");

  // 파일명 생성: Chat Export YYYY-MM-DD HH-mm.md
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fileName = `Chat Export ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}.md`;

  // 볼트 루트에 저장
  try {
    await app.vault.create(fileName, markdown);
    new Notice(t.exportSuccess(fileName));
  } catch (e) {
    // 동일 파일명이 이미 존재하는 경우 등 에러 처리
    new Notice(t.error(String(e)));
  }
}
