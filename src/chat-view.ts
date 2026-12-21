import { Component, ItemView, WorkspaceLeaf, MarkdownView, TFile, Notice } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ChatMessage, ConverseMessage, ContentBlockToolUse, ChatSession } from "./types";
import { chatTools } from "./tool-definitions";
import { BRANDING } from "./branding";
import { runAgentLoop, type AgentLoopEnd, type AgentLoopResult } from "./agent-loop";
import { createStreamRenderer } from "./chat-stream-renderer";
import { renderUntrustedMarkdown } from "./untrusted-markdown";
import { prepareRegeneration } from "./regenerate-helper";
import { isAllowedTextExtension } from "./file-extension-utils";
import { WebClipperModal } from "./web-clipper";
import { VIEW_I18N, type ViewLang } from "./chat-view-i18n";
import { SessionListModal } from "./modals/session-list-modal";
import { FileSearchModal } from "./modals/file-search-modal";
import { parseEffortCommand } from "./effort-command";
import { voidAsync } from "./async-utils";
import { createChatHeader, createInputArea } from "./chat-layout";
import { estimateContextTokens, renderContextRing } from "./context-ring";
import {
  backendHasNativeWebSearch,
  buildContextPrefix,
  buildConverseMessages,
  chatReadLimits,
  chatTokenBudget,
  getModelContextWindow,
  hasWebSearchMcp,
  smallOllamaContext,
  trimMessages,
  type SentRequest,
} from "./chat-request";
import { executeAndRenderTool } from "./chat-tool-call";
import { getErrorMessage } from "./error-utils";
import {
  addAssistantLabel,
  addRegenerateButton,
  appendCitationWarning,
  lastAssistantIndex,
  renderAnswerNotice,
  renderLoopLimit,
  renderUserMessage,
  renderWelcome,
  storedAnswerNotices,
} from "./chat-message-render";
import { openLocalFilePicker, readLocalAttachment, registerFileDrop, renderFileChips } from "./chat-attachments";
import { ChatModelBar, runEffortCommand } from "./chat-model-picker";
import { indexVaultWithProgress } from "./chat-index-progress";
import { activeNotePath, generateTagsForActiveNote } from "./chat-active-note";
import { exportChatToVault } from "./chat-export";
import { assistantRecord, toolSummaryLine, userRecord, type AnswerOutcome } from "./chat-memory";

export const VIEW_TYPE = BRANDING.viewType;

// Claudian 스타일 사이드바 채팅 뷰
export class ChatView extends ItemView {
  private plugin: GeminiAssistantPlugin;
  private messages: ChatMessage[] = [];

  // DOM 요소 (onOpen()에서 초기화)
  private viewContainerEl!: HTMLElement;
  private messagesEl!: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLElement;
  private stopBtn!: HTMLElement;
  private contextRow!: HTMLElement;
  private fileChipContainer!: HTMLElement;
  private isGenerating = false;
  private abortController: AbortController | null = null;

  // 첨부된 파일 컨텍스트
  private attachedFiles: Map<string, string> = new Map(); // path → content (텍스트 파일)
  private attachedBinaryFiles: Map<string, ArrayBuffer> = new Map(); // path → binary data
  private manuallyAttachedPaths: Set<string> = new Set(); // 수동 첨부 경로 (문서 이동 시 유지)
  private autoAttachedPath: string | null = null; // 자동 첨부 경로 (문서 이동 시 교체)
  private autoAttachVersion = 0;
  private uiEvents!: Component;

  // 하단 바 — 모델 선택 + MCP 상태 (chat-model-picker.ts). 모델 목록 캐시는 뷰를 다시 그려도 남는다.
  private modelBar: ChatModelBar;

  // 컨텍스트 사용량 링
  private contextRingEl: SVGCircleElement | null = null;
  private contextLabelEl: HTMLElement | null = null;

  // 웹 서치 토글
  private webSearchEnabled = false;
  private webSearchBtn: HTMLElement | null = null;

