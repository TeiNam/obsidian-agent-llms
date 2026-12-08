/**
 * provider-utils.ts
 *
 * 공급자 클라이언트와 설정 화면이 공유하는 부수효과 없는(pure) 정규화/판정 함수 모음.
 * 네트워크/스트리밍 등 부수효과는 각 클라이언트에 격리하고, 이 모듈은 속성 기반
 * 테스트가 가능한 순수 함수만 포함한다.
 *
 * OpenAI·Ollama 메시지·도구 형식 변환은 openai-compatible-format.ts가 맡는다.
 */

import { arrayBufferToBase64 } from "obsidian";
import type {
	EffortLevel,
	GeminiAssistantSettings,
} from "./types";

// === maxTokens 입력 정규화 ===

/** maxTokens 허용 하한(1 미만은 무의미). */
export const MIN_MAX_TOKENS = 1;
/** maxTokens 허용 상한(과도한 출력 요청으로 인한 비용/오류 방지). */
export const MAX_MAX_TOKENS = 200000;

/**
 * maxTokens 입력값을 허용 범위([MIN_MAX_TOKENS, MAX_MAX_TOKENS])로 클램프한다.
 * 정수가 아니거나 유한하지 않은 값은 호출부에서 걸러지는 것을 전제로 하되,
 * 안전을 위해 비유한 입력은 하한으로 수렴시킨다.
 */
export function clampMaxTokens(value: number): number {
	if (!Number.isFinite(value)) return MIN_MAX_TOKENS;
	return Math.max(MIN_MAX_TOKENS, Math.min(MAX_MAX_TOKENS, Math.trunc(value)));
}

// === 임베딩 구성 시그니처 ===

/**
 * 현재 설정의 임베딩 구성 시그니처(`{provider}:{embeddingModelId}`)를 계산한다.
 * 백엔드 전환 또는 임베딩 모델 변경으로 임베딩 벡터 차원/공간이 바뀌면 시그니처도 바뀐다.
 * 시그니처가 달라지면 기존 인덱스의 벡터는 새 쿼리 벡터와 차원이 달라(또는 공간이 달라)
 * 코사인 유사도가 0으로 수렴하므로, 호출부는 이 변화를 감지해 재인덱싱을 안내한다.
 */
export function embeddingSignature(settings: GeminiAssistantSettings): string {
	switch (settings.aiBackend) {
		case "bedrock":
			return `bedrock:${settings.bedrockEmbeddingModel}`;
		case "openai":
			return `openai:${settings.openaiEmbeddingModel}`;
		case "ollama":
			return `ollama:${settings.ollamaEmbeddingModel}`;
		case "gemini":
		default:
			return `gemini:${settings.embeddingModel}`;
	}
}

// === base URL 정규화/해석/검증 (Req 2.6~2.10) ===

/**
 * base URL 정규화.
 * 앞뒤 공백을 제거하고 후행 슬래시("/")를 모두 제거한다.
 * 예) "  https://api.example.com//  " → "https://api.example.com"
 */
export function normalizeBaseUrl(raw: string): string {
	// trim으로 앞뒤 공백 제거 후, 끝에 붙은 슬래시를 모두(/+$) 제거한다.
	return raw.trim().replace(/\/+$/, "");
}

/**
 * base URL 해석.
 * 정규화 결과가 빈 문자열이면 공급자별 기본 엔드포인트(fallback)를 사용하고(Req 2.7, 2.9),
 * 비어 있지 않으면 정규화된 값을 그대로 사용한다(Req 2.8).
 */
export function resolveBaseUrl(raw: string, fallback: string): string {
	const normalized = normalizeBaseUrl(raw);
	return normalized === "" ? fallback : normalized;
}

/**
 * base URL 형식 검증 술어.
 * 정규화 후 빈 문자열(= 기본 엔드포인트 사용)이거나 http:// 또는 https:// scheme으로
 * 시작하는 경우에만 true를 반환한다(Req 2.10). 설정 저장 시점의 검증에 사용한다.
 */
