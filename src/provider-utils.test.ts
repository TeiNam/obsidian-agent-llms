import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
	shortModelName,
	normalizeBaseUrl,
	resolveBaseUrl,
	isValidBaseUrl,
	truncateForEmbedding,
	supportsEffort,
	supportsAttachmentKind,
	supportsAttachmentFormat,
	attachmentKindOf,
	attachmentMimeType,
	bytesToBase64,
	backendsSupportingFormat,
	supportsPromptCaching,
	MIN_CACHEABLE_PREFIX_CHARS,
	effortLevels,
	clampEffort,
	buildEffortParams,
	legacyTemperatureToEffort,
	activeChatModelId,
	curateChatModels,
	compareModelVersion,
	inferProviderName,
	type AiProvider,
	clampMaxTokens,
	MIN_MAX_TOKENS,
	MAX_MAX_TOKENS,
	embeddingSignature,
} from "./provider-utils";
import { DEFAULT_SETTINGS } from "./types";
import type { GeminiAssistantSettings } from "./types";

// ============================================
// 속성 기반 테스트: base URL 정규화/해석
// ============================================

describe("provider-utils base URL 정규화", () => {
	// Feature: multi-provider-ai-backends, Property 2: base URL 정규화 invariant
	it("Property 2: normalizeBaseUrl은 앞뒤 공백·후행 슬래시를 제거하고, resolveBaseUrl은 정규화 결과가 빈 문자열일 때 fallback을 반환한다", () => {
		// base URL의 실제 입력 공간을 반영한 "정제된 코어" 생성기.
		// URL-safe 문자만 사용하므로 앞뒤 공백·후행 슬래시를 포함하지 않는다.
		// (빈 문자열도 허용하여 fallback 분기를 함께 검증한다.)
		const cleanCore = fc.string({
			unit: fc.constantFrom(
				..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:-_".split("")
			),
			maxLength: 30,
		});
		// 앞뒤에 덧붙일 공백 문자(공백/탭/개행 등) — 임의 개수
		const whitespace = fc.string({
			unit: fc.constantFrom(" ", "\t", "\n", "\r", "\f", "\v"),
			maxLength: 5,
		});
		// 후행에 덧붙일 슬래시(/) — 임의 개수
		const trailingSlashes = fc.string({ unit: fc.constant("/"), maxLength: 5 });

		fc.assert(
			fc.property(
				cleanCore,
				whitespace,
				whitespace,
				trailingSlashes,
				fc.string({ minLength: 1 }),
				(core, leading, trailing, slashes, fallback) => {
					// 정제된 코어에 앞뒤 공백과 후행 슬래시를 덧붙인 입력 구성
					const raw = `${leading}${core}${slashes}${trailing}`;

					const normalized = normalizeBaseUrl(raw);

					// invariant 1: 정규화 결과는 코어와 동일해야 한다(덧붙인 공백·슬래시 제거)
					expect(normalized).toBe(core);
					// invariant 2: 앞뒤 공백이 없어야 한다
					expect(normalized).toBe(normalized.trim());
					// invariant 3: 후행 슬래시로 끝나지 않아야 한다(빈 문자열 예외)
					if (normalized.length > 0) {
						expect(normalized.endsWith("/")).toBe(false);
					}

					// resolveBaseUrl: 정규화 결과가 빈 문자열이면 항상 fallback, 아니면 정규화값
					const resolved = resolveBaseUrl(raw, fallback);
					if (normalized === "") {
						expect(resolved).toBe(fallback);
					} else {
						expect(resolved).toBe(normalized);
					}
				}
			),
			{ numRuns: 100 }
		);
	});
});

// ============================================
// 속성 기반 테스트: base URL 검증 술어
// ============================================

