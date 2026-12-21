// 보낼 대화 만들기 — 대화 기록에 첨부·열린 노트·웹 검색 안내를 붙인 API 호출용 복사본
//
// 대화 기록 원본은 바꾸지 않는다. 컨텍스트 윈도우를 넘지 않도록 오래된 메시지를 덜어내는 것도 여기서 한다.
// 웹 검색을 켤 수 있는지(네이티브 검색 또는 검색용 MCP)도 여기서 본다.

import { Notice } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ChatMessage, ConverseMessage, GeminiAssistantSettings, ToolDefinition } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { contextWindowFor, estimateTextTokens, maxOutputTokensFor, messageTokenBudget, trimConversationHistory } from "./token-trimmer";
import { buildSystemPrompt } from "./system-prompt";
import { attachmentShownLengths, readLimitsFor, type ReadLimits } from "./note-reader";
import { activeChatModelId, supportsAttachmentFormat } from "./provider-utils";
import { messageTextForModel } from "./chat-memory";
import { knownOllamaContext, ollamaAnswerTokens } from "./ollama-context";

export interface ContextPrefixInput {
  webSearchEnabled: boolean;
  attachedFiles: ReadonlyMap<string, string>;
  /** 자동으로 붙은 열린 노트의 경로. 없으면 null */
  autoAttachedPath: string | null;
  /** 첨부마다, 그리고 모두 합쳐 보낼 글자 수 상한(chatReadLimits) */
  limits: ReadLimits;
  t: ViewLang;
}

/** 보낸 순간의 대화와 첨부. 답을 준비하는 사이(Ollama 문맥 감지) 다른 노트를 열어도 요청이 바뀌지 않게 잡아 둔다. */
export interface SentRequest {
  messages: readonly ChatMessage[];
  attachedFiles: ReadonlyMap<string, string>;
  autoAttachedPath: string | null;
  attachedBinaryFiles: ReadonlyMap<string, ArrayBuffer>;
}

export interface ConverseMessagesInput {
  messages: readonly ChatMessage[];
  /** buildContextPrefix 결과. 빈 문자열이면 붙이지 않는다 */
  contextPrefix: string;
  attachedBinaryFiles: ReadonlyMap<string, ArrayBuffer>;
  backend: GeminiAssistantSettings["aiBackend"];
  t: ViewLang;
}

/** 지금 고른 채팅 모델의 컨텍스트 한도(토큰). 대화 자르기와 사용량 링이 같은 값을 쓴다. */
export function getModelContextWindow(settings: GeminiAssistantSettings): number {
  // Ollama 는 서버가 모델을 띄운 문맥 길이가 한도다. 답하기 전에 읽어 둔 값이 있으면 그것을 쓴다.
  const detected = settings.aiBackend === "ollama" ? knownOllamaContext(settings.ollamaChatModel) : null;
  return detected ?? contextWindowFor(activeChatModelId(settings));
}

/** 지금 고른 채팅 모델의 최대 출력(토큰). 입력 예산에서 답의 몫으로 뺀다(Ollama 는 요청에도 싣는다). */
function modelMaxOutputTokens(settings: GeminiAssistantSettings): number {
  if (settings.aiBackend === "ollama") return ollamaAnswerTokens(settings.ollamaChatModel);
  return maxOutputTokensFor(activeChatModelId(settings));
}

/**
 * Ollama 가 띄운 문맥이 지시문과 도구 설명도 다 담지 못하면(4K·8K 같은 길이. Ollama 기본값은 GPU 메모리 24GB 미만에서 4K) 그 길이, 아니면 null.
 * 그대로 보내면 서버가 앞쪽을 잘라 모델은 그 일부만 본다. 채팅 창이 고칠 길을 알린다.
 */
export function smallOllamaContext(settings: GeminiAssistantSettings, budgetTokens: number): number | null {
  if (settings.aiBackend !== "ollama" || budgetTokens > 0) return null;
  return knownOllamaContext(settings.ollamaChatModel);
}

