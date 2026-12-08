// 볼트 인덱싱 진행 표시 — 대화 영역에 진행 막대를 그리고, 끝나면 결과와 접을 수 있는 실패 목록을 남긴다

import { setIcon } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ViewLang } from "./chat-view-i18n";
import { BRANDING } from "./branding";

/** 볼트를 인덱싱하며 진행률을 보인다. 이미 인덱싱 중이면 아무것도 하지 않는다. */
export async function indexVaultWithProgress(
  messagesEl: HTMLElement,
  plugin: Pick<GeminiAssistantPlugin, "indexer" | "runVaultIndex">,
  t: ViewLang,
  scrollToBottom: () => void,
): Promise<void> {
  if (!plugin.indexer || plugin.indexer.isIndexing) return;

  const welcome = messagesEl.querySelector(".ba-welcome");
  if (welcome) welcome.remove();

  const progressEl = messagesEl.createDiv({ cls: "ba-index-progress" });
  const progressLabel = progressEl.createDiv({ cls: "ba-index-label" });
  const labelIcon = progressLabel.createSpan({ cls: "ba-index-label-icon" });
  setIcon(labelIcon, BRANDING.icon.id);
  const labelText = progressLabel.createSpan({ text: t.checkingChanges });
  // 색인이 시작되기 전(작업량 어림·확인 창)의 멈춤은 받아들여지지 않는다. 그때는 잠그지 않아 다시 누를 수 있다.
  const stopButton = progressLabel.createEl("button", { cls: "ba-index-stop", text: t.stopIndexing });
  stopButton.addEventListener("click", () => {
    if (!plugin.indexer.cancelIndexVault()) return;
    stopButton.disabled = true;
    stopButton.setText(t.stoppingIndexing);
  });
  const progressBarOuter = progressEl.createDiv({ cls: "ba-progress-bar-outer" });
  const progressBarInner = progressBarOuter.createDiv({ cls: "ba-progress-bar-inner" });
  const progressDetail = progressEl.createDiv({ cls: "ba-index-detail" });

  scrollToBottom();

  const result = await plugin.runVaultIndex((current: number, total: number) => {
    const pct = Math.round((current / total) * 100);
    progressBarInner.style.width = `${pct}%`;
    labelText.setText(t.indexing(pct));
    progressDetail.setText(t.filesProgress(current, total));
    scrollToBottom();
  });

  stopButton.remove();

  // 결과에 따라 메시지 분기
  if (result.isCancelled) {
    // 멈췄으면 남은 노트는 다음 색인이 이어 받는다. 진행 막대는 멈춘 자리에 둔다.
    labelText.setText(t.indexStoppedLabel);
    const parts: string[] = [];
    if (result.processed > 0) parts.push(t.updated(result.processed));
    if (result.errors.length > 0) parts.push(t.failed(result.errors.length));
    parts.push(t.resumeHint);
    progressDetail.setText(parts.join(" · "));
  } else if (result.processed === 0 && result.errors.length === 0) {
    // 변경 파일 없음
    labelText.setText(t.allUpToDate);
    progressDetail.setText(t.totalIndexed(plugin.indexer.size));
    progressBarInner.addClass("ba-progress-done");
  } else {
    // 변경 파일 처리됨
    labelText.setText(t.indexDone);
    const parts: string[] = [];
    if (result.processed > 0) parts.push(t.updated(result.processed));
    if (result.errors.length > 0) parts.push(t.failed(result.errors.length));
    parts.push(t.totalIndexedShort(plugin.indexer.size));
    progressDetail.setText(parts.join(" · "));
    progressBarInner.addClass("ba-progress-done");
  }

  // 실패한 파일이 있으면 접을 수 있는 상세 목록 표시
  if (result && result.errors.length > 0) {
    const failSection = progressEl.createDiv({ cls: "ba-index-failures" });

    const failHeader = failSection.createDiv({ cls: "ba-fail-header" });
    const toggleIcon = failHeader.createSpan({ cls: "ba-fail-toggle-icon", text: "▶" });
    failHeader.createSpan({
      cls: "ba-fail-header-text",
      text: t.failHeader(result.errors.length),
    });

    const failList = failSection.createDiv({ cls: "ba-fail-list collapsed" });

    for (const failure of result.errors) {
      const item = failList.createDiv({ cls: "ba-fail-item" });
      item.createSpan({ cls: "ba-fail-path", text: failure.path });
      item.createSpan({ cls: "ba-fail-reason", text: failure.reason });
    }

    failHeader.addEventListener("click", () => {
      const isCollapsed = failList.hasClass("collapsed");
      if (isCollapsed) {
        failList.removeClass("collapsed");
        toggleIcon.setText("▼");
      } else {
        failList.addClass("collapsed");
        toggleIcon.setText("▶");
      }
      scrollToBottom();
    });
  }
}
