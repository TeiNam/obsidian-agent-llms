// 대화 영역에 그리는 것들 — 사용자 말풍선, 어시스턴트 라벨, 재생성 버튼, 도구 한도 알림, 환영 문구, 지어낸 인용 경고

import { Notice, setIcon } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ChatMessage } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { BRANDING } from "./branding";
import { MAX_TOOL_ROUNDS, type AgentLoopEnd } from "./agent-loop";
import { voidAsync } from "./async-utils";
import {
  citationMatchesPath,
  extractCitations,
  findUnresolvedCitations,
  buildHeadingIndex,
} from "./citation-check";

// 어시스턴트 메시지 상단에 아이콘 + 이름 라벨을 추가하는 헬퍼
export function addAssistantLabel(msgEl: HTMLElement): void {
  const labelEl = msgEl.createDiv({ cls: "ba-assistant-label" });
  const iconEl = labelEl.createDiv({ cls: "ba-assistant-label-icon" });
  setIcon(iconEl, BRANDING.icon.id);
  labelEl.createSpan({ cls: "ba-assistant-label-name", text: BRANDING.displayName });
}

/**
 * 재생성 버튼을 붙일 메시지의 인덱스. 없으면 -1.
 *
 * **마지막 메시지가 어시스턴트일 때만** 준다. `prepareRegeneration`은 배열의 마지막
 * 역할이 assistant일 때만 동작하므로, 사용자 메시지로 끝난 세션에서 앞선 어시스턴트
 * 메시지에 버튼을 붙이면 눌러도 아무 일이 없다.
 */
export function lastAssistantIndex(messages: readonly { role: string }[]): number {
  const last = messages.length - 1;
  return last >= 0 && messages[last].role === "assistant" ? last : -1;
}

/** 응답 아래 재생성 버튼 (REQ-8). 생성 중에 눌렀는지는 onClick 쪽에서 본다. */
export function addRegenerateButton(footer: HTMLElement, t: ViewLang, onClick: () => void): void {
  const regenBtn = footer.createEl("button", {
    cls: "ba-regenerate-btn",
    attr: { "aria-label": t.regenerate },
  });
  setIcon(regenBtn, "refresh-cw");
  regenBtn.createSpan({ text: t.regenerate });
  regenBtn.addEventListener("click", onClick);
}

/** 답 끝에 붙이는 안내 한 줄. isError 면 오류 상자, 아니면 안내 상자로 그린다. */
export interface AnswerNotice {
  text: string;
  isError: boolean;
}

/**
 * 답이 끝난 이유를 알릴 문구. 알릴 것이 없으면 null 이다.
 * Ollama 문맥이 너무 작았으면(ollamaSmallContext) 문맥 한도 안내는 내지 않는다. 지시문과 도구 설명만으로 넘친 것이라
 * "범위를 좁혀 다시 물으라"는 틀린 처방이고, 원인은 문맥 경고(ollamaContextTooSmall)가 알린다.
 */
export function loopLimitNotice(end: AgentLoopEnd, t: ViewLang, ollamaSmallContext: number | null = null): AnswerNotice | null {
  if (ollamaSmallContext !== null && (end === "context-limit" || end === "context-limit-answered")) return null;
  // 한도에서 모은 근거로 답을 썼다. 오류가 아니라 "근거가 덜 모였을 수 있다"는 안내다.
  if (end === "round-limit-answered") return { text: t.toolRoundLimitAnswered(MAX_TOOL_ROUNDS), isError: false };
  if (end === "tool-failures-answered") return { text: t.toolFailuresAnswered, isError: false };
  if (end === "context-limit-answered") return { text: t.contextLimitAnswered, isError: false };
  // 도구 실패 한도 뒤 마지막 호출에서도 답을 마치지 못했다.
  if (end === "tool-failures") return { text: t.toolConsecutiveFailures, isError: true };
  // 라운드 한도 뒤 마지막 호출에서도 답을 마치지 못했다(빈 답·도구 호출·호출 실패).
  if (end === "round-limit") return { text: t.toolRoundLimit(MAX_TOOL_ROUNDS), isError: true };
  if (end === "truncated") return { text: t.answerTruncated, isError: true };
  // 도구 결과가 이 답의 문맥 예산을 넘었고, 마지막 호출에서도 답을 마치지 못했다.
  if (end === "context-limit") return { text: t.contextLimit, isError: true };
  return null;
}

export function renderAnswerNotice(contentEl: HTMLElement, notice: AnswerNotice): void {
  contentEl.createDiv({ cls: notice.isError ? "ba-error" : "ba-citation-warning", text: notice.text });
}

/**
 * 도구 한도에 걸려 끝났으면 알린다. 알리지 않으면 작업이 중간에 멈췄는지 알 수 없다.
 *
 * @returns 알림을 붙였으면 true (스크롤은 부르는 쪽이 한다)
 */
export function renderLoopLimit(
  contentEl: HTMLElement,
  end: AgentLoopEnd,
  t: ViewLang,
  ollamaSmallContext: number | null = null
): boolean {
  const notice = loopLimitNotice(end, t, ollamaSmallContext);
  if (notice === null) return false;
  renderAnswerNotice(contentEl, notice);
  return true;
}

/**
 * 저장된 답 끝의 안내를 오류 → Ollama 문맥 경고 → 한도 순서로 만든다. 다시 연 대화와 내보내기가 같이 쓴다.
 * 세션 파일은 손으로 고칠 수 있어 오류는 글일 때만, 문맥 길이는 감지처럼 양의 정수일 때만 쓴다.
 */
