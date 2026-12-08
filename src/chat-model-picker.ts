// 모델 선택 — 백엔드별 채팅 모델과 effort, 하단 바(모델 버튼·드롭다운·MCP 연결 표시)
//
// 설정은 플러그인의 설정 객체를 그대로 고친다. 설정 탭과 같은 객체라 저장하면 양쪽이 맞는다.

import { Notice, setIcon } from "obsidian";
import type { Component } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { EffortLevel, GeminiAssistantSettings, ModelInfo } from "./types";
import type { ViewLang } from "./chat-view-i18n";
// 모델 변경 시 effort 허용 집합 보정에 사용
import { clampEffort, effortLevels, shortModelName } from "./provider-utils";
import { resolveEffortCommand } from "./effort-command";
import { voidAsync } from "./async-utils";

// 현재 백엔드에 해당하는 채팅 모델 ID를 반환한다.
// 모델 선택 박스가 백엔드별 올바른 설정 필드를 읽도록 한다(bedrock/openai/ollama/gemini).
export function getActiveChatModel(s: GeminiAssistantSettings): string {
  switch (s.aiBackend) {
    case "bedrock":
      return s.bedrockChatModel;
    case "openai":
      return s.openaiChatModel;
    case "ollama":
      return s.ollamaChatModel;
    case "gemini":
    default:
      return s.chatModel;
  }
}

// 현재 백엔드에 해당하는 채팅 모델 ID를 설정한다.
export function setActiveChatModel(s: GeminiAssistantSettings, modelId: string): void {
  switch (s.aiBackend) {
    case "bedrock":
      s.bedrockChatModel = modelId;
      break;
    case "openai":
      s.openaiChatModel = modelId;
      break;
    case "ollama":
      s.ollamaChatModel = modelId;
      break;
    case "gemini":
    default:
      s.chatModel = modelId;
      break;
  }
}

/** 현재 모델이 받는 effort 레벨과 실제로 전송되는 값. 미지원 모델이면 allowed가 빈 배열. */
export function getEffortState(settings: GeminiAssistantSettings): { allowed: readonly EffortLevel[]; current: EffortLevel } {
  const { aiBackend, effort } = settings;
  const modelId = getActiveChatModel(settings);
  return {
    allowed: effortLevels(aiBackend, modelId),
    current: clampEffort(aiBackend, modelId, effort),
  };
}

// 모델 ID에서 표시명 추출
export function getModelDisplayName(cachedModels: readonly ModelInfo[], modelId: string): string {
  // 캐시된 모델에서 이름 찾기
  const cached = cachedModels.find((m) => m.modelId === modelId);
  if (cached) return cached.modelName;
  // 없으면 ID에서 추출 (예: "us.anthropic.claude-sonnet-4-20250514-v1:0" → "claude-sonnet-4...")
  const parts = modelId.split(".");
  const last = parts[parts.length - 1] || modelId;
  return last.length > 30 ? last.slice(0, 30) + "..." : last;
}

/** 하단 모델 버튼의 문구 — 모델명 옆에 현재 effort를 붙인다. */
export function modelLabelText(settings: GeminiAssistantSettings, cachedModels: readonly ModelInfo[]): string {
  // 드롭다운은 전체 이름, 하단 표시는 별칭·버전만 (예: "Opus 5.5")
  const displayName = shortModelName(getModelDisplayName(cachedModels, getActiveChatModel(settings)));
  const { allowed, current } = getEffortState(settings);
  return allowed.length > 0 ? `${displayName} · ${current}` : displayName;
}

/**
 * `/effort [레벨]` 처리: 인자가 없으면 현재 값을 보여주고, 있으면 검증 후 저장한다.
 *
 * @param onChanged 저장한 뒤 부른다(모델 버튼 문구 갱신).
 */
