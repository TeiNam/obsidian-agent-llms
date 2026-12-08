import type { ChildProcess } from "child_process";
import { Platform } from "obsidian";
import type { ToolDefinition } from "./types";
import { BRANDING } from "./branding";
import { formatToolError } from "./tool-failure-tracker";
import { noticeI18n } from "./notice-i18n";
import { toolI18n } from "./tool-result-i18n";
import { getErrorMessage } from "./error-utils";
import { isAbortError } from "./abort-utils";
import type { Locale } from "./types";

// Node 내장 모듈은 PC에만 있다. 번들이 cjs라 import()는 그대로 남아 실패하므로 require로 불러온다.
const node = Platform.isDesktopApp
  ? {
      childProcess: require("child_process") as typeof import("child_process"),
      path: require("path") as typeof import("path"),
    }
  : null;
// McpManager는 PC에서만 만들어지므로 모바일에서는 이 오류에 닿지 않는다.
const DESKTOP_ONLY = "MCP servers run on desktop only.";
// notifications/cancelled 에 싣는 사유. 서버 로그에만 남는다.
const CANCEL_REASON = "The user stopped the response.";

/** 중지된 요청을 거부할 오류. 신호의 사유(보통 AbortError)를 그대로 쓴다 — isAbortError 가 알아본다. */
function abortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason;
  return reason instanceof Error ? reason : new DOMException(CANCEL_REASON, "AbortError");
}

/** PATH 구분자로 빈 항목 없이 결합한다. */
export function joinSearchPath(paths: readonly string[], separator: string): string {
  return paths.filter(Boolean).join(separator);
}

/** 실행 경로·로케일·임시 폴더만 상속한다. 서버별 비밀값은 config.env로 명시한다. */
export function buildMcpEnvironment(
  overrides: Record<string, string> = {},
  parent: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const allowed = new Set([
    "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
    "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "PATHEXT",
    "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "LC_CTYPE",
  ]);
  const env: NodeJS.ProcessEnv = {};
  if (!node) throw new Error(DESKTOP_ONLY);
  const path = platform === "win32" ? node.path.win32 : node.path.posix;
  const keyOf = (key: string) => platform === "win32" ? key.toUpperCase() : key;
  for (const [key, value] of Object.entries(parent)) {
    const normalized = keyOf(key);
    if (allowed.has(normalized) && value !== undefined) env[normalized] = value;
  }
  const homeDir = env.HOME || env.USERPROFILE;
  env.PATH = joinSearchPath([
    ...(platform === "win32" ? [] : ["/usr/local/bin", "/opt/homebrew/bin"]),
    ...(homeDir ? [path.join(homeDir, ".local", "bin"), path.join(homeDir, ".cargo", "bin")] : []),
    env.PATH || (platform === "win32" ? "" : "/usr/bin:/bin"),
  ], platform === "win32" ? ";" : ":");
  for (const [key, value] of Object.entries(overrides)) env[keyOf(key)] = value;
  return env;
}

// MCP 서버 설정 타입
export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  disabled?: boolean;
}

