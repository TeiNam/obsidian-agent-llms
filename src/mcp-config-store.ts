// MCP 서버 설정 파일(플러그인 폴더의 mcp.json)을 읽고 쓴다.
// 플러그인 폴더는 설정 폴더(.obsidian) 아래라 Vault API 캐시에 없으므로 adapter 를 직접 쓴다.

import type { App } from "obsidian";
import { BRANDING } from "./branding";
import type { McpManager } from "./mcp-client";
import type { Locale } from "./types";

const MCP_CONFIG_FILE = "mcp.json";

// 신규 사용자를 위한 기본 MCP 설정 템플릿 (웹서치 fetch/brave/exa).
// 설정 파일이 없을 때 편집창에 미리 채워주는 용도이며, 저장 전까지는 자동 연결되지 않는다.
// API 키가 필요한 서버는 "your api key" 플레이스홀더를 실제 키로 교체해야 한다.
//
// time 서버는 빼두었다. buildSystemPrompt가 매 요청마다 로컬 날짜·시각을 프롬프트에
// 실어주므로, 같은 정보를 위해 컨테이너를 띄우고 도구 호출 왕복을 더할 이유가 없다.
export const DEFAULT_MCP_CONFIG = {
  mcpServers: {
    fetch: {
      command: "docker",
      args: ["run", "-i", "--rm", "mcp/fetch"],
    },
    "brave-search": {
      command: "docker",
      args: ["run", "-i", "--rm", "-e", "BRAVE_API_KEY", "docker.io/mcp/brave-search"],
      env: { BRAVE_API_KEY: "your api key" },
    },
    exa: {
      command: "docker",
      args: ["run", "-i", "--rm", "-e", "EXA_API_KEY", "mcp/exa"],
      env: { EXA_API_KEY: "your api key" },
    },
  },
};

export interface McpConnectResult {
  connected: string[];
  failed: string[];
}

function mcpConfigPath(app: App): string {
  return `${app.vault.configDir}/plugins/${BRANDING.pluginId}/${MCP_CONFIG_FILE}`;
}

/** 설정 파일이 있으면 읽어 서버에 연결한다. 모바일처럼 매니저가 없으면 아무것도 하지 않는다. */
export async function connectMcpServers(
  app: App,
  manager: McpManager | null,
  locale: Locale
): Promise<McpConnectResult> {
  if (!manager) return { connected: [], failed: [] };
  const configPath = mcpConfigPath(app);
  try {
    if (await app.vault.adapter.exists(configPath)) {
      const data = await app.vault.adapter.read(configPath);
      return await manager.loadConfig(data, locale);
    }
  } catch (error) {
    console.error("MCP 설정 로드 실패:", error);
  }
  return { connected: [], failed: [] };
}

export async function writeMcpConfig(app: App, configJson: string): Promise<void> {
  try {
    await app.vault.adapter.write(mcpConfigPath(app), configJson);
  } catch (error) {
    console.error("MCP 설정 저장 실패:", error);
    throw error;
  }
}

/** 설정 파일의 글. 없거나 읽지 못하면 기본 템플릿을 돌려준다. */
export async function readMcpConfigText(app: App): Promise<string> {
  const configPath = mcpConfigPath(app);
  try {
    if (await app.vault.adapter.exists(configPath)) {
      return await app.vault.adapter.read(configPath);
    }
  } catch {
    // 파일 없으면 기본값
  }
  return JSON.stringify(DEFAULT_MCP_CONFIG, null, 2);
}