/** 대화 메시지에 쓸 수 있는 토큰. 대화 자르기와 노트 읽기 한도가 같은 값에서 나온다. 시스템 프롬프트는 실제 크기만큼 뺀다. */
export function chatTokenBudget(settings: GeminiAssistantSettings, tools: readonly ToolDefinition[]): number {
  const systemTokens = estimateTextTokens(buildSystemPrompt(settings));
  return messageTokenBudget(tools, getModelContextWindow(settings), modelMaxOutputTokens(settings), systemTokens);
}

/** 고른 모델의 문맥에 맞춘 노트·첨부 읽기 한도. 도구 정의 몫은 빼지 않는다(어림값이라 차이가 작다). */
export function chatReadLimits(settings: GeminiAssistantSettings): ReadLimits {
  return readLimitsFor(chatTokenBudget(settings, []));
}

/**
 * 오래된 메시지를 덜어내, 이번 답의 도구 결과가 들어갈 자리(read_notes 한 번 몫)를 남긴다.
 * 예전에는 지난 대화가 대화 예산을 다 채울 수 있어, 긴 세션에서 노트를 읽자마자 문맥 한도에 닿았다.
 * 핵심 로직은 token-trimmer.ts에 분리되어 있습니다.
 */
export function trimMessages(
  messages: ConverseMessage[],
  tools: ToolDefinition[],
  settings: GeminiAssistantSettings,
): void {
  const budget = chatTokenBudget(settings, tools);
  // 읽기 몫은 많아야 예산의 절반이다. 작은 문맥(Ollama 16K, MCP 도구가 많은 32K)에서는 그 몫이 예산을 넘어 지난 대화가 다 빠졌다.
  const readRoom = Math.min(chatReadLimits(settings).bundleChars, Math.floor(Math.max(0, budget) / 2));
  trimConversationHistory(messages, budget - readRoom);
}

// 메시지에 첨부 파일 컨텍스트 주입
export function buildContextPrefix({ webSearchEnabled, attachedFiles, autoAttachedPath, limits, t }: ContextPrefixInput): string {
  const parts: string[] = [];

  // 웹 서치 활성화 시 지시 추가
  if (webSearchEnabled) {
    parts.push(t.webSearchHint);
  }

  // 첨부 파일 컨텍스트
  const shownLengths = attachmentShownLengths(attachedFiles, limits);
  for (const [path, content] of attachedFiles) {
    // 자동 마운트된 현재 노트는 "열린 노트" 라벨로 구분
    const label = path === autoAttachedPath
      ? t.activeNoteLabel(path)
      : t.attachedFileLabel(path);
    // 한도를 넘으면 앞부분만 보낸다. 잘린 사실을 적지 않으면 모델은 전체를 본 것처럼 답한다.
    const shown = shownLengths.get(path) ?? content.length;
    const truncatedNote = shown < content.length ? `\n${t.attachmentTruncated(shown, content.length)}` : "";
    parts.push(`${label}\n${content.slice(0, shown)}${truncatedNote}`);
  }

  if (parts.length === 0) return "";
  return parts.join("\n\n") + "\n\n---\n\n";
}

// 연결된 MCP 중 웹 서치용(fetch/exa/brave) 도구가 하나라도 있는지 확인
export function hasWebSearchMcp(plugin: Pick<GeminiAssistantPlugin, "mcpManager">): boolean {
  const KEYWORDS = ["fetch", "exa", "brave"];
  const tools = plugin.mcpManager?.getAllTools() ?? [];
  return tools.some((t) => {
    const hay = `${t._mcpServer ?? ""} ${t._mcpToolName ?? ""} ${t.name}`.toLowerCase();
    return KEYWORDS.some((k) => hay.includes(k));
  });
}