export async function runEffortCommand(
  arg: string,
  plugin: Pick<GeminiAssistantPlugin, "settings" | "saveSettings">,
  t: ViewLang,
  onChanged: () => void,
): Promise<void> {
  const { allowed, current } = getEffortState(plugin.settings);
  const result = resolveEffortCommand(arg, allowed, current);
  const allowedText = allowed.join(", ");
  switch (result.kind) {
    case "unsupported":
      new Notice(t.effortUnsupported);
      return;
    case "show":
      new Notice(t.effortCurrent(result.current, allowedText));
      return;
    case "invalid":
      new Notice(t.effortInvalid(result.input, allowedText));
      return;
    case "set":
      plugin.settings.effort = result.level;
      await plugin.saveSettings();
      onChanged();
      new Notice(t.effortChanged(result.level));
  }
}

/**
 * 하단 바 — 모델 버튼(누르면 위로 열리는 모델 목록)과 MCP 연결 표시.
 *
 * 채팅 뷰가 한 번만 만들고, 뷰를 그릴 때마다 mount 로 새 요소에 붙인다. 그래서 모델 목록
 * 캐시와 열린 드롭다운은 뷰를 다시 그려도 이어진다(예전에 뷰의 필드였을 때와 같다).
 */
export class ChatModelBar {
  private plugin: GeminiAssistantPlugin;
  /** 현재 언어의 문구. 언어를 바꾸면 달라지므로 쓸 때마다 묻는다. */
  private getT: () => ViewLang;
  /** 바깥 클릭을 들을 문서. 탭을 다른 창으로 옮기면 바뀌므로 쓸 때마다 묻는다. */
  private getDoc: () => Document;

  // 모델 선택 (mount()에서 초기화)
  private modelSelectorEl!: HTMLElement;
  private modelLabelEl!: HTMLElement;
  private cachedModels: ModelInfo[] = [];
  private modelDropdownEl: HTMLElement | null = null;

  // MCP 상태 표시 (mount()에서 초기화)
  private mcpStatusEl!: HTMLElement;

  constructor(plugin: GeminiAssistantPlugin, getT: () => ViewLang, getDoc: () => Document) {
    this.plugin = plugin;
    this.getT = getT;
    this.getDoc = getDoc;
  }

  /** 입력 영역 아래에 하단 바(모델 선택 + MCP 상태)를 만든다. */
  mount(inputContainer: HTMLElement, events: Component): void {
    // 하단 바 (모델 선택 + MCP 상태)
    const bottomBar = inputContainer.createDiv({ cls: "ba-bottom-bar" });
    this.modelSelectorEl = bottomBar.createDiv({ cls: "ba-model-selector" });
    this.mcpStatusEl = bottomBar.createDiv({ cls: "ba-mcp-indicator" });
    this.updateMcpIndicator();

    const modelBtn = this.modelSelectorEl.createDiv({ cls: "ba-model-btn" });
    const modelIcon = modelBtn.createDiv({ cls: "ba-model-icon" });
    setIcon(modelIcon, "cpu");
    this.modelLabelEl = modelBtn.createSpan({ cls: "ba-model-label" });
    this.updateModelLabel();
    const chevron = modelBtn.createDiv({ cls: "ba-model-chevron" });
    setIcon(chevron, "chevron-down");

    events.registerDomEvent(modelBtn, "click", () => this.openModelPicker());
  }

  /** 모델명 옆에 현재 effort를 붙여 표시한다 (설정 변경 시 main에서도 호출). */
  updateModelLabel(): void {
    // 뷰가 열리기 전(onOpen 이전)에 설정 저장이 호출될 수 있다.
    if (!this.modelLabelEl) return;
    this.modelLabelEl.setText(modelLabelText(this.plugin.settings, this.cachedModels));
  }