export function isValidBaseUrl(raw: string): boolean {
	const normalized = normalizeBaseUrl(raw);
	return normalized === "" || /^https?:\/\//.test(normalized);
}

// === 임베딩 입력 절단 (Req 6.3) ===

/**
 * 임베딩 입력 텍스트 절단.
 * 텍스트 길이가 maxChars 이하이면 원본을 그대로 반환하고,
 * 초과하면 앞부분(접두사)부터 maxChars 글자까지만 잘라서 반환한다.
 * 결과는 항상 입력의 접두사이며 길이는 maxChars 이하임이 보장된다(Property 10).
 * 각 클라이언트의 getEmbedding에서 maxChars=20000(기존 Gemini/Bedrock과 일관)으로 적용한다.
 */
export function truncateForEmbedding(text: string, maxChars: number): string {
	return text.length <= maxChars ? text : text.slice(0, maxChars);
}

// === 채팅 모델 목록 큐레이션 (Bedrock 추론 프로파일·OpenAI 공식 API 공용) ===

/** 노출할 Claude 계열. 배열 순서가 표시 순서이고, 계열마다 최신 버전 하나만 남긴다. */
const CLAUDE_FAMILIES: readonly RegExp[] = [/claude-opus/, /claude-fable/, /claude-sonnet/, /claude-haiku/];

/** 노출할 GPT variant. 같은 버전 안에서 이 순서로 보인다(기본 모델 luna 먼저). */
const GPT_VARIANTS = ["luna", "sol", "terra", "astra"] as const;

/** 이 주 버전 이상인 GPT 만 보인다. GPT 는 최신만이 아니라 해당 버전 이상을 모두 보인다. */
const GPT_MIN_MAJOR = 6;

const GPT_MODEL = /gpt-(\d+)(?:\.(\d+))?-([a-z]+)/;

interface GptModel {
	major: number;
	minor: number;
	variantRank: number;
}

/** `gpt-<주>[.<부>]-<variant>` 를 읽는다. 6 미만이거나 노출하지 않는 variant 면 null. */
function parseGptModel(modelId: string): GptModel | null {
	const m = GPT_MODEL.exec(modelId.toLowerCase());
	if (!m) return null;
	const variantRank = (GPT_VARIANTS as readonly string[]).indexOf(m[3]);
	const major = Number(m[1]);
	if (variantRank === -1 || major < GPT_MIN_MAJOR) return null;
	return { major, minor: Number(m[2] ?? 0), variantRank };
}

/** 같은 계열에서 버전이 가장 높은 모델 하나씩, 계열 순서대로. */
function latestClaudePerFamily<T extends { modelId: string }>(models: readonly T[]): T[] {
	return CLAUDE_FAMILIES.flatMap((family) => {
		const members = models.filter((m) => family.test(m.modelId.toLowerCase()));
		if (members.length === 0) return [];
		return [members.reduce((best, m) => (compareModelVersion(m.modelId, best.modelId) > 0 ? m : best))];
	});
}

/**
 * 채팅 모델 드롭다운에 보일 모델을 고르고 정렬한다.
 * Claude(opus·fable·sonnet·haiku)는 계열마다 최신 하나, GPT 는 6 이상 luna·sol·terra·astra 를
 * 모든 버전 보인다(새 버전 먼저). Claude 가 앞, GPT 가 뒤다. 그 밖의 모델은 뺀다.
 */
export function curateChatModels<T extends { modelId: string }>(models: readonly T[]): T[] {
	const gpt = models
		.map((model) => ({ model, parsed: parseGptModel(model.modelId) }))
		.filter((x): x is { model: T; parsed: GptModel } => x.parsed !== null)
		.sort((a, b) =>
			b.parsed.major - a.parsed.major ||
			b.parsed.minor - a.parsed.minor ||
			a.parsed.variantRank - b.parsed.variantRank
		)
		.map((x) => x.model);
	return [...latestClaudePerFamily(models), ...gpt];
}