  // persistHistory 중복 호출 방지 가드 (B2 race condition 수정)
  private persistPending = false;

  constructor(leaf: WorkspaceLeaf, plugin: GeminiAssistantPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.modelBar = new ChatModelBar(plugin, () => this.t, () => this.containerEl.doc);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return BRANDING.displayName;
  }

  getIcon(): string {
    return BRANDING.icon.id;
  }

  // 현재 언어에 맞는 I18N 레이블 반환
  private get t(): ViewLang {
    return VIEW_I18N[this.plugin.settings.language] || VIEW_I18N.en;
  }

  async onOpen(): Promise<void> {
        if (this.uiEvents) this.removeChild(this.uiEvents);
        this.uiEvents = this.addChild(new Component());

        const container = this.contentEl ?? (this.containerEl.children[1] as HTMLElement);
        if (!container) return;

        this.viewContainerEl = container;
        this.viewContainerEl.empty();
        this.viewContainerEl.addClass("ba-container");

        // 헤더
        this.buildHeader();

        // 메시지 영역
        const messagesWrapper = this.viewContainerEl.createDiv({ cls: "ba-messages-wrapper" });
        this.messagesEl = messagesWrapper.createDiv({ cls: "ba-messages" });

        // 채팅 폰트 크기 적용
        this.applyFontSize();

        // 입력 영역
        await this.buildInputArea();

        // 저장된 대화 히스토리 복원
        await this.restoreChatHistory();

        // 컨텍스트 링 초기화
        this.updateContextRing();

        // 모델 목록 백그라운드 프리로드 (라벨에 올바른 모델명 표시)
        void this.modelBar.preloadModels();
      }

  // ============================================
  // UI 빌드
  // ============================================

  private buildHeader(): void {
    createChatHeader(this.viewContainerEl, this.t, this.uiEvents, {
      onIndexVault: () => this.handleIndexVault(),
      onNewChat: () => this.startNewChat(),
      onExportChat: () => this.exportChat(),
      onShowHistory: () => this.showSessionList(),
    });
  }