  // MCP 연결 상태 인디케이터 업데이트
  updateMcpIndicator(): void {
    if (!this.mcpStatusEl) return;
    this.mcpStatusEl.empty();

    const status = this.plugin.mcpManager?.getStatus() ?? [];
    if (status.length === 0) return; // MCP 서버가 없으면 표시 안 함

    const connectedCount = status.filter((s) => s.connected).length;
    const totalCount = status.length;
    const allConnected = connectedCount === totalCount;

    this.mcpStatusEl.createSpan({ cls: `ba-mcp-dot ${allConnected ? "connected" : "disconnected"}` });
    const label = `MCP ${connectedCount}/${totalCount}`;
    this.mcpStatusEl.createSpan({ cls: "ba-mcp-indicator-label", text: label });

    // 툴팁에 상세 정보
    const tooltip = status.map((s) => `${s.connected ? "🟢" : "🔴"} ${s.name} (${s.toolCount} tools)`).join("\n");
    this.mcpStatusEl.setAttr("aria-label", tooltip);
    this.mcpStatusEl.setAttr("title", tooltip);
  }

  // 모델 목록 캐시 새로고침
  refreshModelList(): void {
    this.cachedModels = [];
    this.updateModelLabel();
  }

  // 모델 목록 백그라운드 프리로드 (채팅 뷰 열릴 때 호출)
  async preloadModels(): Promise<void> {
    try {
      this.cachedModels = await this.plugin.aiClient.listModels();
      this.updateModelLabel();
    } catch {
      // 프리로드 실패 시 무시 (사용자가 모델 피커 열 때 재시도)
    }
  }

  // 모델 선택 팝업 열기
  private async openModelPicker(): Promise<void> {
    // 이미 열려 있으면 닫기
    if (this.modelDropdownEl) {
      this.closeModelDropdown();
      return;
    }

    // 모델 목록이 없으면 API에서 로드
    if (this.cachedModels.length === 0) {
      this.modelLabelEl.setText(this.getT().modelLoading);
      try {
        this.cachedModels = await this.plugin.aiClient.listModels();
      } catch (e) {
        console.error("모델 목록 조회 실패:", e);
      }
      this.updateModelLabel();
    }

    if (this.cachedModels.length === 0) {
      this.modelLabelEl.setText(this.getT().modelFailed);
      return;
    }

    // 인라인 드롭다운 생성 (위로 열림)
    this.modelDropdownEl = this.modelSelectorEl.createDiv({ cls: "ba-model-dropdown" });

    const currentModelId = getActiveChatModel(this.plugin.settings);
    for (const model of this.cachedModels) {
      const item = this.modelDropdownEl.createDiv({ cls: "ba-model-dropdown-item" });
      if (model.modelId === currentModelId) {
        item.addClass("is-active");
      }
      const prefix = model.isProfile ? "⚡ " : "";
      item.createSpan({ cls: "ba-model-dropdown-name", text: `${prefix}${model.modelName}` });
      if (model.modelId === currentModelId) {
        item.createSpan({ cls: "ba-model-dropdown-check", text: "✓" });
      }
      item.addEventListener("click", voidAsync(async () => {
        setActiveChatModel(this.plugin.settings, model.modelId);
        // 모델이 바뀌면 effort 허용 집합이 달라진다. 요청 시점에도 보정되지만
        // 저장값과 실제 전송값이 어긋나지 않도록 여기서 확정한다.
        this.plugin.settings.effort = clampEffort(
          this.plugin.settings.aiBackend,
          model.modelId,
          this.plugin.settings.effort
        );
        await this.plugin.saveSettings();
        this.updateModelLabel();
        this.closeModelDropdown();
      }));
    }

    // 외부 클릭 시 닫기
    window.setTimeout(() => {
      this.getDoc().addEventListener("click", this.handleDropdownOutsideClick);
    }, 0);
  }

  private handleDropdownOutsideClick = (e: MouseEvent) => {
    if (this.modelDropdownEl && !this.modelSelectorEl.contains(e.target as Node)) {
      this.closeModelDropdown();
    }
  };

  // 드롭다운을 닫고 바깥 클릭 리스너를 푼다 (document 레벨 리스너 누수 방지)
  closeModelDropdown(): void {
    if (this.modelDropdownEl) {
      this.modelDropdownEl.remove();
      this.modelDropdownEl = null;
    }
    this.getDoc().removeEventListener("click", this.handleDropdownOutsideClick);
  }
}