/**
 * 같은 계열 두 모델 ID의 버전 우열을 비교한다(a가 최신이면 양수).
 * 단순 문자열 비교는 `claude-opus-10`을 `claude-opus-4`보다 낮게 판정하므로,
 * ID에 등장하는 숫자 그룹을 자연 순서(numeric)로 비교한다.
 * 숫자 그룹이 모두 같으면 문자열 비교로 폴백한다.
 */
export function compareModelVersion(a: string, b: string): number {
	const numsA = (a.match(/\d+/g) ?? []).map(Number);
	const numsB = (b.match(/\d+/g) ?? []).map(Number);
	for (let i = 0; i < Math.max(numsA.length, numsB.length); i++) {
		// 숫자 그룹이 더 적은 쪽은 해당 자리를 0으로 취급한다(예: v4 < v4-1).
		const diff = (numsA[i] ?? 0) - (numsB[i] ?? 0);
		if (diff !== 0) return diff;
	}
	return a === b ? 0 : a > b ? 1 : -1;
}

/**
 * 모델 ID에서 표시용 공급자 이름을 추론한다.
 * Bedrock 추론 프로파일 ID는 `global.<vendor>.<model>` 형태이므로 두 번째 세그먼트를
 * 쓰되, 알려진 벤더는 표기를 정규화한다.
 */
export function inferProviderName(modelId: string): string {
	const id = (modelId ?? "").toLowerCase();
	if (id.includes("anthropic") || id.includes("claude")) return "Anthropic";
	if (id.includes("openai") || id.includes("gpt-")) return "OpenAI";
	const segments = id.split(".");
	const vendor = segments.length >= 3 ? segments[1] : segments[0];
	if (!vendor) return "Unknown";
	return vendor.charAt(0).toUpperCase() + vendor.slice(1);
}

/**
 * 현재 선택된 백엔드의 채팅 모델 ID를 반환한다.
 * 백엔드마다 모델 ID를 보관하는 설정 필드가 달라(bedrockChatModel /
 * openaiChatModel / ollamaChatModel / chatModel) 호출부가 분기하지 않도록 모은다.
 */
export function activeChatModelId(settings: GeminiAssistantSettings): string {
	switch (settings.aiBackend) {
		case "bedrock":
			return settings.bedrockChatModel;
		case "openai":
			return settings.openaiChatModel;
		case "ollama":
			return settings.ollamaChatModel;
		case "gemini":
		default:
			return settings.chatModel;
	}
}

// === 추론 강도(effort) 지원 여부 및 요청 파라미터 구성 ===

/** 공급자(백엔드) 식별자. */
export type AiProvider = "openai" | "ollama" | "gemini" | "bedrock";

/**
 * effort 파라미터를 받는 추론 모델 패턴(공급자별).
 * 버전 숫자는 "해당 버전 이상"을 뜻하며, 두 자리 이상 버전(예: gpt-10, claude-opus-12)도
 * 낮은 버전으로 오판하지 않도록 `\d{2,}`를 함께 허용한다.
 *
 *  - openai: gpt-5 이상 계열과 o 시리즈(o1/o3/o4 …) 추론 모델
 *  - gemini: gemini-3 이상 계열
 *  - bedrock: Anthropic opus-4 이상 / sonnet-5 이상 / haiku-5 이상,
 *             그리고 Bedrock에 올라온 OpenAI GPT-5 이상 계열(sol/terra/luna 등)
 *  - ollama: 로컬/셀프호스트 모델은 effort 규격이 없으므로 대상 없음
 */
