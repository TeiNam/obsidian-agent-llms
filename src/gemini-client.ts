import { requestUrl } from "obsidian";
import type {
  GeminiAssistantSettings,
  ToolDefinition,
  ConverseMessage,
  ConverseResult,
  ContentBlock,
  ModelInfo,
} from "./types";
import { isAbortError } from "./abort-utils";
import { buildEffortParams, attachmentMimeType, bytesToBase64 } from "./provider-utils";
import { buildSystemPrompt } from "./system-prompt";
import { noticeI18n } from "./notice-i18n";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

/** Gemini 가 돌려준 HTTP 오류. 4xx(키·할당량·요청 형식)는 다시 보내도 결과가 같다. */
class GeminiHttpError extends Error {
  constructor(readonly status: number, body: string) {
    super(`Gemini API error ${status}: ${body}`);
    this.name = "GeminiHttpError";
  }
}

function isClientError(error: unknown): boolean {
  return error instanceof GeminiHttpError && error.status >= 400 && error.status < 500;
}

/**
 * Gemini REST 응답 중 이 클라이언트가 실제로 읽는 부분만 선언한다.
 *
 * `requestUrl(...).json` 과 `JSON.parse` 는 `any` 를 돌려주므로 응답을 만지기 전에
 * 이 타입으로 한 번만 좁힌다. 서버가 다른 모양을 보내면 옵셔널 필드가 undefined 로
 * 떨어져 기존과 같은 폴백 경로를 탄다.
 */
interface GeminiPart {
  text?: string;
  thoughtSignature?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
}

interface GeminiCandidate {
  content?: { parts?: GeminiPart[] };
  finishReason?: string;
}

interface GeminiGenerateResponse {
  candidates?: GeminiCandidate[];
}

interface GeminiModelsResponse {
  models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[];
}

interface GeminiEmbedResponse {
  embedding?: { values?: number[] };
}

// Gemini API 클라이언트 (BedrockClient와 동일한 public 인터페이스)
export class GeminiClient {
  private settings: GeminiAssistantSettings;

  constructor(settings: GeminiAssistantSettings) {
    this.settings = settings;
  }

  // 설정 변경 시 업데이트
  updateSettings(settings: GeminiAssistantSettings) {
    this.settings = settings;
  }

  /**
   * 요청 헤더. 키는 URL 쿼리가 아니라 x-goog-api-key 헤더로 보낸다 —
   * URL 에 넣으면 개발자 도구의 네트워크 기록과 오류 로그에 키가 그대로 남는다.
   */
  private headers(): Record<string, string> {
    return { "Content-Type": "application/json", "x-goog-api-key": this.settings.geminiApiKey };
  }

  // 사용 가능한 모델 목록 반환
  // kind 인자는 IAiClient 인터페이스 호환을 위한 것이며, Gemini는 본 기능의 임베딩
  // 드롭다운 범위 밖이므로 kind 값과 무관하게 항상 채팅 모델만 반환한다(기존 동작 보존).
  async listModels(_kind: "chat" | "embedding" = "chat"): Promise<ModelInfo[]> {
    try {
      const url = `${GEMINI_BASE}/models`;
      const resp = await requestUrl({ url, method: "GET", headers: this.headers() });
      const data = resp.json as GeminiModelsResponse;
      if (!data.models) return [];

      const models: ModelInfo[] = [];
      for (const m of data.models) {
        const id = (m.name ?? "").replace("models/", "");
        if (!id) continue;
        // generateContent를 지원하는 모델만 필터
        const methods = m.supportedGenerationMethods ?? [];
        if (!methods.includes("generateContent")) continue;
        // 임베딩 전용 모델 제외
        if (id.includes("embedding")) continue;
        models.push({
          modelId: id,
          modelName: m.displayName || id,
          provider: "Google",
          isProfile: false,
        });
      }

      // Gemini 3.x 채팅 모델(pro / flash / flash-lite)만 남긴다.
      // 이미지 생성(nano banana, *-image), 오디오/TTS/live, 임베딩 등 비채팅 모델은 제외한다.
      const NON_CHAT = /(image|nano|imagen|tts|audio|live|vision|embedding|aqa|learnlm)/;
      return models
        .filter((m) => {
          const id = m.modelId;
          // 3.x 계열만 (gemini-3-...)
          if (!/^gemini-3/.test(id)) return false;
          // 이미지/오디오/임베딩 등 비채팅 모델 제외
          if (NON_CHAT.test(id)) return false;
          // pro / flash / flash-lite 계열만 (flash-lite는 flash에 포함됨)
          return /(pro|flash)/.test(id);
        })
        .sort((a, b) => b.modelId.localeCompare(a.modelId));
    } catch (e) {
      console.error("모델 목록 조회 실패:", e);
      return [];
    }
  }

