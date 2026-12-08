import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import { I18N } from "../settings-tab-i18n";
import { validateJson, matchBrackets, formatJson, getDefaultTemplate } from "../json-editor-utils";
import type { JsonValidationResult, BracketMatchResult } from "../json-editor-utils";
import { forEachChatView } from "../chat-view-hooks";

// MCP 설정 편집 모달
export class McpConfigModal extends Modal {
  private plugin: GeminiAssistantPlugin;
  private onSaved: () => void;
  private textArea!: HTMLTextAreaElement;
  private statusEl!: HTMLElement;
  // 오류 표시 영역 참조
  private errorIndicatorEl!: HTMLElement;
  // 디바운스 타이머 (입력 시 300ms 지연 후 검증 실행)
  private debounceTimer: number | null = null;
  // 템플릿 삽입 버튼 참조 (input 핸들러에서 가시성 토글에 사용)
  private templateBtn!: HTMLButtonElement;

  constructor(app: App, plugin: GeminiAssistantPlugin, onSaved: () => void) {
    super(app);
    this.plugin = plugin;
    this.onSaved = onSaved;
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ba-mcp-modal");
    const t = I18N[this.plugin.settings.language] || I18N.en;

    this.setTitle(t.mcpModalTitle);

    // 설명
    contentEl.createEl("p", {
      text: t.mcpModalDesc,
      cls: "ba-mcp-desc",
    });

    // 텍스트 에디터
    this.textArea = contentEl.createEl("textarea", { cls: "ba-mcp-editor" });
    this.textArea.rows = 16;
    this.textArea.spellcheck = false;
    this.textArea.placeholder = JSON.stringify(
      {
        mcpServers: {
          "example-server": {
            command: "npx",
            args: ["-y", "@example/mcp-server"],
            disabled: false,
          },
        },
      },
      null,
      2
    );

    // 현재 설정 로드
    const config = await this.plugin.readMcpConfig();
    this.textArea.value = config;

    // Tab 키로 들여쓰기 지원
    this.textArea.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const start = this.textArea.selectionStart;
        const end = this.textArea.selectionEnd;
        this.textArea.value =
          this.textArea.value.substring(0, start) + "  " + this.textArea.value.substring(end);
        this.textArea.selectionStart = this.textArea.selectionEnd = start + 2;
      }
    });

    // 입력 시 300ms 디바운스로 JSON 검증 + 괄호 매칭 수행
    this.textArea.addEventListener("input", () => {
      // 기존 타이머가 있으면 취소
      if (this.debounceTimer) {
        window.clearTimeout(this.debounceTimer);
      }
      // 300ms 후 검증 실행
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = null;
        const text = this.textArea.value;
        // 빈 텍스트일 때 검증 건너뛰기: 오류 표시 숨김, 템플릿 버튼 표시
        if (text.trim() === "") {
          this.errorIndicatorEl.textContent = "";
          this.errorIndicatorEl.hide();
          this.textArea.classList.remove("has-error");
          this.templateBtn.show();
          return;
        }
        // 텍스트가 비어있지 않으면 템플릿 버튼 숨김
        this.templateBtn.hide();
        // JSON 검증 및 괄호 매칭 수행
        const jsonResult = validateJson(text);
        const bracketResult = matchBrackets(text);
        // 검증 결과에 따라 Error Indicator 업데이트
        this.updateErrorIndicator(jsonResult, bracketResult);
      }, 300);
    });

    // 오류 표시 영역 (textarea 하단, 초기에는 숨김)
    this.errorIndicatorEl = contentEl.createDiv({ cls: "ba-mcp-error-indicator" });
    this.errorIndicatorEl.hide();

    // 연결 상태 표시 영역
    this.statusEl = contentEl.createDiv({ cls: "ba-mcp-status" });
    this.renderStatus();

    // 버튼 행
    const btnRow = contentEl.createDiv({ cls: "ba-mcp-btn-row" });

    // 템플릿 삽입 버튼: 설정 텍스트가 비어있을 때만 표시
    this.templateBtn = btnRow.createEl("button", {
      text: t.mcpTemplateBtn,
      cls: "ba-mcp-template-btn",
    });
    // 설정 텍스트가 비어있을 때만 표시
    this.templateBtn.toggle(this.textArea.value.trim() === "");
    this.templateBtn.addEventListener("click", () => {
      this.textArea.value = getDefaultTemplate();
      // 삽입 후 즉시 검증 수행
      const jsonResult = validateJson(this.textArea.value);
      const bracketResult = matchBrackets(this.textArea.value);
      this.updateErrorIndicator(jsonResult, bracketResult);
      // 템플릿 삽입 후 버튼 숨김
      this.templateBtn.hide();
    });

    // 포맷 버튼: 클릭 시 JSON을 2칸 들여쓰기로 정렬
    const formatBtn = btnRow.createEl("button", {
      text: t.mcpFormatBtn,
      cls: "ba-mcp-format-btn",
    });
    formatBtn.addEventListener("click", () => {
      const text = this.textArea.value;
      const formatted = formatJson(text);
      // formatJson은 유효하지 않은 JSON이면 원본을 그대로 반환하므로
      // 변경이 있을 때만 textarea 업데이트
      if (formatted !== text) {
        this.textArea.value = formatted;
        // 포맷팅 후 검증 수행
        const jsonResult = validateJson(formatted);
        const bracketResult = matchBrackets(formatted);
        this.updateErrorIndicator(jsonResult, bracketResult);
      }
    });

    const saveBtn = btnRow.createEl("button", {
      text: t.mcpModalSave,
      cls: "mod-cta",
    });
    saveBtn.addEventListener("click", () => {
      void this.handleSave();
    });

    const cancelBtn = btnRow.createEl("button", { text: t.mcpModalCancel });
    cancelBtn.addEventListener("click", () => this.close());
  }

  private async handleSave(): Promise<void> {
    const configText = this.textArea.value.trim();
    const t = I18N[this.plugin.settings.language] || I18N.en;

    try {
      const { parseMcpConfig } = await import("../mcp-client");
      parseMcpConfig(configText, this.plugin.settings.language);
    } catch (error) {
      new Notice(
        error instanceof SyntaxError
          ? t.mcpModalJsonError
          : t.mcpModalConfigError((error as Error).message)
      );
      return;
    }

    // 저장 전 자동 포맷팅 적용 (2칸 들여쓰기)
    const formattedText = formatJson(configText);
    this.textArea.value = formattedText;

    let result: Awaited<ReturnType<GeminiAssistantPlugin["loadMcpConfig"]>>;
    try {
      await this.plugin.saveMcpConfig(formattedText);
      new Notice(t.mcpModalSaving);
      result = await this.plugin.loadMcpConfig();
    } catch (error) {
      new Notice(t.mcpModalConfigError((error as Error).message));
      return;
    }
    if (result.connected.length > 0) {
      new Notice(t.mcpModalConnected(result.connected.join(", ")));
    }
    if (result.failed.length > 0) {
      new Notice(t.mcpModalFailed(result.failed.join(", ")));
    }
    if (result.connected.length === 0 && result.failed.length === 0) {
      new Notice(t.mcpModalNoServers);
    }

    // 연결 상태 갱신 (모달 닫지 않음)
    this.renderStatus();
    this.onSaved();

    // 채팅 뷰의 MCP 인디케이터도 갱신
    forEachChatView(this.app, (view) => view.updateMcpIndicator?.());
  }

  /**
   * 검증 결과에 따라 오류 표시 영역과 textarea 스타일을 업데이트한다.
   * 오류 시: 메시지 + 줄/열 번호 표시, textarea에 .has-error 클래스 추가
   * 정상 시: 오류 영역 숨김, .has-error 클래스 제거
   */
  private updateErrorIndicator(jsonResult: JsonValidationResult, bracketResult: BracketMatchResult): void {
    const t = I18N[this.plugin.settings.language] || I18N.en;

    // 괄호 오류가 있으면 괄호 오류 메시지 우선 표시
    if (!bracketResult.balanced && bracketResult.errors.length > 0) {
      const firstErr = bracketResult.errors[0];
      this.errorIndicatorEl.textContent = t.mcpBracketError(firstErr.char, firstErr.line, firstErr.column);
      this.errorIndicatorEl.show();
      this.textArea.classList.add("has-error");
      return;
    }

    // JSON 검증 오류가 있으면 JSON 오류 메시지 표시
    if (!jsonResult.valid && jsonResult.error) {
      const { line, column, message } = jsonResult.error;
      this.errorIndicatorEl.textContent = t.mcpJsonErrorAt(line, column, message);
      this.errorIndicatorEl.show();
      this.textArea.classList.add("has-error");
      return;
    }

    // 정상: 오류 영역 숨기고 오류 스타일 제거
    this.errorIndicatorEl.textContent = "";
    this.errorIndicatorEl.hide();
    this.textArea.classList.remove("has-error");
  }

  // 연결 상태 렌더링
  private renderStatus(): void {
    this.statusEl.empty();
    const t = I18N[this.plugin.settings.language] || I18N.en;
    const mcpStatus = this.plugin.mcpManager?.getStatus() ?? [];

    if (mcpStatus.length === 0) {
      this.statusEl.createDiv({ text: t.mcpStatusNone, cls: "ba-mcp-status-item" });
      return;
    }

    this.statusEl.createDiv({ text: t.mcpStatusTitle, cls: "ba-mcp-status-title" });
    for (const s of mcpStatus) {
      const item = this.statusEl.createDiv({ cls: "ba-mcp-status-item" });
      if (s.connected) {
        item.setText(`🟢 ${t.mcpModalTools(s.name, s.toolCount)}`);
      } else {
        item.setText(`🔴 ${t.mcpStatusDisconnected(s.name)}`);
      }
    }
  }

  onClose(): void {
    // 디바운스 타이머 정리
    if (this.debounceTimer) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.contentEl.empty();
  }
}