const EFFORT_MODEL_PATTERNS: Record<AiProvider, readonly RegExp[]> = {
	openai: [/^gpt-(?:[5-9]|\d{2,})/, /^o[1-9]/],
	gemini: [/^gemini-(?:[3-9]|\d{2,})/],
	bedrock: [
		/claude-opus-(?:[4-9]|\d{2,})/,
		/claude-sonnet-(?:[5-9]|\d{2,})/,
		/claude-haiku-(?:[5-9]|\d{2,})/,
		/claude-fable-(?:[5-9]|\d{2,})/,
		/gpt-(?:[5-9]|\d{2,})/,
	],
	ollama: [],
};

/**
 * 주어진 공급자/모델이 추론 강도(effort) 파라미터를 지원하는지 판별한다.
 * 지원하지 않는 모델(구형 모델, Ollama 로컬 모델 등)에는 요청에서 effort를 생략한다.
 * 이 프로젝트는 temperature를 전송하지 않으므로, effort 미지원 모델은
 * 공급자 기본 샘플링 설정을 그대로 사용한다.
 */
export function supportsEffort(provider: AiProvider, modelId: string): boolean {
	const id = (modelId ?? "").toLowerCase();
	return (EFFORT_MODEL_PATTERNS[provider] ?? []).some((re) => re.test(id));
}

/**
 * 프롬프트 캐싱 마커(cachePoint)를 넣어도 되는 Bedrock 모델 패턴.
 *
 * Bedrock에서 프롬프트 캐싱은 모델별 지원 기능이다. 지원하지 않는 모델에 cachePoint
 * 블록을 보내면 검증 오류로 요청 전체가 실패하므로, 확실히 지원하는 계열만 허용한다.
 * 목록에 없으면 캐시 마커 없이 보낸다 — 캐싱은 최적화이고, 최적화가 요청을 깨서는 안 된다.
 */
const CACHING_MODEL_PATTERNS: readonly RegExp[] = [
	/claude-opus-(?:[4-9]|\d{2,})/,
	/claude-sonnet-(?:[4-9]|\d{2,})/,
	/claude-haiku-(?:[4-9]|\d{2,})/,
	/claude-fable-(?:[5-9]|\d{2,})/,
	/nova-(?:lite|pro|premier)/,
];

/**
 * 캐시 마커를 붙일 최소 안정 접두어 길이(문자).
 *
 * Anthropic 모델은 캐시 대상이 1024토큰(일부 모델 2048) 이상이어야 캐싱이 일어난다.
 * 토크나이저가 없으므로 문자 수로 보수적으로 가늠한다 — 영어 위주 프롬프트에서 4자/토큰을
 * 잡으면 1024토큰은 약 4096자다. 미달인데 마커를 붙이면 아무 이득 없이 요청 모양만
 * 복잡해지므로 그때는 붙이지 않는다.
 */
export const MIN_CACHEABLE_PREFIX_CHARS = 4096;

/**
 * 주어진 백엔드/모델/안정 접두어에 프롬프트 캐시 마커를 붙일 수 있는지 판별한다.
 *
 * Bedrock만 true가 될 수 있다. 나머지 백엔드는 이 플러그인이 할 일이 없다:
 *  - OpenAI: 1024토큰 이상 접두어를 자동으로 캐싱한다. 마커 규격이 없다.
 *  - Ollama: 로컬 실행이라 과금 대상이 아니고 캐싱 API도 없다.
 *  - Gemini: 명시적 캐싱은 CachedContent 리소스를 만들고 TTL과 수명을 직접 관리해야
 *    한다(별 API 호출 + 삭제 책임). 한 줄 마커로 끝나는 일이 아니어서 범위 밖이다.
 */
export function supportsPromptCaching(
	provider: AiProvider,
	modelId: string,
	stablePrefixLength: number
): boolean {
	if (provider !== "bedrock") return false;
	if (stablePrefixLength < MIN_CACHEABLE_PREFIX_CHARS) return false;

	const id = (modelId ?? "").toLowerCase();
	return CACHING_MODEL_PATTERNS.some((re) => re.test(id));
}

/** 바이너리 첨부의 종류. 백엔드 지원 범위가 종류별로 다르다. */
export type AttachmentKind = "image" | "document";