export interface McpConfig {
  mcpServers: Record<string, McpServerConfig>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * MCP 설정 JSON을 실제 사용 가능한 구조인지 검증한다.
 *
 * 여기서 던지는 메시지는 MCP 설정 모달에 그대로 표시되므로 사용자 언어를 따른다.
 * (도구 실행 경로의 오류 문구는 LLM이 읽는 값이라 번역하지 않는다 — formatToolError 참조.)
 */
export function parseMcpConfig(configJson: string, locale?: Locale): McpConfig {
  const t = noticeI18n(locale);
  const parsed: unknown = JSON.parse(configJson);
  if (!isRecord(parsed) || !isRecord(parsed.mcpServers)) {
    throw new Error(t.mcpConfigNeedsServers);
  }

  for (const [name, raw] of Object.entries(parsed.mcpServers)) {
    if (name.trim() === "") throw new Error(t.mcpConfigEmptyName);
    if (!isRecord(raw)) throw new Error(t.mcpConfigNotObject(name));
    if (typeof raw.command !== "string" || raw.command.trim() === "") {
      throw new Error(t.mcpConfigBadCommand(name));
    }
    if (raw.args !== undefined && (!Array.isArray(raw.args) || !raw.args.every((v) => typeof v === "string"))) {
      throw new Error(t.mcpConfigBadArgs(name));
    }
    if (raw.env !== undefined) {
      if (!isRecord(raw.env) || !Object.values(raw.env).every((v) => typeof v === "string")) {
        throw new Error(t.mcpConfigBadEnv(name));
      }
    }
    if (raw.disabled !== undefined && typeof raw.disabled !== "boolean") {
      throw new Error(t.mcpConfigBadDisabled(name));
    }
  }

  return parsed as unknown as McpConfig;
}

// MCP JSON-RPC 메시지 타입
interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

// MCP 도구 정의 (서버에서 반환)
interface McpToolDef {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/** 결과가 이보다 길면 잘라서 대화에 넣는다. 이미지처럼 텍스트가 아닌 결과는 JSON 으로 들어가 수 MB 가 된다. */
export const MCP_RESULT_MAX_CHARS = 100_000;

/** 긴 결과를 앞부분만 남기고 잘렸다는 표시를 붙인다. 이모지 같은 글자를 반으로 쪼개지 않는다. */
export function capMcpResult(text: string, note: (total: number, kept: number) => string): string {
  if (text.length <= MCP_RESULT_MAX_CHARS) return text;
  const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
  const end = isHighSurrogate(text.charCodeAt(MCP_RESULT_MAX_CHARS - 1)) ? MCP_RESULT_MAX_CHARS - 1 : MCP_RESULT_MAX_CHARS;
  return `${text.slice(0, end)}\n\n${note(text.length, end)}`;
}

/** 텍스트 외 이미지·리소스 블록도 버리지 않고 JSON으로 보존한다. */
export function formatMcpToolResult(result: unknown): string {
  // JSON.stringify 는 undefined·함수·심볼에서 undefined 를 돌려주므로 빈 문자열로 떨어뜨린다.
  if (!isRecord(result)) return JSON.stringify(result) ?? "";

  const parts: string[] = [];
  if (Array.isArray(result.content)) {
    for (const block of result.content) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        parts.push(block.text);
      } else {
        const serialized = JSON.stringify(block);
        if (serialized !== undefined) parts.push(serialized);
      }
    }
  }
  if (result.structuredContent !== undefined) {
    const serialized = JSON.stringify(result.structuredContent);
    if (serialized !== undefined) parts.push(serialized);
  }
  return parts.filter((part): part is string => typeof part === "string" && part !== "").join("\n")
    || JSON.stringify(result)
    || "";
}

/** MCP stdio 전송 규격: JSON-RPC 메시지 하나를 한 줄로 보낸다. */
export function encodeMcpStdioMessage(message: unknown): string {
  return `${JSON.stringify(message)}\n`;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: number;
  /** 중지 신호에 건 리스너를 뗀다 */
  detach: () => void;
}

// 단일 MCP 서버 연결
class McpServerConnection {
  readonly name: string;
  private config: McpServerConfig;
  private process: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private buffer = "";
  private _tools: ToolDefinition[] = [];
  private _connected = false;
  // MCP 요청 타임아웃 (밀리초)
  private _timeoutMs = 30000;
  // 오류 문구 표시 언어 (McpManager가 주입)
  private _locale: Locale | undefined;

  // 자동 재연결 관련 속성
  private reconnectAttempts = 0;
  private static MAX_RECONNECT = 3;
  private static RECONNECT_DELAY = 5000; // 5초
  private intentionalDisconnect = false;
  private reconnectTimer: number | null = null;

  // 재연결 성공 시 호출되는 콜백 (McpManager에서 도구 목록 갱신용)
  onReconnect: (() => void) | null = null;