  // ConverseMessage → Gemini contents 변환
  private convertMessages(messages: ConverseMessage[]): unknown[] {
    const contents: unknown[] = [];
    for (const msg of messages) {
      const role = msg.role === "assistant" ? "model" : "user";
      const parts: unknown[] = [];

      for (const block of msg.content) {
        if (typeof block === "object" && block !== null) {
          const b = block as Record<string, unknown>;
          if ("text" in b && typeof b.text === "string") {
            const textPart: Record<string, unknown> = { text: b.text };
            // 텍스트 파트의 thoughtSignature 보존 (Gemini 3.x 권장)
            if (b.thoughtSignature) {
              textPart.thoughtSignature = b.thoughtSignature;
            }
            parts.push(textPart);
          } else if ("image" in b || "document" in b) {
            // 바이너리 첨부 → inlineData. 이 분기가 없으면 블록이 어느 조건에도 걸리지
            // 않아 조용히 사라지고, 사용자는 모델이 첨부를 봤다고 오해한다.
            //
            // Gemini는 이미지와 PDF를 inlineData로 받는다. Office 문서는 지원하지 않아
            // 첨부 단계에서 이미 거절된다(supportsAttachmentFormat).
            const inner = (b.image ?? b.document) as Record<string, unknown> | undefined;
            const source = inner?.source as Record<string, unknown> | undefined;
            const bytes = source?.bytes;
            const mimeType = attachmentMimeType(
              typeof inner?.format === "string" ? inner.format : ""
            );
            if (bytes instanceof Uint8Array && bytes.length > 0 && mimeType !== null) {
              parts.push({ inlineData: { mimeType, data: bytesToBase64(bytes) } });
            }
          } else if ("toolResult" in b) {
            // 도구 결과 → functionResponse
            const tr = b.toolResult as Record<string, unknown>;
            const resultContent = tr.content as unknown[];
            let responseText = "";
            if (Array.isArray(resultContent)) {
              for (const rc of resultContent) {
                if (typeof rc !== "object" || rc === null || !("text" in rc)) continue;
                const { text } = rc;
                if (typeof text === "string") responseText += text;
              }
            }
            // Gemini functionResponse.name은 도구 이름이어야 함
            // Bedrock toolUseId에 Gemini에서는 도구 이름이 들어감
            parts.push({
              functionResponse: {
                name: (tr.name as string) || (tr.toolUseId as string) || "unknown",
                response: { result: responseText },
              },
            });
          } else if ("toolUse" in b) {
            // 도구 호출 → functionCall (어시스턴트 메시지에서)
            const tu = b.toolUse as Record<string, unknown>;
            const fc: Record<string, unknown> = {
              functionCall: {
                name: tu.name,
                args: tu.input || {},
              },
            };
            // Gemini 3.x thought signature 보존 (필수)
            if (tu.thoughtSignature) {
              fc.thoughtSignature = tu.thoughtSignature;
            }
            parts.push(fc);
          }
        }
      }

      if (parts.length > 0) {
        contents.push({ role, parts });
      }
    }
    return contents;
  }