/**
 * 백엔드별로 모델까지 전달할 수 있는 첨부 종류.
 *
 * chat-view의 buildBinaryContentBlock은 Bedrock Converse 규격으로 블록을 만들고
 * (`{image:{format,source:{bytes}}}` / `{document:{...}}`), 각 클라이언트가 자기 규격으로
 * 번역한다. 번역이 없는 조합은 블록이 조용히 사라져 사용자가 "모델이 첨부를 보고
 * 틀렸다"고 오해하므로, 여기 없는 조합은 첨부 자체를 거절한다.
 *
 * 범위를 좁게 잡은 이유:
 *  - openai: 이미지는 `image_url` 데이터 URL로 확실히 전달된다. PDF는 `type:"file"`
 *    규격이 모델과 엔드포인트에 따라 달라지고, 이 플러그인은 OpenAI 호환 커스텀
 *    base URL을 허용하므로(그쪽이 지원할 보장이 없다) 문서는 제외한다.
 *  - ollama: 메시지의 `images` 배열로 이미지만 보낼 수 있다. 문서 규격은 없다.
 *    이미지도 비전 모델이어야 실제로 보이지만, 올바른 API로 보내면 못 보는 모델은
 *    오류를 돌려준다 — 조용히 사라지는 것보다 낫다.
 *  - gemini: inlineData로 이미지와 PDF를 보낸다. Office 문서는 지원하지 않으므로
 *    chat-view가 pdf만 document로 허용하는지는 종류 단위로 판정할 수 없다 —
 *    형식 단위 판정은 supportsAttachmentFormat이 담당한다.
 */
const ATTACHMENT_SUPPORT: Record<AiProvider, readonly AttachmentKind[]> = {
	bedrock: ["image", "document"],
	gemini: ["image", "document"],
	openai: ["image"],
	ollama: ["image"],
};

/** 백엔드가 해당 종류의 첨부를 전달할 수 있는지. */
export function supportsAttachmentKind(provider: AiProvider, kind: AttachmentKind): boolean {
	return ATTACHMENT_SUPPORT[provider]?.includes(kind) ?? false;
}

/** 확장자 → 첨부 종류. 목록에 없으면 첨부 대상이 아니다. */
const IMAGE_FORMATS: Record<string, string> = {
	png: "png",
	jpg: "jpeg",
	jpeg: "jpeg",
	gif: "gif",
	webp: "webp",
};
const DOCUMENT_FORMATS: Record<string, string> = {
	pdf: "pdf",
	doc: "doc",
	docx: "docx",
	xls: "xls",
	xlsx: "xlsx",
};

/** 바이너리로 첨부할 수 있는 확장자 전체. 파일 선택창의 accept 목록에 쓴다. */
export const BINARY_ATTACHMENT_EXTENSIONS: readonly string[] = [
	...Object.keys(IMAGE_FORMATS),
	...Object.keys(DOCUMENT_FORMATS),
];

/** 확장자의 첨부 종류를 판정한다. 바이너리 첨부가 아니면 null. */
export function attachmentKindOf(ext: string): AttachmentKind | null {
	const e = (ext ?? "").toLowerCase();
	if (IMAGE_FORMATS[e]) return "image";
	if (DOCUMENT_FORMATS[e]) return "document";
	return null;
}

/**
 * 백엔드가 이 확장자를 실제로 전달할 수 있는지 판별한다.
 *
 * 종류 단위 판정으로는 부족하다 — Gemini는 document를 지원하지만 PDF만이고 Office는
 * 못 받는다. 형식까지 봐야 "docx를 붙였는데 조용히 사라지는" 경우를 막을 수 있다.
 */
export function supportsAttachmentFormat(provider: AiProvider, ext: string): boolean {
	const kind = attachmentKindOf(ext);
	if (kind === null) return false;
	if (!supportsAttachmentKind(provider, kind)) return false;

	// Gemini의 inlineData는 PDF만 문서로 받는다. Office 형식은 Bedrock 전용이다.
	if (kind === "document" && provider !== "bedrock") {
		return (ext ?? "").toLowerCase() === "pdf";
	}
	return true;
}