  private async buildInputArea(): Promise<void> {
    const area = createInputArea(this.viewContainerEl, this.t, this.uiEvents, {
      onGenerateTags: () => this.generateTags(),
      onWebClip: () => this.openWebClipper(),
      onAttachNote: () => this.attachCurrentNote(),
      onSearchFile: () => this.openFileSearchModal(),
      onAttachFile: () => this.openBinaryFileAttach(),
      onToggleWebSearch: () => this.toggleWebSearch(),
      onSend: () => this.handleSend(),
      onStop: () => this.handleStop(),
      onInput: () => this.updateContextRing(),
    });
    this.contextRow = area.contextRow;
    this.fileChipContainer = area.fileChipContainer;
    this.inputEl = area.inputEl;
    this.webSearchBtn = area.webSearchBtn;
    this.contextRingEl = area.contextRing.progressEl;
    this.contextLabelEl = area.contextRing.labelEl;
    this.sendBtn = area.sendBtn;
    this.stopBtn = area.stopBtn;

    // Escape로 스트리밍 중지
    this.uiEvents.registerDomEvent(this.containerEl, "keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape" && this.isGenerating) {
        e.preventDefault();
        this.handleStop();
      }
    });

    // 파일 열기 이벤트 → 자동 첨부
    this.uiEvents.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (file && this.plugin.settings.autoAttachActiveNote) {
          void this.autoAttachFile(file.path);
        }
      })
    );

    // 탭 전환(active-leaf-change) 이벤트 → 자동 첨부
    // file-open은 새로 열 때만 발생하므로, 이미 열린 탭 클릭 시에도 감지
    this.uiEvents.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        if (!this.plugin.settings.autoAttachActiveNote) return;
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeView?.file) {
          void this.autoAttachFile(activeView.file.path);
        }
      })
    );

    // 초기 로드 시 현재 열린 파일 첨부 (await로 파일 내용 로드 완료 보장)
    if (this.plugin.settings.autoAttachActiveNote) {
      const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (activeView?.file) {
        await this.autoAttachFile(activeView.file.path);
      }
    }

    // 드래그 앤 드롭·클립보드 붙여넣기 파일 첨부
    registerFileDrop(this.uiEvents, area.inputWrapper, this.inputEl, (file) => this.addLocalFile(file));

    // 하단 바 (모델 선택 + MCP 상태)
    this.modelBar.mount(area.inputContainer, this.uiEvents);

    // 입력창에도 폰트 크기 적용
    this.applyFontSize();
  }

  // ============================================
  // 환영 메시지
  // ============================================

  private renderWelcome(): void {
    renderWelcome(this.messagesEl, this.plugin, this.t);
  }

  // ============================================
  // 메시지 전송
  // ============================================

  private async handleSend(): Promise<void> {
    const text = this.inputEl.value.trim();
    if (!text) return;

    // /effort는 로컬 명령 — AI에 보내지 않고 기록에도 남기지 않으므로 생성 중에도 받는다.
    const effortArg = parseEffortCommand(text);
    if (effortArg !== null) {
      this.inputEl.value = "";
      await this.handleEffortCommand(effortArg);
      return;
    }
    if (this.isGenerating) return;

    this.inputEl.value = "";
    this.inputEl.setCssStyles({ height: "" });

    // 환영 메시지 제거
    const welcome = this.messagesEl.querySelector(".ba-welcome");
    if (welcome) welcome.remove();

    // 사용자 메시지 렌더링. 붙인 파일은 경로만 남긴다 — 다음 턴에도 모델이 무엇을 붙였는지 안다(chat-memory.ts).
    const userMsg = userRecord(text, Date.now(), this.attachedFiles, this.attachedBinaryFiles);
    this.messages.push(userMsg);
    this.renderUserMessage(userMsg);
    // 질문은 보낸 즉시 저장한다. 응답이 끝날 때만 저장하면 오류가 났을 때 질문까지 사라진다.
    this.persistHistory();

    // AI 응답 생성 (첨부 노트 컨텍스트는 API 호출용 복사본에만 붙는다)
    await this.generateResponse();
  }

  private handleStop(): void {
    // 컨트롤러를 비우지 않는다. 진행 중인 응답이 같은 신호로 중단을 확인하고, 끝날 때 스스로 비운다.
    this.abortController?.abort();
  }

  // 어시스턴트 메시지 상단에 아이콘 + 이름 라벨을 추가하는 헬퍼
  private addAssistantLabel(msgEl: HTMLElement): void {
    addAssistantLabel(msgEl);
  }

  /**
   * 저장된 어시스턴트 메시지 하나를 그린다.
   *
   * 세션 불러오기와 사이드바 복원이 같은 것을 각자 그리다가 갈라졌다 — 한쪽은 라벨과
   * 재생성 버튼이 없고, 한쪽은 인용 검증이 없었다. 두 경로가 이 함수를 함께 쓴다.
   *
   * @param showRegenerate 마지막 어시스턴트 메시지에만 true. 중간 메시지에 붙이면
   *   어느 것을 다시 만드는지 모호해진다.
   */
  private async renderStoredAssistantMessage(message: ChatMessage, showRegenerate: boolean): Promise<void> {
    const msgEl = this.messagesEl.createDiv({ cls: "ba-message ba-message-assistant" });
    this.addAssistantLabel(msgEl);
    const contentEl = msgEl.createDiv({ cls: "ba-message-content" });
    await renderUntrustedMarkdown(this.app, message.content, contentEl, this);
    // 답할 때 보인 오류·한도 안내도 다시 그린다(내보내기와 같은 문구·순서).
    for (const notice of storedAnswerNotices(message, this.t)) renderAnswerNotice(contentEl, notice);
    // 도구 진행 상자는 저장하지 않는다. 무엇을 썼는지 한 줄만 남긴다.
    const tools = toolSummaryLine(message.toolCalls, this.t);
    if (tools) msgEl.createDiv({ cls: "ba-tool-summary-line", text: tools });

    // 경고는 저장되지 않으므로 복원할 때 다시 검증한다. 그러지 않으면 같은 허위 인용이
    // 아무 표시 없이 근거처럼 보인다.
    this.appendCitationWarning(msgEl, message.content);

    if (!showRegenerate) return;

    const footer = msgEl.createDiv({ cls: "ba-response-footer" });
    addRegenerateButton(footer, this.t, () => {
      if (!this.isGenerating) void this.regenerateLastResponse();
    });
  }

  // ============================================
  // 응답 생성 (도구 사용 루프 포함)
  // ============================================

  private async generateResponse(): Promise<void> {
      this.setGenerating(true);
      // 이 응답의 중지 신호. 중지 여부는 이 컨트롤러로만 판단한다.
      const controller = new AbortController();
      this.abortController = controller;
      const startTime = Date.now();
      const conversation = this.messages;

      // 어시스턴트 메시지 컨테이너
      const msgEl = this.messagesEl.createDiv({ cls: "ba-message ba-message-assistant" });
      this.addAssistantLabel(msgEl);
      const contentEl = msgEl.createDiv({ cls: "ba-message-content" });
      contentEl.createSpan({ cls: "ba-thinking", text: this.t.thinking });
      this.scrollToBottom();

      const stream = createStreamRenderer(this.app, this, contentEl, () => this.scrollToBottom());
      const sent = this.captureRequest();
      try {
        // Ollama 는 서버가 이 모델을 띄운 문맥 길이를 먼저 읽는다. 대화 자르기와 읽기 한도가 이 값을 쓴다.
        await this.plugin.aiClient.refreshContextWindow?.(controller.signal);
        const converseMessages = this.buildConverseMessages(sent);
        // 옵시디언 내장 도구 + MCP 도구 합치기
        const allTools = [...chatTools(this.plugin.settings.secondBrain.enabled), ...(this.plugin.mcpManager?.getAllTools() ?? [])];
        // 오래된 메시지부터 덜어, 이번 답의 도구 결과가 들어갈 자리를 남긴다(chat-request.ts).
        trimMessages(converseMessages, allTools, this.plugin.settings);
        const contextBudgetTokens = chatTokenBudget(this.plugin.settings, allTools);
        const smallContext = smallOllamaContext(this.plugin.settings, contextBudgetTokens);
        if (smallContext !== null) contentEl.createDiv({ cls: "ba-citation-warning", text: this.t.ollamaContextTooSmall(smallContext) });
        const result = await runAgentLoop({
          client: this.plugin.aiClient,
          messages: converseMessages,
          tools: allTools,
          signal: controller.signal,
          webSearch: this.webSearchEnabled,
          contextBudgetTokens,
          hooks: {
            onText: (delta) => stream.append(delta),
            onRoundEnd: (roundText) => stream.finish(roundText),
            executeTool: (block, signal) => this.executeAndRenderTool(block, contentEl, signal),
            onNextRound: () => {
              // 다음 라운드 전 "생각 중..." 표시
              contentEl.createSpan({ cls: "ba-thinking", text: this.t.thinking });
              this.scrollToBottom();
            },
          },
        });
        // 호출이 실패했다(한도 뒤 마지막 답 포함). 오류를 보이되, 읽은 것과 받은 글은 기록에 남긴다.
        if (result.error !== undefined) this.showError(contentEl, result.error);
        this.showLoopLimit(contentEl, result.end, smallContext);
        // 중지한 답도 받은 데까지 기록에 남긴다.
        this.completeResponse(msgEl, { ...result, ollamaSmallContext: smallContext }, startTime, conversation);
      } catch (error) {
        this.showError(contentEl, error);
      } finally {
        if (this.abortController === controller) this.abortController = null;
      }

      // 라운드 끝에 만든 "생각 중..." 표시는 다음 라운드의 텍스트가 와야 지워진다.
      // 한도·중단·오류로 끝나면 남으므로 어떤 경로로 끝나든 여기서 지운다.
      contentEl.querySelectorAll(".ba-thinking").forEach((el) => el.remove());
      this.setGenerating(false);
    }

  /** API 호출용 대화 복사본을 만든다(chat-request.ts). 원본 this.messages 는 바꾸지 않는다. */
  /** 보낸 순간의 대화와 첨부. 자동 첨부는 노트를 열 때마다 바뀌므로 답을 준비하기 전에 복사해 둔다. */
  private captureRequest(): SentRequest {
    const { messages, autoAttachedPath } = this;
    return { messages, autoAttachedPath, attachedFiles: new Map(this.attachedFiles), attachedBinaryFiles: new Map(this.attachedBinaryFiles) };
  }

  private buildConverseMessages(sent = this.captureRequest()): ConverseMessage[] {
    // 첨부 한도는 감지한 문맥 길이를 따르므로 보낼 때 정한다.
    const limits = chatReadLimits(this.plugin.settings);
    const { attachedFiles, autoAttachedPath, attachedBinaryFiles } = sent;
    return buildConverseMessages({
      messages: sent.messages,
      contextPrefix: buildContextPrefix({ webSearchEnabled: this.webSearchEnabled, attachedFiles, autoAttachedPath, limits, t: this.t }),
      attachedBinaryFiles,
      backend: this.plugin.settings.aiBackend,
      t: this.t,
    });
  }

  private showError(contentEl: HTMLElement, error: unknown): void {
    contentEl.createDiv({ cls: "ba-error", text: this.t.error(getErrorMessage(error)) });
  }

  /** 도구 한도에 걸려 끝났으면 알린다 (chat-message-render.ts). */
  private showLoopLimit(contentEl: HTMLElement, end: AgentLoopEnd, smallContext: number | null): void {
    if (renderLoopLimit(contentEl, end, this.t, smallContext)) this.scrollToBottom();
  }

  /** 인용 검증·응답 시간·재생성 버튼을 붙이고, 받은 텍스트와 쓴 도구를 대화 기록에 남긴다. */
  private completeResponse(msgEl: HTMLElement, result: AgentLoopResult & AnswerOutcome, startTime: number, conversation: ChatMessage[]): void {
    // 인용 검증 — 모델이 지어낸 노트 경로를 표시한다.
    this.appendCitationWarning(msgEl, result.text);

    // 응답 시간 표시
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    const footer = msgEl.createDiv({ cls: "ba-response-footer" });
    footer.createSpan({ cls: "ba-duration", text: `${duration}s` });

    // 재생성 버튼 추가 (REQ-8)
    addRegenerateButton(footer, this.t, () => {
      if (!this.isGenerating) void this.regenerateLastResponse();
    });

    // 답을 받는 사이 새 대화를 열었거나 다른 대화를 불러왔으면, 그 대화에 이 답을 넣지 않는다.
    if (this.messages !== conversation) return;
    // 최종 텍스트와 쓴 도구, 한도·오류 안내를 히스토리에 저장. 도구만 쓰고 끝난 답도 남는다(chat-memory.ts).
    const answer = assistantRecord(result.text, result.toolCalls, Date.now(), result);
    if (answer) this.messages.push(answer);

    // 대화 히스토리 영속화
    this.persistHistory();
  }

  // ============================================
  // 도구 사용 처리
  // ============================================

  // 도구 실행 + UI 렌더링, 결과 문자열 반환 (chat-tool-call.ts)
  private executeAndRenderTool(toolBlock: ContentBlockToolUse, contentEl: HTMLElement, signal: AbortSignal): Promise<string> {
    return executeAndRenderTool(toolBlock, contentEl, {
      app: this.app,
      plugin: this.plugin,
      t: this.t,
      scrollToBottom: () => this.scrollToBottom(),
      signal,
    });
  }

  // ============================================
  // 사용자 메시지 렌더링
  // ============================================

  private renderUserMessage(msg: ChatMessage): void {
    renderUserMessage(this.messagesEl, msg, this.t);
    this.scrollToBottom();
  }

  // ============================================
  // 파일 컨텍스트 첨부
  // ============================================

  private async autoAttachFile(path: string): Promise<void> {
      const version = ++this.autoAttachVersion;
      // 이전 자동 첨부 파일만 제거 (수동 첨부는 유지)
      if (this.autoAttachedPath && this.autoAttachedPath !== path) {
        // 수동 첨부에도 포함된 경우 제거하지 않음
        if (!this.manuallyAttachedPaths.has(this.autoAttachedPath)) {
          this.attachedFiles.delete(this.autoAttachedPath);
          // 이전 파일 제거 후 칩 UI 즉시 갱신 (데이터/UI 불일치 방지)
          this.renderFileChips();
        }
      }
      this.autoAttachedPath = path;
      await this.addFileContext(path, false, version);
    }

  private async addFileContext(
    path: string,
    manual = true,
    autoAttachVersion?: number
  ): Promise<void> {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!file || !(file instanceof TFile)) return;
      if (!isAllowedTextExtension(file.extension)) return;

      const content = await this.app.vault.cachedRead(file);
      if (
        !manual &&
        (autoAttachVersion !== this.autoAttachVersion || this.autoAttachedPath !== path)
      ) {
        return;
      }
      this.attachedFiles.set(path, content);
      if (manual) {
        this.manuallyAttachedPaths.add(path);
      }
      this.renderFileChips();
    }

  private removeFileContext(path: string): void {
      this.attachedFiles.delete(path);
      this.attachedBinaryFiles.delete(path);
      this.manuallyAttachedPaths.delete(path);
      if (this.autoAttachedPath === path) {
        this.autoAttachedPath = null;
        this.autoAttachVersion++;
      }
      this.renderFileChips();
    }

    // 모든 첨부 파일 해제
    private removeAllFileContexts(): void {
      this.attachedFiles.clear();
      this.attachedBinaryFiles.clear();
      this.manuallyAttachedPaths.clear();
      this.autoAttachedPath = null;
      this.autoAttachVersion++;
      this.renderFileChips();
    }

  private renderFileChips(): void {
    renderFileChips({
      app: this.app,
      container: this.fileChipContainer,
      contextRow: this.contextRow,
      attachedFiles: this.attachedFiles,
      attachedBinaryFiles: this.attachedBinaryFiles,
      limits: chatReadLimits(this.plugin.settings),
      t: this.t,
      onRemoveAll: () => this.removeAllFileContexts(),
      onRemove: (path) => this.removeFileContext(path),
    });
    this.updateContextRing();
  }

  // 지금 보던 노트를 첨부한다 (찾는 법은 chat-active-note.ts)
  private attachCurrentNote(): void {
    const path = activeNotePath(this.app);
    if (path !== null) void this.addFileContext(path);
  }

  // 파일 검색 모달 열기
  private openFileSearchModal(): void {
    const modal = new FileSearchModal(this.app, (file: TFile) => {
      void this.addFileContext(file.path);
    }, this.t.searchPlaceholder);
    modal.open();
  }

  // 메시지에 첨부 파일 컨텍스트 주입
  // 파일 첨부 (md·txt 같은 텍스트, 이미지, PDF, XLSX 등)
  // 로컬 디바이스에서 파일 첨부 (네이티브 파일 선택)
  private openBinaryFileAttach(): void {
    openLocalFilePicker((file) => this.addLocalFile(file));
  }

  // 로컬 File 객체를 컨텍스트에 추가
  private async addLocalFile(file: File): Promise<void> {
    const attachment = await readLocalAttachment(file, this.plugin.settings.aiBackend, this.t);
    if (!attachment) return;

    if (attachment.kind === "text") {
      this.attachedFiles.set(file.name, attachment.text);
    } else {
      this.attachedBinaryFiles.set(file.name, attachment.data);
    }

    this.manuallyAttachedPaths.add(file.name);
    this.renderFileChips();
  }

  // ============================================
  // 모델 선택
  // ============================================

  /** 모델명 옆에 현재 effort를 붙여 표시한다 (설정 변경 시 main에서도 호출). */
  updateModelLabel(): void {
    this.modelBar.updateModelLabel();
  }

  /** `/effort [레벨]` 처리: 인자가 없으면 현재 값을 보여주고, 있으면 검증 후 저장한다. */
  private handleEffortCommand(arg: string): Promise<void> {
    return runEffortCommand(arg, this.plugin, this.t, () => this.updateModelLabel());
  }

  // MCP 연결 상태 인디케이터 업데이트
  updateMcpIndicator(): void {
    this.modelBar.updateMcpIndicator();
  }

  // 현재 노트에 AI 기반 태그 자동 생성 (chat-active-note.ts)
  private generateTags(): Promise<void> {
    return generateTagsForActiveNote(this.app, this.plugin, this.t);
  }

  // 컨텍스트 사용량 링 업데이트
  private updateContextRing(): void {
    if (!this.contextRingEl || !this.contextLabelEl) return;

    // 모델별 컨텍스트 윈도우 크기 (토큰)
    const contextWindow = getModelContextWindow(this.plugin.settings);
    const estimatedTokens = estimateContextTokens({
      messages: this.messages,
      attachedFiles: this.attachedFiles,
      attachedBinaryFiles: this.attachedBinaryFiles,
      limits: chatReadLimits(this.plugin.settings),
      input: this.inputEl.value,
      systemPrompt: this.plugin.settings.systemPrompt,
      t: this.t,
    });
    renderContextRing(this.contextRingEl, this.contextLabelEl, estimatedTokens, contextWindow, this.t);
  }

  // 모델 목록 캐시 새로고침
  refreshModelList(): void {
    this.modelBar.refreshModelList();
  }

  // 채팅 폰트 크기 적용 (CSS 변수 기반 — 심사 기준: 인라인 스타일 대신 CSS 변수 사용)
  applyFontSize(): void {
    const size = this.plugin.settings.chatFontSize || 14;
    this.viewContainerEl?.style.setProperty("--ba-chat-font-size", `${size}px`);
  }

  // 언어 변경 시 UI 전체 재빌드
  async rebuildUI(): Promise<void> {
    await this.onOpen();
  }

  // 웹 서치 토글
  private toggleWebSearch(): void {
    // 켜려는 경우: 네이티브 웹서치(Gemini)도, 웹서치용 MCP(fetch/exa/brave)도 없으면
    // 알림 후 활성화하지 않는다.
    if (
      !this.webSearchEnabled &&
      !backendHasNativeWebSearch(this.plugin) &&
      !hasWebSearchMcp(this.plugin)
    ) {
      new Notice(this.t.webSearchNoMcp);
      return;
    }
    this.webSearchEnabled = !this.webSearchEnabled;
    if (this.webSearchBtn) {
      if (this.webSearchEnabled) {
        this.webSearchBtn.addClass("is-active");
      } else {
        this.webSearchBtn.removeClass("is-active");
      }
    }
  }

  // ============================================
  // 인덱싱
  // ============================================

  private handleIndexVault(): Promise<void> {
    return indexVaultWithProgress(this.messagesEl, this.plugin, this.t, () => this.scrollToBottom());
  }

  // ============================================
  // 유틸리티
  // ============================================

  // 마지막 어시스턴트 응답을 제거하고 다시 생성 (REQ-8)
  private async regenerateLastResponse(): Promise<void> {
    // 스트리밍 중에는 실행 불가
    if (this.isGenerating) return;

    // 마지막 어시스턴트 메시지를 히스토리에서 제거
    const trimmed = prepareRegeneration(this.messages);
    if (!trimmed) return;
    this.messages = trimmed;

    // 마지막 어시스턴트 메시지 DOM 요소 제거
    const assistantEls = this.messagesEl.querySelectorAll(".ba-message-assistant");
    if (assistantEls.length > 0) {
      assistantEls[assistantEls.length - 1].remove();
    }

    // 응답 재생성
    await this.generateResponse();
  }

  // 웹 페이지 요약 모달 열기
  private openWebClipper(): void {
    new WebClipperModal(this.app, this.plugin).open();
  }

  // 현재 대화를 마크다운 파일로 내보내기 (chat-export.ts)
  private exportChat(): Promise<void> {
    return exportChatToVault(this.app, this.messages, this.t);
  }

  // 설정 탭의 "히스토리 전체 삭제"에서도 호출하므로 공개 메서드다.
  async clearChat(): Promise<void> {
          this.handleStop();
          this.messages = [];
          this.messagesEl.empty();
          this.renderWelcome();
          // 저장된 히스토리도 삭제
          await this.plugin.saveChatHistory([]);
          // 모든 첨부 파일 상태 초기화
          this.attachedFiles.clear();
          this.manuallyAttachedPaths.clear();
          this.autoAttachedPath = null;
          this.attachedBinaryFiles.clear();
          this.updateContextRing();
        }

  // 새 대화 시작 (현재 대화를 세션으로 저장 후 초기화)
  private async startNewChat(): Promise<void> {
    if (this.messages.length > 0) {
      await this.plugin.saveCurrentAsSession(this.messages);
    }
    await this.clearChat();
  }

  // 지난 대화 목록 표시
  private async showSessionList(): Promise<void> {
    const sessions = await this.plugin.loadSessions();
    new SessionListModal(this.app, this.plugin, sessions, this.t, voidAsync(async (session) => {
      await this.loadSession(session);
    })).open();
  }

  // 세션 복원
  private async loadSession(session: ChatSession): Promise<void> {
    this.handleStop();
    // 현재 대화가 있으면 먼저 저장
    if (this.messages.length > 0) {
      await this.plugin.saveCurrentAsSession(this.messages);
    }
    this.messages = [...session.messages];
    this.messagesEl.empty();
    this.attachedBinaryFiles.clear();
    await this.renderHistory(this.messages);
    await this.plugin.saveChatHistory(this.messages);
    this.scrollToBottom();
    this.updateContextRing();
  }

  /** 저장된 대화를 그린다. 재생성 버튼은 마지막 답에만 붙인다. */
  private async renderHistory(messages: readonly ChatMessage[]): Promise<void> {
    const lastAssistant = lastAssistantIndex(messages);
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role === "user") this.renderUserMessage(msg);
      else await this.renderStoredAssistantMessage(msg, i === lastAssistant);
    }
  }

  private setGenerating(generating: boolean): void {
    this.isGenerating = generating;
    this.sendBtn.toggleClass("ba-disabled", generating);
    this.stopBtn.toggleClass("visible", generating);
  }

  /** 응답이 인용한 노트 경로 중 볼트에서 찾을 수 없는 것을 경고로 덧붙인다 (chat-message-render.ts). */
  private appendCitationWarning(container: HTMLElement, text: string): void {
    appendCitationWarning(this.app, container, text, this.t);
  }

  private scrollToBottom(): void {
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  // 저장된 대화 히스토리 복원
    private async restoreChatHistory(): Promise<void> {
      const history = await this.plugin.loadChatHistory();
      if (history.length > 0) {
        this.messages = history;
        await this.renderHistory(history);
        this.scrollToBottom();
      } else {
        this.renderWelcome();
      }
    }

    // 대화 히스토리 저장 (queueMicrotask 디바운싱으로 같은 틱 내 중복 호출 방지)
    private persistHistory(): void {
          if (this.persistPending) return;
          this.persistPending = true;
          queueMicrotask(() => {
            this.persistPending = false;
            void this.plugin.saveChatHistory(this.messages);
            this.updateContextRing();
          });
        }

    async onClose(): Promise<void> {
      this.handleStop();
      // 앞선 저장까지 포함해 최신 상태가 디스크에 반영될 때까지 기다린다.
      await this.plugin.saveChatHistory(this.messages);
      // 드롭다운 이벤트 리스너 정리 (document 레벨 리스너 누수 방지)
      this.modelBar.closeModelDropdown();
    }

}
