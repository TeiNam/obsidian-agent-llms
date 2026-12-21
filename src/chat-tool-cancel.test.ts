import { describe, expect, it, vi } from "vitest";
import { executeAndRenderTool, type ToolCallContext } from "./chat-tool-call";
import { VIEW_I18N } from "./chat-view-i18n";
import type { ContentBlockToolUse } from "./types";

// 승인 창 대역. 진짜 창처럼 답 없이 닫히면 거부로 끝난다(onClose).
const modals = vi.hoisted(() => [] as Array<{ closed: boolean }>);
vi.mock("./modals/tool-confirm-modal", () => ({
  ToolConfirmModal: class {
    closed = false;
    private readonly answer: (approved: boolean) => void;
    constructor(...args: unknown[]) {
      // 생성자 인자가 늘어도 버티도록 답을 받는 함수만 찾는다.
      this.answer = args.find((arg) => typeof arg === "function") as (approved: boolean) => void;
      modals.push(this);
    }
    open(): void {}
    close(): void {
      this.closed = true;
      this.answer(false);
    }
  },
}));

// 바뀔 내용 미리보기는 tool-change-preview.test.ts 가 시험한다. 여기서는 계산이 한 번 기다린 뒤 끝나는 것만 흉내 낸다.
vi.mock("./tool-change-preview", () => ({ buildToolChangePreview: vi.fn(async () => null) }));

interface FakeEl {
  cls: string[];
  text: string;
  children: FakeEl[];
  [method: string]: unknown;
}

/** 클래스와 글자를 기록하는 가짜 요소 */
function fakeEl(options: { cls?: string; text?: string } = {}): FakeEl {
  const el: FakeEl = { cls: options.cls?.split(" ") ?? [], text: options.text ?? "", children: [] };
  const child = (o?: { cls?: string; text?: string }) => {
    const c = fakeEl(o);
    el.children.push(c);
    return c;
  };
  return Object.assign(el, {
    createDiv: child,
    createSpan: child,
    setText: (text: string) => { el.text = text; },
    addClass: (cls: string) => { el.cls.push(cls); },
    removeClass: (cls: string) => { el.cls = el.cls.filter((c) => c !== cls); },
    empty: () => {},
    remove: () => {},
  });
}

const all = (el: FakeEl): FakeEl[] => [el, ...el.children.flatMap(all)];
const t = VIEW_I18N.en;

function setup(options: { mcp?: boolean; confirm?: boolean } = {}) {
  const plugin = {
    settings: { confirmToolExecution: options.confirm ?? false },
    mcpManager: {
      isMcpTool: () => options.mcp ?? false,
      // 중지 신호가 오면 진짜 MCP 호출처럼 AbortError 로 거부한다.
      executeTool: vi.fn((_name: string, _input: unknown, signal?: AbortSignal) =>
        new Promise<string>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason));
        })),
    },
    toolExecutor: { execute: vi.fn(async () => "내장 결과") },
  };
  const controller = new AbortController();
  const context = {
    app: {}, plugin, t, scrollToBottom: vi.fn(), signal: controller.signal,
  } as unknown as ToolCallContext;
  return { plugin, controller, context, root: fakeEl() };
}

/** 도구 상자가 오류가 아니라 취소로 보이는지 */
function expectCancelled(root: FakeEl): void {
  const els = all(root);
  expect(els.some((el) => el.cls.includes("status-cancelled"))).toBe(true);
  expect(els.some((el) => el.cls.includes("status-error"))).toBe(false);
  expect(els.some((el) => el.text === t.toolCancelled)).toBe(true);
}

const mcpBlock: ContentBlockToolUse = { type: "tool_use", toolUseId: "1", name: "mcp_web_fetch", input: { url: "x" } };
const writeBlock: ContentBlockToolUse = { type: "tool_use", toolUseId: "2", name: "create_note", input: { path: "a.md" } };

describe("중지하면 도구를 취소한다", () => {
  it("MCP 호출에 중지 신호를 넘기고, 중지되면 오류가 아니라 취소로 표시한다", async () => {
    const { plugin, controller, context, root } = setup({ mcp: true });

    const running = executeAndRenderTool(mcpBlock, root as unknown as HTMLElement, context);
    expect(plugin.mcpManager.executeTool).toHaveBeenCalledWith("mcp_web_fetch", { url: "x" }, controller.signal);
    controller.abort();

    await expect(running).resolves.toBe(t.toolCancelled);
    expectCancelled(root);
  });

  it("내장 도구(read_notes)에도 중지 신호를 넘기고, 읽다 중지되면 취소로 표시한다", async () => {
    const { plugin, controller, context, root } = setup({});
    const readBlock: ContentBlockToolUse = { type: "tool_use", toolUseId: "3", name: "read_notes", input: { paths: ["a.md"] } };
    plugin.toolExecutor.execute.mockImplementation(
      (_name: string, _input: unknown, signal?: AbortSignal) =>
        new Promise<string>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)))
    );

    const running = executeAndRenderTool(readBlock, root as unknown as HTMLElement, context);
    expect(plugin.toolExecutor.execute).toHaveBeenCalledWith("read_notes", { paths: ["a.md"] }, controller.signal);
    controller.abort();

    await expect(running).resolves.toBe(t.toolCancelled);
    expectCancelled(root);
  });

  it("이미 중지됐으면 내장 도구를 시작하지 않는다", async () => {
    const { plugin, controller, context, root } = setup();
    controller.abort();

    await expect(executeAndRenderTool(writeBlock, root as unknown as HTMLElement, context)).resolves.toBe(t.toolCancelled);
    expect(plugin.toolExecutor.execute).not.toHaveBeenCalled();
    expectCancelled(root);
  });

  it("승인 창이 열린 채 중지하면 창을 닫고 도구를 실행하지 않는다", async () => {
    const { plugin, controller, context, root } = setup({ confirm: true });
    modals.length = 0;

    const running = executeAndRenderTool(writeBlock, root as unknown as HTMLElement, context);
    await vi.waitFor(() => expect(modals).toHaveLength(1));
    controller.abort();
    expect(modals[0].closed).toBe(true);

    await expect(running).resolves.toBe(t.toolCancelled);
    expect(plugin.toolExecutor.execute).not.toHaveBeenCalled();
    expectCancelled(root);
  });

  // 이미 중지된 신호에는 abort 가 다시 오지 않는다. 창을 열면 답할 때까지 남는다.
  it("바뀔 내용을 계산하는 사이 중지하면 승인 창을 열지 않는다", async () => {
    const { plugin, controller, context, root } = setup({ confirm: true });
    modals.length = 0;

    const running = executeAndRenderTool(writeBlock, root as unknown as HTMLElement, context);
    controller.abort();

    await expect(running).resolves.toBe(t.toolCancelled);
    expect(modals).toHaveLength(0);
    expect(plugin.toolExecutor.execute).not.toHaveBeenCalled();
    expectCancelled(root);
  });
});