  // ToolDefinition → Gemini functionDeclarations 변환
  private convertTools(tools: ToolDefinition[]): unknown[] {
    const declarations = tools.map((t) => {
      const params = this.convertSchema(t.input_schema);
      const decl: Record<string, unknown> = {
        name: t.name,
        description: t.description,
      };
      // 파라미터가 있는 경우에만 포함 (빈 properties 방지)
      const props = params.properties as Record<string, unknown> | undefined;
      if (props && Object.keys(props).length > 0) {
        decl.parameters = params;
      }
      return decl;
    });
    return [{ functionDeclarations: declarations }];
  }

  // JSON Schema → Gemini 호환 스키마 변환
  private convertSchema(schema: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    if (schema.type) result.type = (schema.type as string).toUpperCase();
    if (schema.description) result.description = schema.description;
    if (schema.properties) {
      const props: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(schema.properties as Record<string, unknown>)) {
        props[key] = this.convertSchema(val as Record<string, unknown>);
      }
      result.properties = props;
    }
    if (schema.required) result.required = schema.required;
    if (schema.items) result.items = this.convertSchema(schema.items as Record<string, unknown>);
    if (schema.enum) result.enum = schema.enum;
    return result;
  }

  // 스트리밍 채팅 (Gemini streamGenerateContent)
  async converse(
    messages: ConverseMessage[],
    tools?: ToolDefinition[],
    onTextDelta?: (text: string) => void,
    abortSignal?: AbortSignal,
    webSearch = false
  ): Promise<ConverseResult> {
    const fullSystemPrompt = buildSystemPrompt(this.settings);

    const contents = this.convertMessages(messages);
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: this.settings.maxTokens,
    };
    // 추론 강도(thinkingConfig.thinkingLevel)를 병합한다.
    // 미지원 모델에서는 빈 객체이므로 파라미터가 생략된다.
    Object.assign(
      generationConfig,
      buildEffortParams("gemini", this.settings.chatModel, this.settings.effort)
    );
    const body: Record<string, unknown> = {
      contents,
      systemInstruction: { parts: [{ text: fullSystemPrompt }] },
      generationConfig,
    };

    // 도구 목록 구성: 함수 도구(custom tools)와 내장 google_search를 함께 전달할 수 있다.
    // (Gemini는 built-in 도구와 function calling 조합을 단일 요청에서 지원한다.)
    const toolList: unknown[] = [];
    if (tools && tools.length > 0) {
      toolList.push(...this.convertTools(tools));
      // 도구 호출 모드를 AUTO로 설정하여 적극적으로 function calling 수행
      body.tool_config = { function_calling_config: { mode: "AUTO" } };
    }
    if (webSearch) {
      // 네이티브 웹서치(Google Search grounding) 활성화
      toolList.push({ google_search: {} });
    }
    if (toolList.length > 0) {
      body.tools = toolList;
    }

    const model = this.settings.chatModel;
    let streamedText = false;
    const handleTextDelta = (text: string): void => {
      streamedText = true;
      onTextDelta?.(text);
    };

    // 스트리밍 시도
    try {
      return await this.streamGenerate(model, body, handleTextDelta, abortSignal);
    } catch (error) {
      // 사용자 중지(abort)는 폴백(nonStreamGenerate)으로 흘려보내지 않고 즉시 전파
      if (isAbortError(error, abortSignal)) throw error;
      // 4xx(잘못된 키·할당량 초과)는 다시 보내도 같다. 다시 보내면 진짜 오류 메시지가 가려진다.
      if (isClientError(error)) throw error;
      // 이미 화면에 일부 텍스트를 보낸 뒤 전체 응답을 다시 요청하면 같은 답이 중복된다.
      if (streamedText) throw error;
      return await this.nonStreamGenerate(model, body, onTextDelta);
    }
  }

  // 스트리밍 호출 (SSE)
  // 심사 참고: Obsidian의 requestUrl은 SSE(Server-Sent Events) 스트리밍을 지원하지 않으므로
  // fetch API를 직접 사용. 비스트리밍 호출(nonStreamGenerate)은 requestUrl을 사용함.
  private async streamGenerate(
    model: string,
    body: Record<string, unknown>,
    onTextDelta?: (text: string) => void,
    abortSignal?: AbortSignal
  ): Promise<ConverseResult> {
    const url = `${GEMINI_BASE}/models/${model}:streamGenerateContent?alt=sse`;

    // requestUrl 대신 fetch를 쓰는 이유: streamGenerateContent(alt=sse)는 SSE
    // 스트림이고 아래에서 body.getReader()로 점진적으로 읽는다. requestUrl은 응답을
    // 전부 버퍼링하므로 스트리밍이 불가능하다.
    const response = await window.fetch(url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    if (!response.ok) {
      throw new GeminiHttpError(response.status, await response.text());
    }

    const contentBlocks: ContentBlock[] = [];
    let fullText = "";
    let stopReason = "end_turn";
    // 텍스트 파트의 마지막 thoughtSignature 추적 (Gemini 3.x 권장 보존)
    let lastTextThoughtSignature: string | undefined;

    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response body");

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      // 루프 진입 시 중지 신호를 능동 확인하고 reader를 취소하여 즉시 종료
      if (abortSignal?.aborted) {
        await reader.cancel().catch(() => {});
        break;
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;

        try {
          const chunk = JSON.parse(jsonStr) as GeminiGenerateResponse;
          const candidate = chunk.candidates?.[0];
          if (!candidate) continue;

          const parts = candidate.content?.parts;
          if (!parts) continue;

          for (const part of parts) {
            if (part.text) {
              fullText += part.text;
              onTextDelta?.(part.text);
            }
            // 텍스트 파트(빈 텍스트 포함)의 thoughtSignature 추적
            if ("text" in part && part.thoughtSignature) {
              lastTextThoughtSignature = part.thoughtSignature;
            }
            if (part.functionCall) {
              const toolBlock: ContentBlock = {
                type: "tool_use",
                toolUseId: part.functionCall.name || `call_${Date.now()}`,
                name: part.functionCall.name ?? "",
                input: part.functionCall.args ?? {},
              };
              // Gemini 3.x thought signature 보존 (function calling 시 필수)
              if (part.thoughtSignature) {
                (toolBlock).thoughtSignature = part.thoughtSignature;
              }
              contentBlocks.push(toolBlock);
            }
          }

          // 종료 이유 확인
          if (candidate.finishReason) {
            const reason = candidate.finishReason;
            if (reason === "STOP") stopReason = "end_turn";
            else if (reason === "MAX_TOKENS") stopReason = "max_tokens";
            else stopReason = reason;
          }
        } catch {
          // JSON 파싱 실패 무시
        }
      }
    }

    if (fullText) {
      const textBlock: ContentBlock = { type: "text", text: fullText };
      // 텍스트 파트의 thoughtSignature 보존 (Gemini 3.x 권장)
      if (lastTextThoughtSignature) {
        (textBlock).thoughtSignature = lastTextThoughtSignature;
      }
      contentBlocks.unshift(textBlock);
    }

    // Gemini는 function call 시에도 finishReason이 STOP일 수 있음
    // contentBlocks에 tool_use가 있으면 stopReason을 "tool_use"로 강제 설정
    const hasToolUse = contentBlocks.some((b) => b.type === "tool_use");
    if (hasToolUse) {
      stopReason = "tool_use";
    }

    return { contentBlocks, stopReason };
  }


  // 비스트리밍 호출 (requestUrl 사용, 스트리밍 실패 시 폴백)
  private async nonStreamGenerate(
    model: string,
    body: Record<string, unknown>,
    onTextDelta?: (text: string) => void
  ): Promise<ConverseResult> {
    const url = `${GEMINI_BASE}/models/${model}:generateContent`;

    const resp = await requestUrl({
      url,
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });

    const data = resp.json as GeminiGenerateResponse;
    const contentBlocks: ContentBlock[] = [];
    let stopReason = "end_turn";

    const candidate = data.candidates?.[0];
    if (candidate) {
      const parts = candidate.content?.parts;
      if (parts) {
        for (const part of parts) {
          if (part.text) {
            const textBlock: ContentBlock = { type: "text", text: part.text };
            // 텍스트 파트의 thoughtSignature 보존 (Gemini 3.x 권장)
            if (part.thoughtSignature) {
              (textBlock).thoughtSignature = part.thoughtSignature;
            }
            contentBlocks.push(textBlock);
            onTextDelta?.(part.text);
          }
          if (part.functionCall) {
            const toolBlock: ContentBlock = {
              type: "tool_use",
              toolUseId: part.functionCall.name || `call_${Date.now()}`,
              name: part.functionCall.name ?? "",
              input: part.functionCall.args ?? {},
            };
            // Gemini 3.x thought signature 보존 (function calling 시 필수)
            if (part.thoughtSignature) {
              (toolBlock).thoughtSignature = part.thoughtSignature;
            }
            contentBlocks.push(toolBlock);
          }
        }
      }

      if (candidate.finishReason) {
        const reason = candidate.finishReason;
        if (reason === "STOP") stopReason = "end_turn";
        else if (reason === "MAX_TOKENS") stopReason = "max_tokens";
        else stopReason = reason;
      }
    }

    // Gemini는 function call 시에도 finishReason이 STOP일 수 있음
    const hasToolUse = contentBlocks.some((b) => b.type === "tool_use");
    if (hasToolUse) {
      stopReason = "tool_use";
    }

    return { contentBlocks, stopReason };
  }

  // Gemini 임베딩 생성
  async getEmbedding(text: string): Promise<number[]> {
    // 텍스트 길이 제한
    const truncated = text.slice(0, 20000);
    const model = this.settings.embeddingModel;
    const url = `${GEMINI_BASE}/models/${model}:embedContent`;

    const resp = await requestUrl({
      url,
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        model: `models/${model}`,
        content: { parts: [{ text: truncated }] },
      }),
    });

    const data = resp.json as GeminiEmbedResponse;
    const values = data.embedding?.values;
    if (!values) {
      throw new Error(noticeI18n(this.settings.language).errNoEmbeddingVector("Gemini"));
    }
    return values;
  }

  /**
   * 경량 converse 호출 (시스템 프롬프트/스킬 없이, 낮은 maxTokens)
   * 분류, 요약 등 간단한 작업에 사용
   */
  async converseLight(
    userText: string,
    systemText = "You are a helpful assistant. Respond only in JSON.",
    maxTokens = 1024
  ): Promise<{ text: string }> {
    const model = this.settings.chatModel;
    const url = `${GEMINI_BASE}/models/${model}:generateContent`;

    // 분류·요약은 짧고 결정적인 출력이 바람직하므로 최저 강도를 쓴다.
    const lightGenConfig: Record<string, unknown> = {
      maxOutputTokens: maxTokens,
      ...buildEffortParams("gemini", model, "minimal"),
    };

    const resp = await requestUrl({
      url,
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: userText }] }],
        systemInstruction: { parts: [{ text: systemText }] },
        generationConfig: lightGenConfig,
      }),
    });

    const data = resp.json as GeminiGenerateResponse;
    const parts = data.candidates?.[0]?.content?.parts;
    for (const part of parts ?? []) {
      if (part.text) return { text: part.text };
    }
    throw new Error(noticeI18n(this.settings.language).errNoResponseText("Gemini"));
  }
}
