import { EventEmitter, getEventListeners } from "node:events";
import { createRequire } from "node:module";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// mcp-client는 child_process를 require로 불러와 vi.mock이 닿지 않는다.
// 같은 모듈 객체의 spawn을 바꿔치기한다.
const childProcessMocks = {
  spawn: vi.spyOn(createRequire(import.meta.url)("child_process"), "spawn"),
};

import { MCP_RESULT_MAX_CHARS, McpManager, capMcpResult } from "./mcp-client";
import { toolI18n } from "./tool-result-i18n";

class FakeProcess extends EventEmitter {
  pid = 123;
  killed = false;
  exitCode: number | null = null;
  signalCode: string | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin: {
    writable: boolean;
    write: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    on: EventEmitter["on"];
  };
  kill = vi.fn((_signal?: string) => {
    this.killed = true;
    return true;
  });

  /** @param callResult 주면 도구 probe 를 알리고, tools/call 에 이 결과를 돌려준다. */
  constructor(respond: boolean, private callResult?: unknown) {
    super();
    const stdinEvents = new EventEmitter();
    this.stdin = {
      writable: true,
      end: vi.fn(),
      on: stdinEvents.on.bind(stdinEvents),
      write: vi.fn((raw: string) => {
        if (!respond) return true;
        const request = JSON.parse(String(raw)) as { id?: number; method?: string };
        if (request.id === undefined) return true;
        const tools = this.callResult === undefined ? [] : [{ name: "probe" }];
        const result = request.method === "tools/list" ? { tools }
          : request.method === "tools/call" ? this.callResult : {};
        queueMicrotask(() => {
          // 두 조각으로 나눠 보낸다. 여러 바이트 글자가 있으면 그 글자 한가운데서 자른다.
          const reply = Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result })}\n`);
          const cut = reply.findIndex((byte) => byte >= 0x80) + 1 || reply.length >> 1;
          this.stdout.emit("data", reply.subarray(0, cut));
          this.stdout.emit("data", reply.subarray(cut));
        });
        return true;
      }),
    };
  }
}

const CONFIG = JSON.stringify({
  mcpServers: {
    local: { command: "fake-command" },
  },
});

describe("MCP 연결 수명주기", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    childProcessMocks.spawn.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(() => {
    childProcessMocks.spawn.mockRestore();
  });

  it("사용자 타임아웃을 initialize 요청부터 적용한다", async () => {
    childProcessMocks.spawn.mockReturnValue(new FakeProcess(false));
    const manager = new McpManager();
    manager.setTimeout(1);

    const loading = manager.loadConfig(CONFIG);
    let settled = false;
    void loading.then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(loading).resolves.toEqual({ connected: [], failed: ["local"] });
  });

  it("여러 바이트 글자가 출력 조각 경계에 걸려도 깨지지 않는다", async () => {
    // 예전에는 조각마다 data.toString() 을 해, 3바이트 한글이 조각 사이에 걸리면 깨졌다.
    childProcessMocks.spawn.mockReturnValue(new FakeProcess(true, { content: [{ type: "text", text: "한글 결과" }] }));
    const manager = new McpManager();
    await manager.loadConfig(CONFIG);

    await expect(manager.executeTool("mcp_local_probe", {})).resolves.toBe("한글 결과");
  });

  it("아주 긴 결과는 잘라서 대화에 넣고 잘렸다고 알린다", async () => {
    // 이미지처럼 텍스트가 아닌 결과는 JSON 으로 통째로 들어가 한 번에 수 MB 가 된다.
    const data = "A".repeat(MCP_RESULT_MAX_CHARS * 2);
    childProcessMocks.spawn.mockReturnValue(new FakeProcess(true, { content: [{ type: "image", mimeType: "image/png", data }] }));
    const manager = new McpManager();
    manager.setLocale("ko");
    await manager.loadConfig(CONFIG);

    const result = await manager.executeTool("mcp_local_probe", {});

    expect(result.length).toBeLessThan(MCP_RESULT_MAX_CHARS + 200);
    expect(result).toContain(toolI18n("ko").mcpResultTruncated(JSON.stringify({ type: "image", mimeType: "image/png", data }).length, MCP_RESULT_MAX_CHARS));
  });

  it("자른 자리에서 이모지 같은 글자를 반으로 쪼개지 않는다", () => {
    const text = `${"a".repeat(MCP_RESULT_MAX_CHARS - 1)}😀끝`;
    const capped = capMcpResult(text, () => "[잘림]");
    expect(capped.startsWith(`${"a".repeat(MCP_RESULT_MAX_CHARS - 1)}\n`)).toBe(true);
  });

  it("중지 전에 예약된 재연결을 취소한다", async () => {
    const process = new FakeProcess(true);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    manager.setTimeout(1);
    await manager.loadConfig(CONFIG);

    process.emit("exit", 1);
    manager.disconnectAll();
    await vi.advanceTimersByTimeAsync(5000);

    expect(childProcessMocks.spawn).toHaveBeenCalledTimes(1);
  });

  it("응답을 받은 요청의 타임아웃 타이머를 즉시 정리한다", async () => {
    childProcessMocks.spawn.mockReturnValue(new FakeProcess(true));
    const manager = new McpManager();
    manager.setTimeout(60);

    await manager.loadConfig(CONFIG);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("SIGTERM을 보냈어도 종료되지 않았으면 3초 후 강제 종료한다", async () => {
    const process = new FakeProcess(true);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    await manager.loadConfig(CONFIG);
    manager.disconnectAll();
    expect(process.killed).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(process.kill.mock.calls).toEqual([[], ["SIGKILL"]]);
  });

  it("정상 종료하면 강제 종료 예약도 제거한다", async () => {
    const process = new FakeProcess(true);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    await manager.loadConfig(CONFIG);
    manager.disconnectAll();
    process.exitCode = 0;
    process.emit("exit", 0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(process.kill).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("초기화 중 중지하면 현재 연결과 아직 시작하지 않은 서버를 취소한다", async () => {
    const process = new FakeProcess(false);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    const loading = manager.loadConfig(JSON.stringify({
      mcpServers: { first: { command: "first" }, second: { command: "second" } },
    }));
    manager.disconnectAll();
    await expect(loading).resolves.toEqual({ connected: [], failed: [] });
    process.stdout.emit("data", Buffer.from('{"jsonrpc":"2.0","id":1,"result":{}}\n'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(childProcessMocks.spawn).toHaveBeenCalledTimes(1);
    expect(manager.getStatus()).toEqual([]);
    expect(process.kill).toHaveBeenCalled();
  });

  it("초기화 응답 직후 중지해도 연결 완료가 서버를 되살리지 않는다", async () => {
    const process = new FakeProcess(true);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    const loading = manager.loadConfig(CONFIG);
    await Promise.resolve();
    manager.disconnectAll();
    await loading;
    expect(manager.getStatus()).toEqual([]);
    expect(process.kill).toHaveBeenCalled();
  });

  it("새 설정이 이전 초기화를 취소하고 새 서버만 유지한다", async () => {
    const oldProcess = new FakeProcess(false);
    const newProcess = new FakeProcess(true);
    childProcessMocks.spawn.mockReturnValueOnce(oldProcess).mockReturnValueOnce(newProcess);
    const manager = new McpManager();
    const oldLoad = manager.loadConfig(CONFIG);
    const nextLoad = manager.loadConfig(JSON.stringify({ mcpServers: { next: { command: "next" } } }));
    await Promise.all([oldLoad, nextLoad]);
    expect(manager.getStatus()).toEqual([{ name: "next", connected: true, toolCount: 0 }]);
    expect(oldProcess.kill).toHaveBeenCalled();
    expect(newProcess.kill).not.toHaveBeenCalled();
  });

  /** probe 도구를 알리지만 tools/call 에는 답하지 않는 서버. 보낸 메시지를 돌려준다. */
  async function hangingCallServer() {
    const process = new FakeProcess(true, { content: [] });
    const reply = process.stdin.write.getMockImplementation()!;
    process.stdin.write.mockImplementation((raw: string) =>
      (JSON.parse(raw) as { method?: string }).method === "tools/call" ? true : reply(raw));
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    await manager.loadConfig(CONFIG);
    const sent = () => process.stdin.write.mock.calls.map(([raw]) => JSON.parse(String(raw)) as Record<string, unknown>);
    const pending = () => ((manager as any).servers.get("local").pending as Map<number, unknown>).size;
    return { manager, sent, pending };
  }

  /** 기다리지 않고 결과를 본다. 끝나지 않았으면 "pending", 거부되면 오류 이름. */
  function track(promise: Promise<unknown>): () => string {
    let outcome = "pending";
    promise.then(() => { outcome = "resolved"; }, (error: Error) => { outcome = error.name; });
    return () => outcome;
  }

  it("중지하면 진행 중인 도구 호출을 바로 끝내고 서버에 취소를 알린다", async () => {
    // 예전에는 중지해도 MCP 호출이 타임아웃(기본 30초)까지 남아 돌았다.
    const { manager, sent, pending } = await hangingCallServer();
    const controller = new AbortController();

    const outcome = track(manager.executeTool("mcp_local_probe", {}, controller.signal));
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(outcome()).toBe("AbortError");
    const request = sent().find((message) => message.method === "tools/call");
    expect(sent()).toContainEqual({
      jsonrpc: "2.0",
      method: "notifications/cancelled",
      params: { requestId: request?.id, reason: expect.any(String) },
    });
    // 대기 목록과 타임아웃 타이머를 남기지 않는다.
    expect(pending()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("이미 중지된 신호로는 도구 호출을 보내지 않는다", async () => {
    const { manager, sent } = await hangingCallServer();
    const controller = new AbortController();
    controller.abort();

    const outcome = track(manager.executeTool("mcp_local_probe", {}, controller.signal));
    await vi.advanceTimersByTimeAsync(0);

    expect(outcome()).toBe("AbortError");
    expect(sent().map((message) => message.method)).not.toContain("tools/call");
  });

  it("답을 받은 호출은 중지 신호에 리스너를 남기지 않고, 나중에 중지해도 취소를 보내지 않는다", async () => {
    const process = new FakeProcess(true, { content: [{ type: "text", text: "끝" }] });
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    await manager.loadConfig(CONFIG);
    const controller = new AbortController();

    await expect(manager.executeTool("mcp_local_probe", {}, controller.signal)).resolves.toBe("끝");
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    controller.abort();

    const methods = process.stdin.write.mock.calls.map(([raw]) => (JSON.parse(String(raw)) as { method?: string }).method);
    expect(methods).not.toContain("notifications/cancelled");
  });

  it("프로세스 시작 오류는 요청 타임아웃까지 기다리지 않는다", async () => {
    const process = new FakeProcess(false);
    childProcessMocks.spawn.mockReturnValue(process);
    const manager = new McpManager();
    const loading = manager.loadConfig(CONFIG);
    process.emit("error", new Error("ENOENT"));
    await expect(loading).resolves.toEqual({ connected: [], failed: ["local"] });
    expect(manager.getStatus()).toEqual([]);
  });
});