  constructor(name: string, config: McpServerConfig) {
    this.name = name;
    this.config = config;
  }

  // 타임아웃 설정 (초 단위 입력 → 밀리초로 변환)
  setTimeoutSeconds(seconds: number): void {
    this._timeoutMs = seconds * 1000;
  }

  /**
   * 오류 문구의 표시 언어. 이 오류들은 도구 결과로 화면에 그대로 뜨므로 번역 대상이다.
   *
   * 연결 객체는 플러그인 설정을 참조하지 않으므로 McpManager가 주입한다(타임아웃과 같은 경로).
   */
  setLocale(locale: Locale | undefined): void {
    this._locale = locale;
  }

  /** 현재 언어의 도구 결과 레이블. */
  private get t() {
    return toolI18n(this._locale);
  }

  get tools(): ToolDefinition[] {
    return this._tools;
  }

  get connected(): boolean {
    return this._connected;
  }

  // 서버 프로세스 시작 및 초기화
  async connect(): Promise<void> {
    if (this.config.disabled) return;
    if (this.intentionalDisconnect) throw new Error(this.t.mcpConnectionClosed);
    if (!node) throw new Error(DESKTOP_ONLY);
    this.buffer = "";
    // 실행 파일 탐색은 spawn의 env.PATH 처리에 맡긴다.
    const proc = node.childProcess.spawn(this.config.command, this.config.args || [], {
      stdio: ["pipe", "pipe", "pipe"],
      env: buildMcpEnvironment(this.config.env),
      shell: false,
    });
    this.process = proc;

    // stdout에서 JSON-RPC 응답 수신. 조각 경계에 걸린 여러 바이트 글자는 다음 조각과 이어서 푼다.
    const stdoutDecoder = new TextDecoder();
    proc.stdout?.on("data", (data: Uint8Array) => {
      if (this.process !== proc) return;
      this.buffer += stdoutDecoder.decode(data, { stream: true });
      this.processBuffer();
    });

    const stderrDecoder = new TextDecoder();
    proc.stderr?.on("data", (data: Uint8Array) => {
      console.error(`[MCP:${this.name}] stderr:`, stderrDecoder.decode(data, { stream: true }).trim());
    });

    proc.on("error", (err) => {
      if (this.process !== proc) return;
      console.error(`[MCP:${this.name}] 프로세스 오류:`, err);
      this._connected = false;
      this.rejectPending(err);
    });
    // 종료 중 파이프 쓰기가 실패해도 처리되지 않은 error 이벤트를 남기지 않는다.
    proc.stdin?.on("error", (err) => {
      if (this.process === proc) this.rejectPending(err);
    });

    proc.on("exit", (code) => {
      if (this.process !== proc) return;
      this._connected = false;
      this.rejectPending(new Error(this.t.mcpServerExited(code)));

      // 비정상 종료 시 자동 재연결 시도
      if (!this.intentionalDisconnect && code !== 0 && this.reconnectAttempts < McpServerConnection.MAX_RECONNECT) {
        this.reconnectAttempts++;
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (this.intentionalDisconnect) return;
          this.connect().then(() => {
            this.reconnectAttempts = 0; // 재연결 성공 시 리셋
            if (this.onReconnect) this.onReconnect();
          }).catch(() => {
            console.error(`[MCP:${this.name}] 재연결 실패 (${this.reconnectAttempts}/${McpServerConnection.MAX_RECONNECT})`);
          });
        }, McpServerConnection.RECONNECT_DELAY);
      }
    });

    // 파이프는 프로세스 시작 전 쓰기를 버퍼링한다. 시작 실패는 위 error 경로로 전달된다.
    try {
      await this.sendRequest("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: BRANDING.pluginId, version: "0.1.0" },
      });

      if (this.process !== proc || this.intentionalDisconnect) {
        throw new Error(this.t.mcpConnectionClosed);
      }
      this.sendNotification("notifications/initialized", {});
      this._connected = true;

      await this.refreshTools();
    } catch (error) {
      console.error(`[MCP:${this.name}] 초기화 실패:`, error);
      this.disconnect();
      throw error;
    }
  }

  // 도구 목록 갱신
  async refreshTools(): Promise<void> {
    const proc = this.process;
    try {
      const result = (await this.sendRequest("tools/list", {})) as { tools: McpToolDef[] };
      if (this.process !== proc) return;
      this._tools = (result.tools || []).map((t) => ({
        name: `mcp_${this.name}_${t.name}`,
        description: `[MCP:${this.name}] ${t.description || t.name}`,
        input_schema: t.inputSchema || { type: "object", properties: {} },
        _mcpServer: this.name,
        _mcpToolName: t.name,
      }));
    } catch (error) {
      if (this.process !== proc) return;
      console.error(`[MCP:${this.name}] 도구 목록 가져오기 실패:`, error);
      this._tools = [];
    }
  }

  // 도구 실행. signal 이 중지되면 호출을 취소한다.
  async callTool(originalName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const result = (await this.sendRequest("tools/call", {
      name: originalName,
      arguments: args,
    }, signal)) as { content?: unknown[]; structuredContent?: unknown; isError?: boolean };

    const text = capMcpResult(formatMcpToolResult(result), this.t.mcpResultTruncated);
    return result.isError
      ? formatToolError(
          this.t.mcpToolFailed(originalName, text || this.t.mcpToolFailedNoDetail),
          this._locale
        )
      : text;
  }

  // JSON-RPC 요청 전송. signal 이 중지되면 타임아웃을 기다리지 않고 바로 거부한다.
  private sendRequest(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.process?.stdin?.writable) {
        reject(new Error(this.t.mcpNotConnected));
        return;
      }
      if (signal?.aborted) {
        reject(abortError(signal));
        return;
      }

      const id = this.nextId++;
      const request: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
      const timer = window.setTimeout(() => {
        this.takePending(id)?.reject(new Error(this.t.mcpRequestTimeout(method)));
      }, this._timeoutMs);
      const onAbort = (): void => {
        if (!this.takePending(id)) return;
        // MCP 규격대로 서버에 작업을 멈추라고 알린다. 늦게 온 응답은 handleJsonMessage 가 버린다.
        this.sendNotification("notifications/cancelled", { requestId: id, reason: CANCEL_REASON });
        reject(abortError(signal));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, { resolve, reject, timer, detach: () => signal?.removeEventListener("abort", onAbort) });

      try {
        this.process.stdin.write(encodeMcpStdioMessage(request));
      } catch (error) {
        this.takePending(id);
        reject(error instanceof Error ? error : new Error(getErrorMessage(error)));
      }
    });
  }

  /** 대기 중인 요청을 목록에서 꺼내고 타이머와 중지 리스너를 정리한다. 이미 끝난 요청이면 undefined. */
  private takePending(id: number): PendingRequest | undefined {
    const pending = this.pending.get(id);
    if (!pending) return undefined;
    this.pending.delete(id);
    window.clearTimeout(pending.timer);
    pending.detach();
    return pending;
  }

  // JSON-RPC 알림 전송 (응답 없음)
  private sendNotification(method: string, params: Record<string, unknown>): void {
    if (!this.process?.stdin?.writable) return;
    this.process.stdin.write(encodeMcpStdioMessage({ jsonrpc: "2.0", method, params }));
  }

  // 수신 버퍼에서 완전한 메시지 파싱 (Content-Length 헤더 + raw JSON 모두 지원)
  private processBuffer(): void {
    while (this.buffer.length > 0) {
      // 1) Content-Length 헤더가 있는 경우
      const headerMatch = this.buffer.match(/^Content-Length:\s*(\d+)\r\n\r\n/i);
      if (headerMatch) {
        const contentLength = parseInt(headerMatch[1], 10);
        const bodyStart = headerMatch[0].length;
        if (this.buffer.length < bodyStart + contentLength) break;

        const body = this.buffer.slice(bodyStart, bodyStart + contentLength);
        this.buffer = this.buffer.slice(bodyStart + contentLength);
        this.handleJsonMessage(body);
        continue;
      }

      // 2) raw JSON (줄바꿈 구분)
      const newlineIdx = this.buffer.indexOf("\n");
      if (newlineIdx === -1) {
        const trimmed = this.buffer.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
          try {
            JSON.parse(trimmed);
            this.buffer = "";
            this.handleJsonMessage(trimmed);
            continue;
          } catch {
            break;
          }
        }
        break;
      }

      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);
      if (line.length === 0) continue;
      if (line.startsWith("{")) {
        this.handleJsonMessage(line);
      }
    }
  }

  // JSON-RPC 메시지 처리
  private handleJsonMessage(raw: string): void {
      try {
        const msg = JSON.parse(raw) as JsonRpcResponse;
        // 타임아웃·중지로 이미 끝난 요청에 늦게 온 응답은 버린다.
        const p = msg.id === undefined ? undefined : this.takePending(msg.id);
        if (!p) return;
        if (msg.error) {
          p.reject(new Error(this.t.mcpError(msg.error.message)));
        } else {
          p.resolve(msg.result);
        }
      } catch {
        // JSON 파싱 실패 무시
      }
    }

  // 서버 연결 종료
  disconnect(): void {
    this.intentionalDisconnect = true; // 의도적 종료 표시
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._connected = false;
    this._tools = [];
    const proc = this.process;
    this.process = null;
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      // killed는 신호 전송 여부다. 실제 종료 코드가 없으면 강제 종료를 예약한다.
      const timer = window.setTimeout(() => {
        if (proc.exitCode === null && proc.signalCode === null) {
          try { proc.kill("SIGKILL"); } catch { /* 이미 종료된 경우 */ }
        }
      }, 3000);
      proc.once("exit", () => window.clearTimeout(timer));
      try {
        // stdin을 먼저 닫아서 도커 컨테이너(-i 모드)도 정상 종료되도록 함
        proc.stdin?.end();
        proc.kill();
      } catch { /* 이미 종료된 경우 */ }
    }
    this.rejectPending(new Error(this.t.mcpConnectionClosed));
  }

  private rejectPending(error: Error): void {
    for (const id of [...this.pending.keys()]) this.takePending(id)?.reject(error);
  }
}