describe("provider-utils base URL 검증", () => {
	// Feature: multi-provider-ai-backends, Property 3: base URL 검증 술어
	it("Property 3: isValidBaseUrl은 정규화 후 빈 문자열이거나 http(s):// scheme으로 시작할 때만 true, 그 외 모든 scheme/형식에 false를 반환한다", () => {
		// --- 유효 케이스 생성기 ---
		// 정규화 후 빈 문자열이 되는 입력(공백/탭/개행 + 후행 슬래시만으로 구성).
		const emptyAfterNormalize = fc.tuple(
			fc.string({ unit: fc.constantFrom(" ", "\t", "\n", "\r", "\f", "\v"), maxLength: 5 }),
			fc.string({ unit: fc.constant("/"), maxLength: 5 }),
			fc.string({ unit: fc.constantFrom(" ", "\t", "\n"), maxLength: 5 })
		).map(([lead, slashes, trail]) => `${lead}${slashes}${trail}`);

		// http:// 또는 https:// scheme으로 시작하는 유효 URL.
		const hostPart = fc.string({
			unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789.-".split("")),
			minLength: 1,
			maxLength: 20,
		});
		const httpUrl = fc
			.tuple(fc.constantFrom("http", "https"), hostPart)
			.map(([scheme, host]) => `${scheme}://${host}`);

		// 유효 케이스 통합: 빈 문자열로 정규화되는 입력 또는 http(s) URL
		const validInput = fc.oneof(emptyAfterNormalize, httpUrl);

		// --- 무효 케이스 생성기 ---
		// http/https가 아닌 scheme을 가진 URL (ftp, ws, file, gopher 등).
		const invalidScheme = fc
			.tuple(
				fc.constantFrom("ftp", "ws", "wss", "file", "gopher", "ssh", "ftps", "data", "mailto"),
				hostPart
			)
			.map(([scheme, host]) => `${scheme}://${host}`);
		// scheme이 없는(://가 없는) 일반 문자열 형식.
		const noScheme = fc
			.string({
				unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789.-".split("")),
				minLength: 1,
				maxLength: 20,
			})
			.filter((s) => !/^https?:\/\//.test(s.trim().replace(/\/+$/, "")));
		// "http" 문자열을 포함하지만 scheme 위치가 아닌 형식 (예: "//http://x", "xhttp://x").
		const httpNotAtStart = hostPart.map((host) => `x-http://${host}`);

		const invalidInput = fc.oneof(invalidScheme, noScheme, httpNotAtStart);

		// 검증 1: 유효 케이스는 항상 true를 반환해야 한다.
		fc.assert(
			fc.property(validInput, (raw) => {
				expect(isValidBaseUrl(raw)).toBe(true);
			}),
			{ numRuns: 150 }
		);

		// 검증 2: 무효 케이스는 항상 false를 반환해야 한다.
		fc.assert(
			fc.property(invalidInput, (raw) => {
				expect(isValidBaseUrl(raw)).toBe(false);
			}),
			{ numRuns: 150 }
		);
	});
});

// ============================================
// 속성 기반 테스트: 임베딩 입력 절단
// ============================================

describe("provider-utils 임베딩 입력 절단", () => {
	// Feature: multi-provider-ai-backends, Property 10: 임베딩 입력 절단
	it("Property 10: truncateForEmbedding 결과는 길이가 maxChars 이하이고 입력의 접두사이며, 입력 길이가 maxChars 이하이면 입력을 그대로 반환한다", () => {
		// 텍스트 생성기: 빈 문자열·경계·긴 입력·유니코드를 모두 포함한다.
		//  - fc.string: 일반 ASCII 위주의 임의 문자열(빈 문자열 포함)
		//  - fc.string({ unit: "grapheme" | "binary" }): 다국어·이모지 등 유니코드 포함
		//    (참고: JS의 .length/.slice는 UTF-16 코드 유닛 기준이므로 서로게이트 쌍이
		//     포함될 수 있으나, 접두사 검증은 result === input.slice(0, result.length)
		//     형태로 일관되게 작성하여 코드 유닛 기준에서 항상 성립한다.)
		//  - 긴 입력을 확실히 만들기 위해 maxLength를 크게 둔 생성기를 함께 사용
		const textArb = fc.oneof(
			fc.string(),
			fc.string({ maxLength: 500 }),
			fc.string({ unit: "grapheme" }),
			fc.string({ unit: "binary" }),
			fc.string({ unit: "binary", maxLength: 500 })
		);

		// maxChars 생성기: 1 이상의 정수. 작은 값(경계 근처)부터 큰 값까지 폭넓게 생성.
		const maxCharsArb = fc.integer({ min: 1, max: 1000 });

		fc.assert(
			fc.property(textArb, maxCharsArb, (text, maxChars) => {
				const result = truncateForEmbedding(text, maxChars);

				// invariant 1: 결과 길이는 항상 maxChars 이하(UTF-16 코드 유닛 기준)
				expect(result.length).toBeLessThanOrEqual(maxChars);

				// invariant 2: 결과는 항상 입력의 접두사
				//   (코드 유닛 기준 일관성을 위해 result.length 만큼 slice하여 비교)
				expect(result).toBe(text.slice(0, result.length));

				// invariant 3: 입력 길이가 maxChars 이하이면 입력을 그대로 반환
				if (text.length <= maxChars) {
					expect(result).toBe(text);
				}
			}),
			{ numRuns: 200 }
		);
	});
});

// ============================================
// 단위 테스트: 추론 강도(effort) 판별 및 요청 파라미터 구성
// ============================================

describe("provider-utils supportsEffort", () => {
	it("OpenAI: gpt-5 이상 계열과 o 시리즈가 effort 기반이다", () => {
		expect(supportsEffort("openai", "gpt-5.1")).toBe(true);
		expect(supportsEffort("openai", "gpt-5")).toBe(true);
		expect(supportsEffort("openai", "o1")).toBe(true);
		expect(supportsEffort("openai", "o3-mini")).toBe(true);
		// 구형 모델은 effort 미지원
		expect(supportsEffort("openai", "gpt-4o")).toBe(false);
		expect(supportsEffort("openai", "gpt-4.1")).toBe(false);
	});

	it("OpenAI: 두 자리 버전도 낮은 버전으로 오판하지 않는다", () => {
		expect(supportsEffort("openai", "gpt-10")).toBe(true);
	});

	it("Gemini: gemini-3 이상 계열이 effort 기반이다", () => {
		expect(supportsEffort("gemini", "gemini-3-pro")).toBe(true);
		expect(supportsEffort("gemini", "gemini-3.1-flash-lite")).toBe(true);
		expect(supportsEffort("gemini", "gemini-2.5-flash")).toBe(false);
		expect(supportsEffort("gemini", "gemini-1.5-pro")).toBe(false);
	});

	it("Bedrock: Anthropic opus-4/sonnet-5/haiku-5 이상이 effort 기반이다", () => {
		expect(supportsEffort("bedrock", "global.anthropic.claude-opus-4-8")).toBe(true);
		expect(supportsEffort("bedrock", "global.anthropic.claude-opus-5")).toBe(true);
		// 두 자리 버전도 매칭된다
		expect(supportsEffort("bedrock", "global.anthropic.claude-opus-10")).toBe(true);
		expect(supportsEffort("bedrock", "global.anthropic.claude-sonnet-5")).toBe(true);
		expect(supportsEffort("bedrock", "global.anthropic.claude-haiku-5")).toBe(true);
		// 구형 모델은 미지원
		expect(supportsEffort("bedrock", "global.anthropic.claude-sonnet-4-5")).toBe(false);
		expect(supportsEffort("bedrock", "global.anthropic.claude-haiku-4")).toBe(false);
	});

	it("Bedrock: OpenAI GPT-5.6 계열(sol/terra/luna)도 effort 기반이다", () => {
		expect(supportsEffort("bedrock", "global.openai.gpt-5.6-sol")).toBe(true);
		expect(supportsEffort("bedrock", "global.openai.gpt-5.6-terra")).toBe(true);
		expect(supportsEffort("bedrock", "global.openai.gpt-5.6-luna")).toBe(true);
	});

	it("Ollama: effort 규격이 없으므로 항상 미지원이다", () => {
		expect(supportsEffort("ollama", "llama4")).toBe(false);
		expect(supportsEffort("ollama", "anything")).toBe(false);
	});
});

describe("Claude Fable", () => {
	it("Bedrock 에서 추론 강도와 프롬프트 캐싱을 지원한다", () => {
		expect(supportsEffort("bedrock", "global.anthropic.claude-fable-5-2")).toBe(true);
		expect(effortLevels("bedrock", "global.anthropic.claude-fable-5-2")).toContain("max");
	});
});

describe("provider-utils effortLevels / clampEffort", () => {
	it("Anthropic은 low~max를 허용한다", () => {
		expect(effortLevels("bedrock", "global.anthropic.claude-opus-5")).toEqual([
			"low",
			"medium",
			"high",
			"xhigh",
			"max",
		]);
	});

	it("gpt-5.6 이상은 xhigh/max까지 허용하고 minimal은 거부한다", () => {
		// 모델이 minimal을 거부한다(unsupported_value). Bedrock 3종에서 확인.
		expect(effortLevels("bedrock", "global.openai.gpt-5.6-sol")).toEqual([
			"low",
			"medium",
			"high",
			"xhigh",
			"max",
		]);
		expect(effortLevels("openai", "gpt-5.6")).toContain("max");
		// 경량 호출이 요청하는 minimal은 low로 보정되어야 한다.
		expect(clampEffort("bedrock", "global.openai.gpt-5.6-luna", "minimal")).toBe("low");
	});

	it("gpt-5.6 미만은 high까지만 허용한다", () => {
		expect(effortLevels("openai", "gpt-5.1")).toEqual(["minimal", "low", "medium", "high"]);
		expect(effortLevels("openai", "gpt-5.4-mini")).not.toContain("xhigh");
	});

	it("o 시리즈는 minimal을 허용하지 않는다", () => {
		expect(effortLevels("openai", "o3-mini")).toEqual(["low", "medium", "high"]);
		// 따라서 경량 호출의 minimal 요청은 low로 보정된다
		expect(clampEffort("openai", "o3-mini", "minimal")).toBe("low");
	});

	it("Gemini Pro 계열은 low/high만 허용한다", () => {
		// Pro는 minimal/medium을 거부하므로(INVALID_ARGUMENT) 허용 집합에서 제외한다
		expect(effortLevels("gemini", "gemini-3-pro-preview")).toEqual(["low", "high"]);
		expect(clampEffort("gemini", "gemini-3-pro-preview", "minimal")).toBe("low");
		expect(clampEffort("gemini", "gemini-3-pro-preview", "medium")).toBe("low");
	});

	it("Gemini Flash 계열은 minimal~high를 허용한다", () => {
		expect(effortLevels("gemini", "gemini-3.1-flash-lite")).toEqual([
			"minimal",
			"low",
			"medium",
			"high",
		]);
	});

	it("thinkingBudget 기반 Gemini 2.5 계열은 effort 대상이 아니다", () => {
		// 2.5는 thinking_level(문자열)이 아니라 thinkingBudget(토큰 수) 규격이므로
		// effort를 보내지 않고 공급자 기본값을 사용한다
		expect(effortLevels("gemini", "gemini-2.5-flash-lite")).toEqual([]);
		expect(buildEffortParams("gemini", "gemini-2.5-flash-lite", "minimal")).toEqual({});
	});

	it("effort 미지원 모델은 빈 목록이다", () => {
		expect(effortLevels("ollama", "llama4")).toEqual([]);
		expect(effortLevels("openai", "gpt-4o")).toEqual([]);
	});

	it("허용 밖 값은 강도가 가장 가까운 허용 값으로 보정한다", () => {
		// Anthropic 전용 max/xhigh → OpenAI에서는 high
		expect(clampEffort("openai", "gpt-5.1", "max")).toBe("high");
		expect(clampEffort("openai", "gpt-5.1", "xhigh")).toBe("high");
		// OpenAI 전용 minimal → Anthropic에서는 low
		expect(clampEffort("bedrock", "global.anthropic.claude-opus-5", "minimal")).toBe("low");
	});

	it("허용 값은 그대로 유지하고, 미지원 모델에서는 값을 바꾸지 않는다", () => {
		expect(clampEffort("bedrock", "global.anthropic.claude-opus-5", "xhigh")).toBe("xhigh");
		expect(clampEffort("ollama", "llama4", "max")).toBe("max");
	});
});

describe("Gemini 모델별 thinking level", () => {
	it("Gemini 4 Neon·Hydrogen 은 low~xhigh, Carbon 은 low~high 다", () => {
		expect(effortLevels("gemini", "gemini-4-neon")).toEqual(["low", "medium", "high", "xhigh"]);
		expect(effortLevels("gemini", "gemini-4-hydrogen")).toEqual(["low", "medium", "high", "xhigh"]);
		expect(effortLevels("gemini", "gemini-4-carbon")).toEqual(["low", "medium", "high"]);
	});

	it("3.8 Flash 와 3.1 Pro 는 minimal 없이 low~high 다", () => {
		expect(effortLevels("gemini", "gemini-3.8-flash")).toEqual(["low", "medium", "high"]);
		expect(effortLevels("gemini", "gemini-3.1-pro-preview")).toEqual(["low", "medium", "high"]);
	});

	it("그 밖의 3.x Flash·Flash-Lite 는 minimal~high 다", () => {
		expect(effortLevels("gemini", "gemini-3.6-flash")).toEqual(["minimal", "low", "medium", "high"]);
		expect(effortLevels("gemini", "gemini-3.5-flash-lite")).toEqual(["minimal", "low", "medium", "high"]);
	});
});

describe("provider-utils buildEffortParams", () => {
	it("Anthropic은 output_config로 중첩 전달한다", () => {
		// 평면 `effort`는 Anthropic API에서 validation 오류가 발생한다
		expect(
			buildEffortParams("bedrock", "global.anthropic.claude-opus-5", "high")
		).toEqual({ output_config: { effort: "high" } });
	});

	it("OpenAI 직접 호출은 Chat Completions의 평면 reasoning_effort를 쓴다", () => {
		expect(buildEffortParams("openai", "gpt-5.1", "medium")).toEqual({
			reasoning_effort: "medium",
		});
	});

	it("Bedrock의 OpenAI 모델은 reasoning.effort로 중첩 전달한다", () => {
		// Bedrock은 GPT-5 이상의 Converse 요청을 Responses 규격으로 전달하므로
		// 평면 `reasoning_effort`는 unknown_parameter 오류가 된다.
		for (const id of [
			"global.openai.gpt-5.6-sol",
			"global.openai.gpt-5.6-terra",
			"global.openai.gpt-5.6-luna",
		]) {
			const params = buildEffortParams("bedrock", id, "low");
			expect(params).toEqual({ reasoning: { effort: "low" } });
			expect(params).not.toHaveProperty("reasoning_effort");
		}
	});

	it("Gemini는 thinkingConfig.thinkingLevel로 전달한다", () => {
		expect(buildEffortParams("gemini", "gemini-3-pro", "high")).toEqual({
			thinkingConfig: { thinkingLevel: "high" },
		});
	});

	it("허용 밖 값은 보정된 뒤 전달된다", () => {
		expect(buildEffortParams("openai", "gpt-5.1", "max")).toEqual({
			reasoning_effort: "high",
		});
	});

	it("effort 미지원 모델은 빈 객체를 반환한다(파라미터 생략)", () => {
		expect(buildEffortParams("ollama", "llama4", "high")).toEqual({});
		expect(buildEffortParams("openai", "gpt-4o", "high")).toEqual({});
		expect(buildEffortParams("gemini", "gemini-2.5-flash", "high")).toEqual({});
	});

	it("어떤 공급자에서도 temperature 키가 섞이지 않는다", () => {
		const cases: Array<[AiProvider, string]> = [
			["bedrock", "global.anthropic.claude-opus-5"],
			["bedrock", "global.openai.gpt-5.6-sol"],
			["openai", "gpt-5.1"],
			["gemini", "gemini-3-pro"],
			["ollama", "llama4"],
		];
		for (const [provider, modelId] of cases) {
			const params = buildEffortParams(provider, modelId, "medium");
			expect(JSON.stringify(params)).not.toContain("temperature");
		}
	});
});

describe("provider-utils legacyTemperatureToEffort", () => {
	it("낮은 temperature는 낮은 강도로, 높은 값은 높은 강도로 환산한다", () => {
		expect(legacyTemperatureToEffort(0)).toBe("low");
		expect(legacyTemperatureToEffort(0.1)).toBe("low");
		expect(legacyTemperatureToEffort(0.5)).toBe("medium");
		expect(legacyTemperatureToEffort(0.7)).toBe("medium");
		expect(legacyTemperatureToEffort(0.9)).toBe("high");
		expect(legacyTemperatureToEffort(1)).toBe("high");
	});

	it("유한하지 않은 값은 medium으로 폴백한다", () => {
		expect(legacyTemperatureToEffort(NaN)).toBe("medium");
		expect(legacyTemperatureToEffort(Infinity)).toBe("medium");
	});
});

describe("provider-utils activeChatModelId", () => {
	it("백엔드별로 해당 채팅 모델 필드를 반환한다", () => {
		const base = { ...DEFAULT_SETTINGS };
		expect(
			activeChatModelId({ ...base, aiBackend: "bedrock", bedrockChatModel: "B" })
		).toBe("B");
		expect(activeChatModelId({ ...base, aiBackend: "openai", openaiChatModel: "O" })).toBe("O");
		expect(activeChatModelId({ ...base, aiBackend: "ollama", ollamaChatModel: "L" })).toBe("L");
		expect(activeChatModelId({ ...base, aiBackend: "gemini", chatModel: "G" })).toBe("G");
	});
});

// ============================================
// 단위 테스트: Bedrock 채팅 모델 계열 판별/정렬
// ============================================

describe("provider-utils curateChatModels / compareModelVersion / inferProviderName", () => {
	const ids = (models: { modelId: string }[]) => models.map((m) => m.modelId);
	const of = (...modelIds: string[]) => modelIds.map((modelId) => ({ modelId }));

	it("Claude 는 opus·sonnet·haiku·fable 계열마다 최신 하나만 남긴다", () => {
		const curated = curateChatModels(of(
			"global.anthropic.claude-haiku-4",
			"global.anthropic.claude-haiku-5",
			"global.anthropic.claude-fable-5-2",
			"global.anthropic.claude-fable-5",
			"global.anthropic.claude-sonnet-5",
			"global.anthropic.claude-opus-4-8",
			"global.anthropic.claude-opus-5-5",
		));
		expect(ids(curated)).toEqual([
			"global.anthropic.claude-opus-5-5",
			"global.anthropic.claude-fable-5-2",
			"global.anthropic.claude-sonnet-5",
			"global.anthropic.claude-haiku-5",
		]);
	});

	it("GPT 는 6 이상 luna·sol·terra·astra 를 모든 버전 보이고, 새 버전부터 luna 먼저 둔다", () => {
		const curated = curateChatModels(of(
			"global.openai.gpt-5.6-sol",
			"global.openai.gpt-6-terra",
			"global.openai.gpt-6.1-sol",
			"global.openai.gpt-6-luna",
			"global.openai.gpt-6.1-astra",
			"global.openai.gpt-6-nova",
			"global.openai.gpt-oss-120b",
			"global.openai.gpt-10-luna",
		));
		expect(ids(curated)).toEqual([
			"global.openai.gpt-10-luna",
			"global.openai.gpt-6.1-sol",
			"global.openai.gpt-6.1-astra",
			"global.openai.gpt-6-luna",
			"global.openai.gpt-6-terra",
		]);
	});

	it("OpenAI API 의 접두사 없는 ID 도 같은 기준이고, Claude 가 GPT 보다 먼저다", () => {
		expect(ids(curateChatModels(of("gpt-6-sol", "gpt-5.5", "gpt-4o", "text-embedding-3-large", "gpt-6-luna")))).toEqual([
			"gpt-6-luna",
			"gpt-6-sol",
		]);
		expect(ids(curateChatModels(of("global.openai.gpt-6-luna", "global.anthropic.claude-opus-5")))).toEqual([
			"global.anthropic.claude-opus-5",
			"global.openai.gpt-6-luna",
		]);
	});

	it("채팅 모델이 아닌 ID 는 빠진다", () => {
		expect(curateChatModels(of("amazon.titan-embed-text-v2:0", "cohere.embed-english-v3", ""))).toEqual([]);
	});

	it("버전 비교는 숫자 자연 정렬을 따른다", () => {
		// 문자열 비교라면 opus-10 < opus-4 로 잘못 판정된다
		expect(
			compareModelVersion(
				"global.anthropic.claude-opus-10",
				"global.anthropic.claude-opus-4"
			)
		).toBeGreaterThan(0);
		expect(
			compareModelVersion(
				"global.anthropic.claude-opus-4-8",
				"global.anthropic.claude-opus-4-1"
			)
		).toBeGreaterThan(0);
		expect(
			compareModelVersion(
				"global.anthropic.claude-opus-5",
				"global.anthropic.claude-opus-5"
			)
		).toBe(0);
	});

	it("표시용 공급자 이름을 추론한다", () => {
		expect(inferProviderName("global.anthropic.claude-opus-5")).toBe("Anthropic");
		expect(inferProviderName("global.openai.gpt-5.6-sol")).toBe("OpenAI");
		expect(inferProviderName("global.meta.llama4-instruct")).toBe("Meta");
		expect(inferProviderName("")).toBe("Unknown");
	});
});

// ============================================
// maxTokens 입력 클램프
// ============================================

describe("provider-utils clampMaxTokens", () => {
	it("허용 범위 내 값은 그대로 반환한다", () => {
		expect(clampMaxTokens(4096)).toBe(4096);
		expect(clampMaxTokens(MIN_MAX_TOKENS)).toBe(MIN_MAX_TOKENS);
		expect(clampMaxTokens(MAX_MAX_TOKENS)).toBe(MAX_MAX_TOKENS);
	});

	it("하한 미만은 하한으로, 상한 초과는 상한으로 보정한다", () => {
		expect(clampMaxTokens(0)).toBe(MIN_MAX_TOKENS);
		expect(clampMaxTokens(-100)).toBe(MIN_MAX_TOKENS);
		expect(clampMaxTokens(MAX_MAX_TOKENS + 1)).toBe(MAX_MAX_TOKENS);
		expect(clampMaxTokens(9999999)).toBe(MAX_MAX_TOKENS);
	});

	it("소수는 정수로 절단한다", () => {
		expect(clampMaxTokens(4096.9)).toBe(4096);
	});

	it("비유한 입력은 하한으로 수렴한다", () => {
		expect(clampMaxTokens(NaN)).toBe(MIN_MAX_TOKENS);
		expect(clampMaxTokens(Infinity)).toBe(MIN_MAX_TOKENS);
		expect(clampMaxTokens(-Infinity)).toBe(MIN_MAX_TOKENS);
	});

	it("Property: 결과는 항상 [MIN, MAX] 범위 내 정수다", () => {
		fc.assert(
			fc.property(fc.double({ noNaN: false }), (n) => {
				const r = clampMaxTokens(n);
				expect(Number.isInteger(r)).toBe(true);
				expect(r).toBeGreaterThanOrEqual(MIN_MAX_TOKENS);
				expect(r).toBeLessThanOrEqual(MAX_MAX_TOKENS);
			})
		);
	});
});

// ============================================
// 임베딩 구성 시그니처
// ============================================

describe("provider-utils embeddingSignature", () => {
	// 백엔드별로 해당 백엔드의 임베딩 모델 필드만 시그니처에 반영되는지 검증한다.
	const base: GeminiAssistantSettings = {
		...DEFAULT_SETTINGS,
		embeddingModel: "text-embedding-004",
		bedrockEmbeddingModel: "amazon.titan-embed-text-v2:0",
		openaiEmbeddingModel: "text-embedding-3-large",
		ollamaEmbeddingModel: "nomic-embed-text",
	};

	it("백엔드별로 해당 임베딩 모델을 시그니처에 포함한다", () => {
		expect(embeddingSignature({ ...base, aiBackend: "gemini" })).toBe(
			"gemini:text-embedding-004"
		);
		expect(embeddingSignature({ ...base, aiBackend: "bedrock" })).toBe(
			"bedrock:amazon.titan-embed-text-v2:0"
		);
		expect(embeddingSignature({ ...base, aiBackend: "openai" })).toBe(
			"openai:text-embedding-3-large"
		);
		expect(embeddingSignature({ ...base, aiBackend: "ollama" })).toBe(
			"ollama:nomic-embed-text"
		);
	});

	it("백엔드 전환 시 시그니처가 달라진다(인덱스 무효화 트리거)", () => {
		const gem = embeddingSignature({ ...base, aiBackend: "gemini" });
		const oai = embeddingSignature({ ...base, aiBackend: "openai" });
		expect(gem).not.toBe(oai);
	});

	it("같은 백엔드에서 임베딩 모델만 바뀌어도 시그니처가 달라진다", () => {
		const before = embeddingSignature({ ...base, aiBackend: "openai" });
		const after = embeddingSignature({
			...base,
			aiBackend: "openai",
			openaiEmbeddingModel: "text-embedding-3-small",
		});
		expect(before).not.toBe(after);
	});

	it("다른 백엔드의 임베딩 모델 변경은 현재 시그니처에 영향을 주지 않는다", () => {
		const before = embeddingSignature({ ...base, aiBackend: "gemini" });
		const after = embeddingSignature({
			...base,
			aiBackend: "gemini",
			openaiEmbeddingModel: "changed",
		});
		expect(before).toBe(after);
	});
});

// ============================================
// 첨부 능력 판정 + 변환기 실제 동작과의 결합
// ============================================
/**
 * chat-view는 이미지·문서 첨부를 Bedrock Converse 규격 블록으로 만들고, 백엔드가 그
 * 형식을 전달하지 못하면 첨부 자체를 거절한다.
 *
 * 판정이 변환기의 실제 동작과 어긋나면 두 방향으로 조용히 틀린다:
 *  - false인데 변환기가 처리할 수 있으면 → 쓸 수 있는 기능을 막는다.
 *  - true인데 변환기가 못 하면 → 사용자가 첨부를 봤다고 믿은 채 엉뚱한 답을 받는다.
 *
 * 그래서 "변환 결과에 첨부 흔적이 남는가"로 실제 능력을 재고 판정과 비교한다.
 * 변환기 쪽 테스트는 openai-compatible-format-messages.test.ts 에 있다.
 */
describe("첨부 능력 판정", () => {
	it("확장자의 종류를 분류한다", () => {
		expect(attachmentKindOf("png")).toBe("image");
		expect(attachmentKindOf("JPEG")).toBe("image");
		expect(attachmentKindOf("pdf")).toBe("document");
		expect(attachmentKindOf("docx")).toBe("document");
		// 텍스트로 인라인하는 형식과 미지원 형식은 바이너리 첨부가 아니다.
		expect(attachmentKindOf("md")).toBeNull();
		expect(attachmentKindOf("zip")).toBeNull();
		expect(attachmentKindOf("")).toBeNull();
	});

	it("이미지는 네 백엔드 모두 지원한다", () => {
		for (const p of ["bedrock", "gemini", "openai", "ollama"] as const) {
			expect(supportsAttachmentKind(p, "image")).toBe(true);
			expect(supportsAttachmentFormat(p, "png")).toBe(true);
		}
	});

	it("문서는 Bedrock과 Gemini만 지원한다", () => {
		expect(supportsAttachmentKind("bedrock", "document")).toBe(true);
		expect(supportsAttachmentKind("gemini", "document")).toBe(true);
		// OpenAI는 type:"file" 규격이 모델·커스텀 엔드포인트에 따라 달라 제외했다.
		expect(supportsAttachmentKind("openai", "document")).toBe(false);
		expect(supportsAttachmentKind("ollama", "document")).toBe(false);
	});

	it("Gemini는 PDF만 문서로 받고 Office 형식은 거절한다", () => {
		// 종류 단위 판정만으로는 이 구분을 못 한다 — 그래서 형식 단위 함수가 따로 있다.
		expect(supportsAttachmentFormat("gemini", "pdf")).toBe(true);
		expect(supportsAttachmentFormat("gemini", "docx")).toBe(false);
		expect(supportsAttachmentFormat("gemini", "xlsx")).toBe(false);
		// Bedrock은 Office 형식을 네이티브로 받는다.
		expect(supportsAttachmentFormat("bedrock", "docx")).toBe(true);
	});

	it("MIME 타입을 형식별로 매핑한다", () => {
		expect(attachmentMimeType("png")).toBe("image/png");
		expect(attachmentMimeType("jpg")).toBe("image/jpeg");
		expect(attachmentMimeType("pdf")).toBe("application/pdf");
		expect(attachmentMimeType("zip")).toBeNull();
	});

	it("바이트열을 base64로 인코딩한다", () => {
		expect(bytesToBase64(new Uint8Array([104, 105]))).toBe("aGk=");
		expect(bytesToBase64(new Uint8Array([]))).toBe("");
	});
});

// ============================================
// supportsPromptCaching
// ============================================
/**
 * 캐싱은 최적화다. 지원하지 않는 모델에 cachePoint를 보내면 검증 오류로 요청 전체가
 * 실패하므로, 애매하면 붙이지 않는 쪽이 옳다.
 */
describe("supportsPromptCaching", () => {
	const LONG = MIN_CACHEABLE_PREFIX_CHARS;

	it("Bedrock 이외 백엔드는 항상 false다", () => {
		// OpenAI는 자동 캐싱, Ollama는 로컬, Gemini는 CachedContent 리소스 관리가 필요하다.
		for (const p of ["openai", "ollama", "gemini"] as const) {
			expect(supportsPromptCaching(p, "claude-sonnet-5", LONG)).toBe(false);
		}
	});

	it("지원 계열 모델은 true다", () => {
		for (const id of [
			"global.anthropic.claude-sonnet-5-20260101-v1:0",
			"global.anthropic.claude-opus-4-1",
			"global.anthropic.claude-haiku-5",
			"amazon.nova-pro-v1:0",
		]) {
			expect(supportsPromptCaching("bedrock", id, LONG)).toBe(true);
		}
	});

	it("구형·미지원 모델은 false다", () => {
		for (const id of [
			"anthropic.claude-3-sonnet-20240229-v1:0",
			"anthropic.claude-instant-v1",
			"meta.llama3-70b-instruct-v1:0",
			"amazon.nova-micro-v1:0",
			"global.openai.gpt-5.6-sol",
			"",
		]) {
			expect(supportsPromptCaching("bedrock", id, LONG)).toBe(false);
		}
	});

	it("접두어가 최소 길이에 못 미치면 false다", () => {
		// 미달인데 마커를 붙이면 아무 이득 없이 요청 모양만 복잡해진다.
		expect(supportsPromptCaching("bedrock", "claude-sonnet-5", LONG - 1)).toBe(false);
		expect(supportsPromptCaching("bedrock", "claude-sonnet-5", 0)).toBe(false);
		expect(supportsPromptCaching("bedrock", "claude-sonnet-5", LONG)).toBe(true);
	});

	it("두 자리 버전을 낮은 버전으로 오판하지 않는다", () => {
		expect(supportsPromptCaching("bedrock", "claude-sonnet-12", LONG)).toBe(true);
		expect(supportsPromptCaching("bedrock", "gpt-10-terra", LONG)).toBe(false);
	});
});

describe("backendsSupportingFormat", () => {
	it("이미지는 네 백엔드 모두를 돌려준다", () => {
		expect(backendsSupportingFormat("png").sort()).toEqual([
			"bedrock",
			"gemini",
			"ollama",
			"openai",
		]);
	});

	it("PDF는 Bedrock과 Gemini만이다", () => {
		expect(backendsSupportingFormat("pdf").sort()).toEqual(["bedrock", "gemini"]);
	});

	it("Office 형식은 Bedrock만이다", () => {
		expect(backendsSupportingFormat("docx")).toEqual(["bedrock"]);
		expect(backendsSupportingFormat("xlsx")).toEqual(["bedrock"]);
	});

	it("첨부 대상이 아닌 형식은 빈 배열이다", () => {
		// 안내 문구가 "어떤 백엔드도 지원하지 않습니다"로 갈리는 분기다.
		expect(backendsSupportingFormat("zip")).toEqual([]);
	});
});

describe("shortModelName: 하단 표시용 짧은 모델 이름", () => {
	it.each([
		["Global Anthropic Claude Opus 5.5", "Opus 5.5"],
		["GLOBAL Anthropic Claude Opus 4.5", "Opus 4.5"],
		["Global Claude Sonnet 4.5", "Sonnet 4.5"],
		["Global OpenAI GPT-6.1 Sol", "GPT-6.1 Sol"],
		["Global OpenAI GPT 5.4", "GPT 5.4"],
		["Global Moonshot AI Kimi K3.1", "Kimi K3.1"],
		["Global xAI Grok 4.7", "Grok 4.7"],
		["Global Z.AI GLM 5.3", "GLM 5.3"],
		// 프로파일 표기가 없는 이름(Gemini·OpenAI·Ollama)은 그대로
		["gemini-3.1-flash-lite", "gemini-3.1-flash-lite"],
		["gpt-5.4-mini", "gpt-5.4-mini"],
		["llama3.2:latest", "llama3.2:latest"],
	])("%s → %s", (input, expected) => {
		expect(shortModelName(input)).toBe(expected);
	});

	it("다 지워지는 이름은 원래 이름을 유지한다", () => {
		expect(shortModelName("Global")).toBe("Global");
		expect(shortModelName("")).toBe("");
	});
});
