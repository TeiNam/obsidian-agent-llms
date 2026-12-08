import { describe, expect, it, vi } from "vitest";
import { executeAndRenderTool, type ToolCallContext } from "./chat-tool-call";
import { VIEW_I18N } from "./chat-view-i18n";
import type { ContentBlockToolUse } from "./types";

/** 도구 상자를 그리는 데 쓰는 메서드만 갖춘 가짜 요소 */
function element(): any {
  const el: any = {};
  for (const method of ["createDiv", "createSpan"]) el[method] = () => element();
  for (const method of ["setText", "addClass", "removeClass", "empty", "remove"]) el[method] = vi.fn();
  return el;
}

function setup(isMcpTool: boolean, execute = vi.fn(async () => "내장 결과")) {
  const plugin = {
    // 승인 모달 없이 바로 실행한다.
    settings: { confirmToolExecution: false },
    mcpManager: { isMcpTool: () => isMcpTool, executeTool: vi.fn(async () => "MCP 결과") },
    toolExecutor: { execute },
  };
  const context = { app: {}, plugin, t: VIEW_I18N.en, scrollToBottom: vi.fn() } as unknown as ToolCallContext;
  return { plugin, context };
}

const block: ContentBlockToolUse = { type: "tool_use", toolUseId: "1", name: "search_notes", input: { query: "x" } };

describe("executeAndRenderTool", () => {
  it("MCP 도구는 MCP 관리자로, 나머지는 내장 실행기로 보내고 결과를 그대로 돌려준다", async () => {
    const mcp = setup(true);
    expect(await executeAndRenderTool(block, element(), mcp.context)).toBe("MCP 결과");
    expect(mcp.plugin.mcpManager.executeTool).toHaveBeenCalledWith("search_notes", { query: "x" }, undefined);
    expect(mcp.plugin.toolExecutor.execute).not.toHaveBeenCalled();

    const builtin = setup(false);
    expect(await executeAndRenderTool(block, element(), builtin.context)).toBe("내장 결과");
    expect(builtin.plugin.mcpManager.executeTool).not.toHaveBeenCalled();
  });

  it("실행이 던지면 모델에 오류 문구를 돌려준다", async () => {
    const { context } = setup(false, vi.fn(async () => { throw new Error("디스크 없음"); }));

    expect(await executeAndRenderTool(block, element(), context)).toBe(VIEW_I18N.en.toolError("디스크 없음"));
  });
});
