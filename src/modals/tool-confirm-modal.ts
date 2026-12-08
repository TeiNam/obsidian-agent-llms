// 파괴적 도구 실행 전 사용자 확인 모달 (chat-view.ts에서 분리)

import { Modal, setIcon } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import type { ViewLang } from "../chat-view-i18n";
import type { ToolChangePreview } from "../tool-change-preview";

/**
 * 파괴적 도구 실행 전 사용자에게 확인을 요청하는 모달
 */
export class ToolConfirmModal extends Modal {
  private toolName: string;
  private toolInput: Record<string, unknown>;
  private t: ViewLang;
  private resolvePromise: (approved: boolean) => void;
  private plugin: GeminiAssistantPlugin;
  private resolved = false;
  private preview: ToolChangePreview | null;

  constructor(
    app: App,
    toolName: string,
    toolInput: Record<string, unknown>,
    t: ViewLang,
    plugin: GeminiAssistantPlugin,
    resolvePromise: (approved: boolean) => void,
    preview: ToolChangePreview | null = null
  ) {
    super(app);
    this.toolName = toolName;
    this.toolInput = toolInput;
    this.t = t;
    this.plugin = plugin;
    this.resolvePromise = resolvePromise;
    this.preview = preview;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ba-tool-confirm-modal");

    // 헤더 (아이콘 + 제목)
    const header = contentEl.createDiv({ cls: "ba-tool-confirm-header" });
    const headerIcon = header.createDiv({ cls: "ba-tool-confirm-header-icon" });
    setIcon(headerIcon, "alert-triangle");
    header.createDiv({ text: this.t.toolConfirmTitle, cls: "ba-tool-confirm-title" });

    // 도구 이름 안내 메시지
    contentEl.createEl("p", {
      text: this.t.toolConfirmMessage(this.toolName),
      cls: "ba-tool-confirm-message",
    });

    // 바뀔 내용 미리보기. 계산하지 못했으면 예전처럼 아래 파라미터만 보인다.
    if (this.preview) this.renderPreview(contentEl, this.preview);

    // 파라미터 표시
    contentEl.createEl("p", {
      text: this.t.toolConfirmParams,
      cls: "ba-tool-confirm-params-label",
    });
    const paramsEl = contentEl.createEl("pre", { cls: "ba-tool-confirm-params" });
    paramsEl.setText(JSON.stringify(this.toolInput, null, 2));

    // "다음부터 묻지 않기" 체크박스
    const checkRow = contentEl.createDiv({ cls: "ba-tool-confirm-check-row" });
    const checkbox = checkRow.createEl("input", {
      type: "checkbox",
      cls: "ba-tool-confirm-checkbox",
    });
    checkbox.id = "ba-tool-confirm-dont-ask";
    checkRow.createEl("label", {
      text: this.t.toolConfirmDontAsk,
      attr: { for: "ba-tool-confirm-dont-ask" },
      cls: "ba-tool-confirm-check-label",
    });

    // 버튼 행
    const btnRow = contentEl.createDiv({ cls: "ba-tool-confirm-btn-row" });

    // 거부 버튼 (왼쪽)
    const denyBtn = btnRow.createEl("button", {
      text: this.t.toolConfirmDeny,
    });
    // 거부에는 "묻지 않기"를 적용하지 않는다. 적용하면 거부했는데도 다음 도구가 묻지 않고 실행된다.
    denyBtn.addEventListener("click", () => {
      this.resolved = true;
      this.resolvePromise(false);
      this.close();
    });

    // 실행 버튼 (오른쪽, 강조)
    const approveBtn = btnRow.createEl("button", {
      text: this.t.toolConfirmApprove,
      cls: "mod-cta",
    });
    approveBtn.addEventListener("click", () => {
      this.handleDontAsk(checkbox.checked);
      this.resolved = true;
      this.resolvePromise(true);
      this.close();
    });
  }

  private renderPreview(parent: HTMLElement, preview: ToolChangePreview): void {
    const previewEl = parent.createDiv({ cls: "ba-tool-confirm-preview" });
    previewEl.createEl("p", { text: this.t.toolPreviewLabel, cls: "ba-tool-confirm-params-label" });
    previewEl.createEl("p", { text: preview.summary, cls: "ba-tool-confirm-preview-summary" });
    if (preview.lines.length === 0) return;
    const diffEl = previewEl.createDiv({ cls: "ba-tool-confirm-diff" });
    for (const line of preview.lines) {
      diffEl.createDiv({ text: line, cls: `ba-tool-confirm-diff-line ${diffLineClass(line)}` });
    }
  }

  // "다음부터 묻지 않고 실행" 체크 후 실행하면 확인을 끄고 저장한다
  private handleDontAsk(checked: boolean): void {
    if (checked) {
      this.plugin.settings.confirmToolExecution = false;
      void this.plugin.saveSettings();
    }
  }

  onClose(): void {
    // 모달이 닫힐 때 아직 resolve되지 않았으면 거부로 처리
    if (!this.resolved) {
      this.resolvePromise(false);
    }
    this.contentEl.empty();
  }
}

/** 색만으로 구분하지 않도록 줄 앞의 "+ "/"- " 도 그대로 보여주고, 색은 클래스로 더한다. */
function diffLineClass(line: string): string {
  if (line.startsWith("+ ")) return "mod-added";
  if (line.startsWith("- ")) return "mod-removed";
  return "mod-more";
}