export function storedAnswerNotices(message: ChatMessage, t: ViewLang): AnswerNotice[] {
  const notices: AnswerNotice[] = [];
  if (typeof message.error === "string") notices.push({ text: t.error(message.error), isError: true });
  const raw = message.ollamaSmallContext;
  const smallContext = typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  if (smallContext !== null) notices.push({ text: t.ollamaContextTooSmall(smallContext), isError: false });
  const limit = message.end === undefined ? null : loopLimitNotice(message.end, t, smallContext);
  if (limit !== null) notices.push(limit);
  return notices;
}

// 사용자 메시지 말풍선과 복사 버튼
export function renderUserMessage(messagesEl: HTMLElement, msg: ChatMessage, t: ViewLang): void {
  const msgEl = messagesEl.createDiv({ cls: "ba-message ba-message-user" });
  const contentEl = msgEl.createDiv({ cls: "ba-message-content" });
  contentEl.setText(msg.content);

  // 복사/편집 액션
  const actions = msgEl.createDiv({ cls: "ba-user-msg-actions" });
  const copyBtn = actions.createSpan({ attr: { "aria-label": t.copy } });
  setIcon(copyBtn, "copy");
  copyBtn.addEventListener("click", voidAsync(async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      copyBtn.empty();
      copyBtn.setText("✓");
      window.setTimeout(() => {
        copyBtn.empty();
        setIcon(copyBtn, "copy");
      }, 1500);
    } catch {
      new Notice(t.copyFailed);
    }
  }));
}

// 대화가 비었을 때의 인사말과 색인 안내
export function renderWelcome(
  messagesEl: HTMLElement,
  plugin: Pick<GeminiAssistantPlugin, "settings" | "indexer">,
  t: ViewLang,
): void {
  const welcome = messagesEl.createDiv({ cls: "ba-welcome" });
  const greeting = plugin.settings.welcomeGreeting || t.defaultGreeting;
  welcome.createDiv({ cls: "ba-welcome-greeting", text: greeting });

  const info = welcome.createDiv({ cls: "ba-welcome-info" });
  const indexCount = plugin.indexer?.size ?? 0;
  info.setText(
    indexCount > 0
      ? t.indexedNotes(indexCount)
      : t.indexHint
  );
}

/**
 * 응답이 인용한 노트 경로 중 볼트에서 찾을 수 없는 것을 경고로 덧붙인다.
 *
 * 시스템 프롬프트가 근거 경로를 밝히라고 지시하므로 모델은 경로를 쓴다. 그런데 그
 * 경로가 실재하는지는 아무도 확인하지 않았다 — 지어낸 인용을 잡지 못하면 사용자는
 * 클릭해봐야 알고, 그때까지 답변을 근거 있는 것으로 믿는다.
 *
 * 볼트에 노트가 하나도 없으면 경고하지 않는다. 실패는 삼킨다 — 검증이
 * 응답 표시를 막아선 안 된다.
 */
export function appendCitationWarning(app: App, container: HTMLElement, text: string, t: ViewLang): void {
  try {
    if (!text) return;

    const citations = extractCitations(text);
    if (citations.length === 0) return;

    // 존재 판정은 볼트에서 직접 한다. 인덱스 스냅샷을 쓰면 플러그인이 꺼져 있는 동안
    // 만든 노트가 "없는 노트"로 경고되고, 인덱싱 전에는 모든 인용이 경고 대상이 된다.
    //
    // 마크다운만이 아니라 **볼트 전체 파일**과 대조한다. 모델이 `[[Images/chart.png]]`
    // 처럼 첨부를 근거로 링크하면, 마크다운 목록에는 그 파일이 없어 실재하는데도 항상
    // 경고가 붙는다.
    const paths = app.vault.getFiles().map((f) => f.path);
    // 헤딩은 마크다운에만 있다.
    const files = app.vault.getMarkdownFiles();

    // 앵커 검증도 metadataCache가 출처다. 인덱스 청크의 heading은 청크 하나를 대표하는
    // 헤딩 한 개일 뿐이어서, `# A ... ## B`가 한 청크에 들어간 노트는 B를 인용하면
    // 없는 절이라고 잘못 경고한다.
    //
    // 인용된 노트만 훑는다. 응답 한 건마다 볼트 전체에 getFileCache를 돌리면 수천 개
    // 볼트에서 메시지마다 수천 번 조회가 된다 — 인용은 보통 한 자리 수다.
    // 인용 대상과 **같은 규칙으로** 파일을 고른다. 존재 판정은 경로 접미사를 인정하는데
    // (옵시디언이 그렇게 해석한다) 여기서 정확 일치만 보면 접미사로 맞은 노트가 헤딩
    // 인덱스에 빠지고, 앵커 검증이 "헤딩 정보 없음 → 통과"로 지어낸 절을 놓친다.
    const citedTargets = citations.map((c) => c.target.toLowerCase());
    const headings = buildHeadingIndex(
      files
        .filter((f) => citedTargets.some((target) => citationMatchesPath(target, f.path)))
        .map((f) => [
          f.path,
          (app.metadataCache.getFileCache(f)?.headings ?? []).map((h) => h.heading),
        ])
    );

    const unresolved = findUnresolvedCitations(citations, paths, headings);
    if (unresolved.length === 0) return;

    const box = container.createDiv({ cls: "ba-citation-warning" });
    const icon = box.createDiv({ cls: "ba-citation-warning-icon" });
    setIcon(icon, "alert-triangle");
    // 앵커가 있으면 함께 보여준다 — "노트는 있는데 그 절이 없다"를 구분해야
    // 사용자가 무엇을 확인할지 안다.
    const labels = unresolved.map((c) => (c.anchor ? `${c.target}#${c.anchor}` : c.target));
    box.createSpan({ text: t.citationsUnresolved(labels.join(", ")) });
  } catch (e) {
    console.error("인용 검증 실패:", e);
  }
}