// MCP 서버 매니저 — 여러 서버를 관리
export class McpManager {
  private servers = new Map<string, McpServerConnection>();
  private config: McpConfig = { mcpServers: {} };
  private _timeoutSeconds = 30;
  private _locale: Locale | undefined;
  // prefixedName → serverName 매핑 (서버 이름에 _가 포함된 경우에도 정확한 라우팅 보장)
  private toolServerMap = new Map<string, string>();
  private generation = 0;

  /** 모든 서버의 오류 문구 표시 언어를 설정한다. 이후 새로 만드는 연결에도 적용된다. */
  setLocale(locale: Locale | undefined): void {
    this._locale = locale;
    for (const server of this.servers.values()) {
      server.setLocale(locale);
    }
  }

  // 모든 서버의 타임아웃 설정 (초 단위)
  setTimeout(seconds: number): void {
    this._timeoutSeconds = seconds;
    for (const server of this.servers.values()) {
      server.setTimeoutSeconds(seconds);
    }
  }

  // toolServerMap 갱신 — 서버의 도구 목록에서 prefixedName → serverName 매핑 생성
  private updateToolServerMap(): void {
    this.toolServerMap.clear();
    for (const [serverName, server] of this.servers) {
      if (!server.connected) continue;
      for (const tool of server.tools) {
        this.toolServerMap.set(tool.name, serverName);
      }
    }
  }