/**
 * 이 형식을 전달할 수 있는 백엔드 목록. 거절 안내에서 "그럼 어디로 바꿔야 하나"에
 * 답하기 위해 쓴다. 능력 행렬이 바뀌면 안내 문구도 자동으로 따라간다.
 */
export function backendsSupportingFormat(ext: string): AiProvider[] {
	const all: AiProvider[] = ["bedrock", "gemini", "openai", "ollama"];
	return all.filter((p) => supportsAttachmentFormat(p, ext));
}

/** 첨부 형식의 MIME 타입. inlineData·데이터 URL에 필요하다. */
export function attachmentMimeType(ext: string): string | null {
	const e = (ext ?? "").toLowerCase();
	if (IMAGE_FORMATS[e]) return `image/${IMAGE_FORMATS[e]}`;
	if (e === "pdf") return "application/pdf";
	if (e === "doc") return "application/msword";
	if (e === "docx") {
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
	}
	if (e === "xls") return "application/vnd.ms-excel";
	if (e === "xlsx") {
		return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
	}
	return null;
}

/**
 * 바이트열을 base64로 인코딩한다.
 * 뷰의 바이트 범위만 복사해 Obsidian의 공식 변환 API에 전달한다.
 */
export function bytesToBase64(bytes: Uint8Array): string {
	return arrayBufferToBase64(new Uint8Array(bytes).buffer);
}

/** effort 값의 강도 순서(약함 → 강함). clampEffort의 근접 값 선택 기준. */
const EFFORT_RANK: readonly EffortLevel[] = [
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
];

/** Anthropic Claude 계열이 허용하는 effort 값. */
const ANTHROPIC_EFFORTS: readonly EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
/**
 * OpenAI 추론 강도 허용 값.
 * 스펙상 전체 집합은 none~max지만 모델마다 지원 범위가 다르다.
 *  - gpt-5.6 이상: low~max (xhigh/max 지원, minimal 미지원)
 *  - 그 이전 gpt-5.x: minimal~high
 *  - o 시리즈: low~high (minimal 미지원)
 * ("none"은 추론을 끄는 값으로, 이 플러그인은 노출하지 않는다.)
 *
 * gpt-5.6은 minimal을 거부한다("Supported values are: 'none', 'low', 'medium',
 * 'high', 'xhigh', and 'max'"). Bedrock sol/terra/luna 3종에서 확인(2026-08-18).
 */
const OPENAI_EFFORTS_FULL: readonly EffortLevel[] = [
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
];
const OPENAI_EFFORTS_BASIC: readonly EffortLevel[] = ["minimal", "low", "medium", "high"];
const O_SERIES_EFFORTS: readonly EffortLevel[] = ["low", "medium", "high"];
/**
 * Gemini thinking level 허용 값(공식 thinking 문서, 2026-12-09 확인).
 *  - Gemini 4 Neon·Hydrogen: low~xhigh / 그 밖의 Gemini 4(Carbon 등): low~high
 *  - 3.8 Flash·3.1 Pro: low~high / 3 Pro: low·high
 *  - 그 밖의 3.x Flash·Flash-Lite: minimal~high
 * 2.5 이하는 thinkingBudget(토큰 수) 규격이라 effort 대상에서 제외한다
 * (EFFORT_MODEL_PATTERNS.gemini 참고) — 해당 모델은 공급자 기본값을 사용한다.
 */
const GEMINI_EFFORTS: readonly EffortLevel[] = ["minimal", "low", "medium", "high"];
const GEMINI_LOW_TO_HIGH: readonly EffortLevel[] = ["low", "medium", "high"];
const GEMINI_LOW_TO_XHIGH: readonly EffortLevel[] = ["low", "medium", "high", "xhigh"];
const GEMINI_PRO_EFFORTS: readonly EffortLevel[] = ["low", "high"];