// 현재 백엔드가 네이티브 웹서치를 지원하는지 (Gemini = Google Search grounding)
export function backendHasNativeWebSearch(plugin: Pick<GeminiAssistantPlugin, "settings">): boolean {
  return plugin.settings.aiBackend === "gemini";
}

/**
 * API 호출용 대화 복사본을 만든다. 원본 messages 는 바꾸지 않는다.
 *
 * 첨부 노트·열린 노트·웹 검색 안내는 보낼 때마다 여기서 붙인다. 재생성도 이 길을 지나므로
 * 처음 보낼 때와 같은 컨텍스트를 받는다(예전에는 재생성이 질문만 다시 보냈다).
 * 지난 턴의 도구·첨부 기록은 그 턴의 글로 펼친다(chat-memory.ts). trimMessages 는 펼친 글을 센다.
 */
export function buildConverseMessages({
  messages,
  contextPrefix,
  attachedBinaryFiles,
  backend,
  t,
}: ConverseMessagesInput): ConverseMessage[] {
  // 컨텍스트 접두사는 마지막 사용자 메시지의 복사본에만 붙인다.
  const converseMessages: ConverseMessage[] = messages.map((m, i) => {
    const text = messageTextForModel(m, t);
    return {
      role: m.role,
      content: [{ text: (contextPrefix && i === messages.length - 1 && m.role === "user") ? contextPrefix + text : text }],
    };
  });

  // 바이너리 첨부 파일을 마지막 user 메시지에 추가.
  //
  // 첨부 후 백엔드를 전환했을 수 있으므로 전송 시점에 한 번 더 확인한다.
  // addLocalFile의 게이팅만으로는 "Bedrock에서 이미지 첨부 → Gemini로 전환 → 전송"
  // 경로를 막지 못하고, 그 경로에서 블록은 변환기에서 조용히 사라진다.
  if (attachedBinaryFiles.size > 0 && converseMessages.length > 0) {
    const lastUserIdx = converseMessages.length - 1;
    const dropped: string[] = [];

    for (const [path, data] of attachedBinaryFiles) {
      const ext = path.split(".").pop()?.toLowerCase() || "";
      // 첨부 후 백엔드를 전환했을 수 있다. 전환 경로는 첨부 게이팅을 이미 통과한
      // 상태이므로 전송 시점에 형식별로 다시 판정해야 한다.
      if (!supportsAttachmentFormat(backend, ext)) {
        dropped.push(path);
        continue;
      }
      if (converseMessages[lastUserIdx].role !== "user") continue;
      const block = buildBinaryContentBlock(path, ext, data);
      if (block) {
        converseMessages[lastUserIdx].content.unshift(block);
      }
    }

    if (dropped.length > 0) {
      new Notice(t.binaryDropped(dropped.join(", ")));
    }
  }

  return converseMessages;
}

// 바이너리 파일을 Converse API 콘텐츠 블록으로 변환
function buildBinaryContentBlock(
  path: string,
  ext: string,
  data: ArrayBuffer
): unknown {
  const bytes = new Uint8Array(data);

  // 이미지 파일
  const imageFormats: Record<string, string> = {
    png: "png",
    jpg: "jpeg",
    jpeg: "jpeg",
    gif: "gif",
    webp: "webp",
  };
  if (imageFormats[ext]) {
    return {
      image: {
        format: imageFormats[ext],
        source: { bytes },
      },
    };
  }

  // 문서 파일
  const docFormats: Record<string, string> = {
    pdf: "pdf",
    doc: "doc",
    docx: "docx",
    xls: "xls",
    xlsx: "xlsx",
  };
  if (docFormats[ext]) {
    const name = path.split("/").pop()?.replace(/\.[^.]+$/, "") || "document";
    return {
      document: {
        format: docFormats[ext],
        name: name.replace(/[^a-zA-Z0-9가-힣_\-\s]/g, "_").substring(0, 200),
        source: { bytes },
      },
    };
  }

  return null;
}