  // 설정 로드 및 서버 연결
  async loadConfig(configJson: string, locale?: Locale): Promise<{ connected: string[]; failed: string[] }> {
    // 여기서 setLocale()로 기존 연결에 전파하지 않는다 — 이 함수가 곧 전부 교체하므로
    // 의미가 없고, 파싱 실패로 되돌아갈 때 낡은 연결을 건드린 흔적만 남는다.
    // 새 연결은 생성 시점에 _locale을 받는다.
    if (locale !== undefined) this._locale = locale;
    const nextConfig = parseMcpConfig(configJson, locale);
    this.disconnectAll();
    const generation = this.generation;
    this.config = nextConfig;

    const connected: string[] = [];
    const failed: string[] = [];

    for (const [name, serverConfig] of Object.entries(this.config.mcpServers)) {
      if (generation !== this.generation) return { connected: [], failed: [] };
      if (serverConfig.disabled) continue;
      const conn = new McpServerConnection(name, serverConfig);
      // initialize/tools/list도 사용자 설정 타임아웃을 사용해야 한다.
      conn.setTimeoutSeconds(this._timeoutSeconds);
      conn.setLocale(this._locale);
      conn.onReconnect = () => this.updateToolServerMap();
      // 초기화 중인 연결도 중지·새 설정 로드의 종료 대상이다.
      this.servers.set(name, conn);
      try {
        await conn.connect();
        if (generation !== this.generation) {
          conn.disconnect();
          return { connected: [], failed: [] };
        }
        connected.push(name);
      } catch (error) {
        if (generation !== this.generation) return { connected: [], failed: [] };
        if (this.servers.get(name) === conn) this.servers.delete(name);
        console.error(`[MCP] ${name} 연결 실패:`, error);
        failed.push(name);
      }
    }

    // 도구 등록 후 toolServerMap 갱신
    this.updateToolServerMap();

    return { connected, failed };
  }