/** Gemini 모델 ID의 허용 thinking level 을 판별한다. 범위 밖 값을 보내면 INVALID_ARGUMENT 다. */
function geminiEffortsFor(id: string): readonly EffortLevel[] {
	const version = /gemini-(\d+)(?:\.(\d+))?/.exec(id);
	const major = Number(version?.[1] ?? 0);
	const minor = Number(version?.[2] ?? 0);
	if (major >= 4) return /-(neon|hydrogen)/.test(id) ? GEMINI_LOW_TO_XHIGH : GEMINI_LOW_TO_HIGH;
	if (/-pro/.test(id)) return minor >= 1 ? GEMINI_LOW_TO_HIGH : GEMINI_PRO_EFFORTS;
	if (minor >= 8) return GEMINI_LOW_TO_HIGH;
	return GEMINI_EFFORTS;
}

/** OpenAI 모델 ID의 허용 effort 집합을 판별한다(Bedrock에 올라온 GPT도 동일 규칙). */
function openAiEffortsFor(id: string): readonly EffortLevel[] {
	// o 시리즈(o1/o3/o4 …)는 minimal을 지원하지 않는다.
	if (/^o[1-9]/.test(id)) return O_SERIES_EFFORTS;
	// gpt-5.6 이상은 xhigh/max까지 지원한다. 5.6 미만(5, 5.1, 5.4 …)은 high까지.
	const version = /gpt-(\d+)(?:\.(\d+))?/.exec(id);
	if (version) {
		const major = Number(version[1]);
		const minor = Number(version[2] ?? 0);
		if (major > 5 || (major === 5 && minor >= 6)) return OPENAI_EFFORTS_FULL;
	}
	return OPENAI_EFFORTS_BASIC;
}

/**
 * 모델이 허용하는 effort 값 목록을 반환한다(effort 미지원이면 빈 배열).
 * 벤더마다 허용 집합이 다르므로(Anthropic만 xhigh/max 보유) 설정 UI는
 * 이 목록만 사용자에게 노출해야 한다.
 */
export function effortLevels(provider: AiProvider, modelId: string): readonly EffortLevel[] {
	if (!supportsEffort(provider, modelId)) return [];
	const id = (modelId ?? "").toLowerCase();
	switch (provider) {
		case "gemini":
			return geminiEffortsFor(id);
		case "openai":
			return openAiEffortsFor(id);
		case "bedrock":
			// Bedrock은 Anthropic과 OpenAI 모델을 함께 제공하므로 모델 ID로 구분한다.
			return /gpt-/.test(id) ? openAiEffortsFor(id) : ANTHROPIC_EFFORTS;
		default:
			return [];
	}
}

/**
 * 저장된 effort 값을 해당 모델이 허용하는 값으로 보정한다.
 * 백엔드/모델을 바꾸면 허용 집합이 달라지므로(예: Anthropic "max" → OpenAI 미허용),
 * 강도 랭크가 가장 가까운 허용 값으로 수렴시킨다. 동거리면 더 약한 쪽을 택한다.
 */
export function clampEffort(
	provider: AiProvider,
	modelId: string,
	value: EffortLevel
): EffortLevel {
	const allowed = effortLevels(provider, modelId);
	if (allowed.length === 0) return value;
	if (allowed.includes(value)) return value;
	const target = EFFORT_RANK.indexOf(value);
	// 알 수 없는 값(설정 파일 손상 등)은 중간 강도로 폴백한다.
	if (target === -1) return allowed.includes("medium") ? "medium" : allowed[0];
	let best = allowed[0];
	let bestDist = Number.POSITIVE_INFINITY;
	for (const level of allowed) {
		const dist = Math.abs(EFFORT_RANK.indexOf(level) - target);
		if (dist < bestDist) {
			bestDist = dist;
			best = level;
		}
	}
	return best;
}

