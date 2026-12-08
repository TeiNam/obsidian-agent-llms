// 도구 호출 하나 처리하기 — 필요하면 승인을 받고, 내장·MCP 도구로 나눠 실행하고, 진행 상자를 그린다
//
// 에이전트 루프(agent-loop.ts)의 executeTool 훅으로 쓴다. 모델에 돌려줄 결과 문자열을 돌려준다.

import { setIcon } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ContentBlockToolUse } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { isToolError } from "./tool-failure-tracker";
import { needsToolConfirmation } from "./tool-confirm-utils";
import { ToolConfirmModal } from "./modals/tool-confirm-modal";
import { buildToolChangePreview } from "./tool-change-preview";

export interface ToolCallContext {
  app: App;
  plugin: GeminiAssistantPlugin;
  t: ViewLang;
  scrollToBottom: () => void;
}

// 도구 실행 + UI 렌더링, 결과 문자열 반환
export async function executeAndRenderTool(
  toolBlock: ContentBlockToolUse,
  contentEl: HTMLElement,
  { app, plugin, t, scrollToBottom }: ToolCallContext,
): Promise<string> {
  const toolEl = contentEl.createDiv({ cls: "ba-tool-call" });
  const toolHeader = toolEl.createDiv({ cls: "ba-tool-header" });

  const iconEl = toolHeader.createDiv({ cls: "ba-tool-icon" });
  setIcon(iconEl, "wrench");

  toolHeader.createSpan({ cls: "ba-tool-name", text: toolBlock.name });

  const statusEl = toolHeader.createDiv({ cls: "ba-tool-status status-running" });
  setIcon(statusEl, "loader");

  // 도구 헤더 아래에 "실행 중..." 표시 (별도 div로 확실히 표시)
  const runningLabel = toolEl.createDiv({ cls: "ba-tool-running", text: t.toolRunning });

  scrollToBottom();

  // 확인 옵션이 켜져 있으면 파일 변경·MCP 도구 실행 전에 승인받는다.
  if (needsToolConfirmation(toolBlock.name, plugin.settings.confirmToolExecution)) {
    // 바뀔 내용을 먼저 계산한다. 계산하지 못하면 null 이라 모달은 예전처럼 파라미터만 보여준다.
    const preview = await buildToolChangePreview(toolBlock.name, toolBlock.input, { app, executor: plugin.toolExecutor, t });
    const approved = await new Promise<boolean>((resolve) => {
      new ToolConfirmModal(
        app,
        toolBlock.name,
        toolBlock.input,
        t,
        plugin,
        resolve,
        preview
      ).open();
    });

    if (!approved) {
      statusEl.removeClass("status-running");
      statusEl.addClass("status-error");
      statusEl.empty();
      setIcon(statusEl, "x");
      runningLabel.remove();

      const resultEl = toolEl.createDiv({ cls: "ba-tool-content" });
      resultEl.setText(t.toolDenied);

      scrollToBottom();
      return t.toolDenied;
    }
  }

  try {
    // MCP 도구인지 확인하여 라우팅
    let result: string;
    if (plugin.mcpManager?.isMcpTool(toolBlock.name)) {
      result = await plugin.mcpManager.executeTool(
        toolBlock.name,
        toolBlock.input
      );
    } else {
      result = await plugin.toolExecutor.execute(
        toolBlock.name,
        toolBlock.input
      );
    }

    const failed = isToolError(result);
    statusEl.removeClass("status-running");
    statusEl.addClass(failed ? "status-error" : "status-completed");
    statusEl.empty();
    setIcon(statusEl, failed ? "x" : "check");
    runningLabel.remove();

    const resultEl = toolEl.createDiv({ cls: "ba-tool-content" });
    resultEl.setText(result.slice(0, 500) + (result.length > 500 ? "..." : ""));

    toolHeader.createSpan({
      cls: "ba-tool-summary",
      text: result.slice(0, 80).replace(/\n/g, " "),
    });

    scrollToBottom();
    return result;
  } catch (error) {
    // 실패 UI
    statusEl.removeClass("status-running");
    statusEl.addClass("status-error");
    statusEl.empty();
    setIcon(statusEl, "x");
    runningLabel.remove();

    scrollToBottom();
    const errMsg = t.toolError((error as Error).message);
    return errMsg;
  }
}