  // 모든 MCP 도구 목록
  getAllTools(): ToolDefinition[] {
    const tools: ToolDefinition[] = [];
    for (const server of this.servers.values()) {
      if (server.connected) tools.push(...server.tools);
    }
    return tools;
  }

  // MCP 도구 실행 (toolServerMap 기반으로 서버 라우팅 — 서버 이름에 _ 포함 시에도 정확히 동작)
  async executeTool(prefixedName: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const serverName = this.toolServerMap.get(prefixedName);
    if (!serverName) {
      return formatToolError(toolI18n(this._locale).mcpBadToolName(prefixedName), this._locale);
    }

    const server = this.servers.get(serverName);
    if (!server || !server.connected) {
      return formatToolError(toolI18n(this._locale).mcpNotConnectedTo(serverName), this._locale);
    }

    // prefixedName에서 원래 도구 이름 추출: "mcp_{serverName}_{toolName}" 형식
    const prefix = `mcp_${serverName}_`;
    const toolName = prefixedName.slice(prefix.length);

    try {
      return await server.callTool(toolName, input, signal);
    } catch (error) {
      // 중지는 도구 실패가 아니다. 부른 쪽이 취소로 표시하도록 그대로 던진다.
      if (isAbortError(error, signal)) throw error;
      return formatToolError(`MCP ${toolName}: ${(error as Error).message}`);
    }
  }

  // MCP 도구인지 확인
  isMcpTool(name: string): boolean {
    return name.startsWith("mcp_");
  }

  // 연결된 서버 상태 정보
  getStatus(): Array<{ name: string; connected: boolean; toolCount: number }> {
    const status: Array<{ name: string; connected: boolean; toolCount: number }> = [];
    for (const [name, server] of this.servers) {
      status.push({ name, connected: server.connected, toolCount: server.tools.length });
    }
    return status;
  }

  // 모든 서버 종료
  disconnectAll(): void {
    this.generation++;
    for (const server of this.servers.values()) server.disconnect();
    this.servers.clear();
    this.toolServerMap.clear();
  }
}