/**
 * 레거시 temperature 값을 effort 강도로 환산한다.
 * temperature를 제거하는 마이그레이션에서 구버전 설정값의 "의도"(보수적 ↔ 창의적)를
 * 최대한 승계하기 위한 매핑이며, 정확한 등가 변환은 아니다.
 * 낮은 temperature는 결정적 출력을 원한다는 뜻이므로 낮은 강도로 대응시킨다.
 */
export function legacyTemperatureToEffort(temperature: number): EffortLevel {
	if (!Number.isFinite(temperature)) return "medium";
	if (temperature <= 0.2) return "low";
	if (temperature <= 0.7) return "medium";
	return "high";
}

/**
 * 공급자별 effort 요청 파라미터를 구성한다.
 * 각 공급자의 원본 API 스펙을 그대로 따르며, effort 미지원 모델은 빈 객체를 반환해
 * 호출부가 파라미터를 생략하도록 한다.
 *
 *  - openai: `{ reasoning_effort }` (Chat Completions 요청 본문 최상위)
 *  - bedrock(Anthropic): `{ output_config: { effort } }` (additionalModelRequestFields)
 *  - bedrock(OpenAI): `{ reasoning: { effort } }` (additionalModelRequestFields)
 *  - gemini: `{ thinkingConfig: { thinkingLevel } }` (generationConfig 내부)
 *  - ollama: 대상 없음 → 빈 객체
 */
export function buildEffortParams(
	provider: AiProvider,
	modelId: string,
	effort: EffortLevel
): Record<string, unknown> {
	if (!supportsEffort(provider, modelId)) return {};
	const level = clampEffort(provider, modelId, effort);
	const id = (modelId ?? "").toLowerCase();
	switch (provider) {
		case "openai":
			return { reasoning_effort: level };
		case "gemini":
			// Gemini는 thinkingConfig.thinkingLevel로 사고 깊이를 지정한다.
			return { thinkingConfig: { thinkingLevel: level } };
		case "bedrock":
			// 두 벤더 모두 평면 키를 거부하므로 각자의 네이티브 형태로 중첩한다.
			// Anthropic: 평면 `effort`는 validation 오류.
			// OpenAI: Bedrock은 GPT-5 이상의 Converse 요청을 Responses 규격으로 전달하므로
			// Chat Completions의 평면 `reasoning_effort`는 unknown_parameter 오류가 된다.
			return /gpt-/.test(id)
				? { reasoning: { effort: level } }
				: { output_config: { effort: level } };
		default:
			return {};
	}
}

/** Bedrock 추론 프로파일 이름 앞의 라우팅 범위 표기(예: "Global ", "GLOBAL "). */
const PROFILE_SCOPE_PREFIX = /^(global|us|eu|apac|jp|au)\s+/i;

/**
 * 모델 이름 앞의 벤더 표기. Claude는 계열 별칭(Opus·Sonnet 등)만 남기고,
 * GPT는 "GPT-6.1 Sol"처럼 제품명을 유지한다.
 */
const VENDOR_PREFIX =
	/^(anthropic\s+claude|claude|anthropic|openai|moonshot\s+ai|xai|z\.ai|amazon|cohere|twelvelabs|meta|mistral\s+ai|deepseek|qwen)\s+/i;

/**
 * 채팅창 하단에 쓸 짧은 모델 이름을 만든다.
 * 예: "Global Anthropic Claude Opus 5.5" → "Opus 5.5", "Global OpenAI GPT-6.1 Sol" → "GPT-6.1 Sol".
 * 벤더 표기만 남는 등 지울 수 없는 이름이면 원래 이름을 돌려준다.
 */
export function shortModelName(name: string): string {
	const trimmed = (name ?? "").trim();
	const short = trimmed.replace(PROFILE_SCOPE_PREFIX, "").replace(VENDOR_PREFIX, "").trim();
	return short || trimmed;
}
