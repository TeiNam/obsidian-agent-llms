import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
	mapStopReason,
	filterEmbeddingModels,
	toOpenAITools,
	toOllamaTools,
	openAIToolCallsToBlocks,
	ollamaToolCallsToBlocks,
	generateToolUseId,
} from "./openai-compatible-format";
import type { ModelInfo, ToolDefinition } from "./types";

// ============================================
// 속성 기반 테스트: stopReason 매핑
// ============================================

describe("openai-compatible-format stopReason 매핑", () => {
	// Feature: multi-provider-ai-backends, Property 5: stopReason 매핑
	it("Property 5: 도구 호출 존재 시 항상 \"tool_use\", 미존재 시 stop/end_turn→\"end_turn\", length/max_tokens→\"max_tokens\", 그 외(임의 문자열/null)→\"end_turn\" 폴백으로 매핑한다", () => {
		// 종료 사유 원문 생성기:
		//  - 알려진 사유: "stop"/"end_turn"(→end_turn), "length"/"max_tokens"(→max_tokens)
		//  - 임의 문자열: 폴백 분기(end_turn) 검증
		//  - null: 폴백 분기(end_turn) 검증
		const knownEndTurn = fc.constantFrom("stop", "end_turn");
		const knownMaxTokens = fc.constantFrom("length", "max_tokens");
		const rawReasonArb = fc.oneof(
			knownEndTurn,
			knownMaxTokens,
			fc.string(), // 임의 문자열(알려지지 않은 사유 포함)
			fc.constant(null) // null 입력
		);

		// 도구 호출 존재 여부 boolean 조합
		const hasToolUseArb = fc.boolean();

		fc.assert(
			fc.property(rawReasonArb, hasToolUseArb, (rawReason, hasToolUse) => {
				const result = mapStopReason(rawReason, hasToolUse);

				if (hasToolUse) {
					// invariant 1: 도구 호출이 존재하면 종료 사유와 무관하게 항상 "tool_use"
					expect(result).toBe("tool_use");
				} else if (rawReason === "stop" || rawReason === "end_turn") {
					// invariant 2: stop/end_turn → "end_turn"
					expect(result).toBe("end_turn");
				} else if (rawReason === "length" || rawReason === "max_tokens") {
					// invariant 3: length/max_tokens → "max_tokens"
					expect(result).toBe("max_tokens");
				} else {
					// invariant 4: 그 외(임의 문자열/null) → "end_turn" 폴백
					expect(result).toBe("end_turn");
				}

				// 추가 invariant: 반환값은 항상 알려진 내부 값 집합에 속한다
				expect(["tool_use", "end_turn", "max_tokens"]).toContain(result);
			}),
			{ numRuns: 100 }
		);
	});
});

// ============================================
// 속성 기반 테스트: OpenAI 임베딩 모델 필터링
// ============================================

describe("openai-compatible-format OpenAI 임베딩 모델 필터링", () => {
	// Feature: multi-provider-ai-backends, Property 11: OpenAI 임베딩 모델 필터링
	it("Property 11: filterEmbeddingModels 결과의 모든 항목은 modelId에 \"embedding\"을 포함하고, 입력에서 \"embedding\"을 포함하는 모든 항목이 결과에 정확히 보존된다", () => {
		// modelId 생성기: "embedding"을 포함하는 모델과 미포함 모델을 섞어서 생성한다.
		//  - 임베딩 모델: 임의 접두/접미 토큰 사이에 "embedding"을 삽입 (예: "text-embedding-3-large")
		//  - 채팅 모델: "embedding"을 포함하지 않도록 제한된 문자 집합으로 구성 (예: "gpt-5.1")
		// 임의 토큰(접두/접미)에 사용할 문자 집합. "embedding"이 우연히 생성되지 않도록
		// 일반 모델명 문자(영숫자/하이픈/점)만 사용한다.
		const tokenChars = "abcdfghijklnopqrstuvwxyz0123456789.-".split("");
		const tokenArb = fc.string({ unit: fc.constantFrom(...tokenChars), maxLength: 12 });

		// "embedding"을 포함하는 modelId (앞뒤에 임의 토큰을 붙여 다양화)
		const embeddingModelId = fc
			.tuple(tokenArb, tokenArb)
			.map(([prefix, suffix]) => `${prefix}embedding${suffix}`);

		// "embedding"을 포함하지 않는 modelId.
		// 채팅 모델 후보를 우선 사용하되, 임의 토큰도 "embedding" 미포함을 보장하기 위해 필터링한다.
		const nonEmbeddingModelId = fc.oneof(
			fc.constantFrom(
				"gpt-5.1",
				"gpt-4o",
				"gpt-4-turbo",
				"o1-preview",
				"chatgpt-4o-latest",
				"davinci-002"
			),
			tokenArb.filter((s) => !s.includes("embedding"))
		);

		// ModelInfo 생성기: 위 두 종류의 modelId를 무작위로 섞어 단일 항목을 만든다.
		const modelInfoArb: fc.Arbitrary<ModelInfo> = fc
			.tuple(
				fc.oneof(embeddingModelId, nonEmbeddingModelId),
				fc.string({ maxLength: 20 }),
				fc.constantFrom("openai", "ollama", "bedrock", "gemini"),
				fc.boolean()
			)
			.map(([modelId, modelName, provider, isProfile]) => ({
				modelId,
				modelName,
				provider,
				isProfile,
			}));

		// 임베딩/비임베딩 모델이 혼합된 임의 길이 목록
		const modelsArb = fc.array(modelInfoArb, { maxLength: 30 });

		fc.assert(
			fc.property(modelsArb, (models) => {
				const result = filterEmbeddingModels(models);

				// invariant 1: 결과의 모든 항목은 modelId에 "embedding"을 포함한다(임베딩 모델만 선별)
				for (const m of result) {
					expect(m.modelId.includes("embedding")).toBe(true);
				}

				// invariant 2: 입력에서 "embedding"을 포함하는 모든 항목이 결과에 보존된다
				//   (정확한 선별 검증을 위해, 기대 결과는 입력 중 "embedding" 포함 항목 전체와 동일해야 한다)
				const expected = models.filter((m) => m.modelId.includes("embedding"));
				expect(result).toEqual(expected);

				// invariant 3: 누락/추가 없이 개수도 일치한다
				expect(result.length).toBe(expected.length);
			}),
			{ numRuns: 100 }
		);
	});
});

// ============================================
// 속성 기반 테스트: 도구 정의 매핑 보존
// ============================================

describe("openai-compatible-format 도구 정의 매핑 보존", () => {
	// Feature: multi-provider-ai-backends, Property 6: 도구 정의 매핑 보존
	it("Property 6: toOpenAITools/toOllamaTools는 빈 목록이면 undefined, 비어 있지 않으면 입력과 동일 개수 항목을 생성하고 각 name/description/input_schema를 function.parameters로 손실 없이 매핑한다", () => {
		// input_schema(JSON Schema 형태)에 들어갈 임의의 JSON 직렬화 가능한 객체 생성기.
		// 키-값을 가진 Record<string, unknown> 형태를 모사하되, 빈 객체도 허용한다.
		const jsonSchemaArb: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
			fc.string({ maxLength: 12 }),
			fc.oneof(
				fc.string(),
				fc.integer(),
				fc.boolean(),
				fc.constant(null),
				fc.array(fc.string(), { maxLength: 5 }),
				fc.dictionary(fc.string({ maxLength: 8 }), fc.string(), { maxKeys: 5 })
			),
			{ maxKeys: 6 }
		);

		// 단일 ToolDefinition 생성기: name/description/input_schema 필드를 임의로 채운다.
		const toolDefArb: fc.Arbitrary<ToolDefinition> = fc
			.tuple(fc.string({ maxLength: 30 }), fc.string({ maxLength: 60 }), jsonSchemaArb)
			.map(([name, description, input_schema]) => ({
				name,
				description,
				input_schema,
			}));

		// 도구 목록 생성기: 빈 목록(0개)과 N개(N≥1) 목록을 모두 포함하도록 minLength=0으로 둔다.
		const toolsArb = fc.array(toolDefArb, { maxLength: 12 });

		// 두 매퍼는 동일한 function 스키마(`{type:"function",function:{name,description,parameters}}`)를
		// 사용하므로 동일한 검증 로직을 공유한다.
		const mappers: Array<(tools: ToolDefinition[]) => unknown[] | undefined> = [
			toOpenAITools,
			toOllamaTools,
		];

		fc.assert(
			fc.property(toolsArb, (tools) => {
				for (const mapper of mappers) {
					const result = mapper(tools);

					if (tools.length === 0) {
						// invariant 1: 빈 목록이면 항상 undefined를 반환한다(요청에서 tools 생략, Req 5.3)
						expect(result).toBeUndefined();
						continue;
					}

					// invariant 2: 비어 있지 않으면 배열을 반환하며 입력과 개수가 정확히 일치한다(Req 5.1, 5.2)
					expect(Array.isArray(result)).toBe(true);
					expect((result as unknown[]).length).toBe(tools.length);

					// invariant 3: 각 항목은 function 스키마로 손실 없이 매핑된다.
					const arr = result as Array<Record<string, unknown>>;
					arr.forEach((item, i) => {
						const src = tools[i];

						// type은 항상 "function"
						expect(item.type).toBe("function");

						const fn = item.function as Record<string, unknown>;
						// name/description를 그대로 보존
						expect(fn.name).toBe(src.name);
						expect(fn.description).toBe(src.description);
						// input_schema는 function.parameters로 손실 없이(구조적 동일) 매핑
						expect(fn.parameters).toEqual(src.input_schema);
						// 참조 보존: 새 객체 복사 없이 동일 input_schema를 그대로 전달한다(손실 없음 보장)
						expect(fn.parameters).toBe(src.input_schema);
					});
				}
			}),
			{ numRuns: 200 }
		);
	});
});

// ============================================
// 속성 기반 테스트: 도구 호출 응답 변환 및 ID 부여
// ============================================

describe("openai-compatible-format 도구 호출 응답 변환 및 ID 부여", () => {
	// Feature: multi-provider-ai-backends, Property 7: 도구 호출 응답 변환 및 ID 부여
	it("Property 7: openAIToolCallsToBlocks/ollamaToolCallsToBlocks는 N개(N≥1) 도구 호출(일부/전부 ID 누락 포함)에 대해 정확히 N개의 ContentBlockToolUse를 생성하고 모든 블록이 비어 있지 않은 toolUseId를 가진다", () => {
		// 도구 호출 인자로 사용할 JSON 직렬화 가능한 객체 생성기.
		// OpenAI는 이 객체를 JSON 문자열로, Ollama는 객체 그대로 인자에 사용한다.
		const argsObjArb: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
			fc.string({ maxLength: 10 }),
			fc.oneof(
				fc.string(),
				fc.integer(),
				fc.boolean(),
				fc.constant(null),
				fc.array(fc.string(), { maxLength: 4 }),
				fc.dictionary(fc.string({ maxLength: 6 }), fc.string(), { maxKeys: 4 })
			),
			{ maxKeys: 5 }
		);

		// 도구 이름 생성기(임의 문자열, 빈 문자열 포함 가능)
		const nameArb = fc.string({ maxLength: 20 });

		// id 필드 표현 방식 생성기: 일부/전부 누락 케이스를 포함하도록 다양화한다.
		//  - 비어 있지 않은 문자열 id(제공됨)
		//  - 빈 문자열 id(누락으로 간주)
		//  - id 키 자체가 없음(undefined; 누락으로 간주)
		const idVariantArb = fc.oneof(
			fc.string({ minLength: 1, maxLength: 12 }).map((id) => ({ id })),
			fc.constant({ id: "" }),
			fc.constant({})
		);

		// OpenAI 도구 호출 생성기: function.arguments는 유효 JSON 문자열.
		const openAICallArb = fc
			.tuple(idVariantArb, nameArb, argsObjArb)
			.map(([idPart, name, argsObj]) => ({
				...idPart,
				type: "function",
				function: {
					name,
					// OpenAI는 인자를 유효한 JSON 문자열로 전달한다.
					arguments: JSON.stringify(argsObj),
				},
			}));

		// Ollama 도구 호출 생성기: function.arguments는 객체.
		const ollamaCallArb = fc
			.tuple(idVariantArb, nameArb, argsObjArb)
			.map(([idPart, name, argsObj]) => ({
				...idPart,
				function: {
					name,
					// Ollama는 인자를 객체로 전달한다.
					arguments: argsObj,
				},
			}));

		// N≥1 보장(minLength: 1)을 위해 각 호출 배열을 최소 1개로 생성한다.
		const openAICallsArb = fc.array(openAICallArb, { minLength: 1, maxLength: 12 });
		const ollamaCallsArb = fc.array(ollamaCallArb, { minLength: 1, maxLength: 12 });

		// --- OpenAI 변환 검증 ---
		fc.assert(
			fc.property(openAICallsArb, (calls) => {
				const blocks = openAIToolCallsToBlocks(calls);

				// invariant 1: 입력 N개에 대해 정확히 N개의 블록을 생성한다(Req 5.4)
				expect(blocks.length).toBe(calls.length);

				blocks.forEach((block) => {
					// invariant 2: 모든 블록은 type:"tool_use"
					expect(block.type).toBe("tool_use");
					// invariant 3: 모든 블록은 비어 있지 않은 toolUseId를 가진다(미제공 시 생성, Req 5.7)
					expect(typeof block.toolUseId).toBe("string");
					expect(block.toolUseId.length).toBeGreaterThan(0);
				});
			}),
			{ numRuns: 100 }
		);

		// --- Ollama 변환 검증 ---
		fc.assert(
			fc.property(ollamaCallsArb, (calls) => {
				const blocks = ollamaToolCallsToBlocks(calls);

				// invariant 1: 입력 N개에 대해 정확히 N개의 블록을 생성한다(Req 5.4)
				expect(blocks.length).toBe(calls.length);

				blocks.forEach((block) => {
					// invariant 2: 모든 블록은 type:"tool_use"
					expect(block.type).toBe("tool_use");
					// invariant 3: 모든 블록은 비어 있지 않은 toolUseId를 가진다(Ollama 미제공 시 생성, Req 5.7)
					expect(typeof block.toolUseId).toBe("string");
					expect(block.toolUseId.length).toBeGreaterThan(0);
				});
			}),
			{ numRuns: 100 }
		);
	});

	// Feature: multi-provider-ai-backends, Property 7: 도구 호출 응답 변환 및 ID 부여(보조 검증)
	it("Property 7(보조): generateToolUseId()는 항상 비어 있지 않은 문자열을 생성하여 ID 누락 호출의 폴백을 보장한다", () => {
		// ID가 전부 누락된(id 키 없음) 도구 호출만으로 구성된 배열을 생성하여
		// generateToolUseId() 폴백 경로가 모든 블록에 비어 있지 않은 ID를 부여하는지 검증한다.
		const noIdOpenAICallArb = fc
			.tuple(fc.string({ maxLength: 20 }), fc.dictionary(fc.string({ maxLength: 8 }), fc.string(), { maxKeys: 4 }))
			.map(([name, argsObj]) => ({
				type: "function",
				function: { name, arguments: JSON.stringify(argsObj) },
			}));

		const callsArb = fc.array(noIdOpenAICallArb, { minLength: 1, maxLength: 10 });

		fc.assert(
			fc.property(callsArb, (calls) => {
				const blocks = openAIToolCallsToBlocks(calls);
				// 모든 블록이 폴백 ID로 채워졌는지 확인(빈 ID 없음)
				blocks.forEach((block) => {
					expect(block.toolUseId.length).toBeGreaterThan(0);
				});
			}),
			{ numRuns: 100 }
		);

		// generateToolUseId 자체 검증: 직접 호출해도 항상 비어 있지 않은 문자열을 반환한다.
		expect(generateToolUseId().length).toBeGreaterThan(0);
	});
});

// ============================================
// 속성 기반 테스트: OpenAI 도구 인자 JSON round-trip
// ============================================

describe("openai-compatible-format OpenAI 도구 인자 JSON round-trip", () => {
	// Feature: multi-provider-ai-backends, Property 8: OpenAI 도구 인자 JSON round-trip
	it("Property 8: JSON 직렬화 가능한 임의 객체를 arguments 문자열로 만든 뒤 openAIToolCallsToBlocks로 변환하면 결과 블록의 input이 원래 객체와 구조적으로 동일하다", () => {
		// JSON 직렬화 가능한 값 생성기.
		// JSON.stringify→JSON.parse는 undefined/함수/심볼을 제거하고, NaN/Infinity는 null로,
		// -0은 0으로 변환하여 round-trip 동일성을 깨뜨린다. 따라서 생성기는 round-trip이
		// 보장되는 JSON-safe 값(string/유한 number(±0 제외 -0)/boolean/null/배열/객체)만 만든다.
		const jsonValueArb: fc.Arbitrary<unknown> = fc.letrec<{ value: unknown }>(
			(tie) => ({
				value: fc.oneof(
					fc.string(),
					fc.integer(),
					// NaN/Infinity 제외(JSON에서 null로 바뀜), -0 제외(0으로 바뀜)
					fc
						.double({ noNaN: true, noDefaultInfinity: true })
						.filter((n) => !Object.is(n, -0)),
					fc.boolean(),
					fc.constant(null),
					fc.array(tie("value"), { maxLength: 4 }),
					fc.dictionary(fc.string({ maxLength: 8 }), tie("value"), {
						maxKeys: 4,
					})
				),
			})
		).value;

		// input은 객체여야 하므로 최상위는 record/dictionary로 구성한다(빈 객체 포함).
		const argsObjectArb: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
			fc.string({ maxLength: 10 }),
			jsonValueArb,
			{ maxKeys: 6 }
		);

		fc.assert(
			fc.property(argsObjectArb, fc.string({ maxLength: 20 }), (argsObj, name) => {
				// 임의 객체를 JSON.stringify하여 OpenAI 도구 호출의 arguments 문자열로 만든다.
				const call = {
					id: "call_fixed",
					type: "function",
					function: {
						name,
						arguments: JSON.stringify(argsObj),
					},
				};

				const blocks = openAIToolCallsToBlocks([call]);

				// 단일 호출 → 단일 블록
				expect(blocks.length).toBe(1);

				// round-trip invariant: 결과 블록의 input은 원래 객체와 구조적으로 동일하다(Req 5.5)
				expect(blocks[0].input).toEqual(argsObj);

				// 보조 검증: JSON.parse(JSON.stringify(x))와도 동일(파서 동작 일관성)
				expect(blocks[0].input).toEqual(JSON.parse(JSON.stringify(argsObj)));
			}),
			{ numRuns: 200 }
		);
	});
});

// ============================================
// 예시 단위 테스트: JSON 파싱 실패 엣지 (Req 5.6)
// ============================================

describe("openai-compatible-format openAIToolCallsToBlocks JSON 파싱 실패 엣지", () => {
	// Req 5.6: 도구 호출 인자의 JSON 파싱에 실패하면 정상 호출로 반환하지 않고 오류를 throw한다.
	// 주의: 구현은 빈/공백 arguments 문자열을 {}로 처리(throw 안 함)하므로,
	//       반드시 "비어 있지 않은" invalid JSON 문자열로만 검증한다.

	// 비어 있지 않은 잘못된 JSON 문자열 예시 모음
	// (각 문자열은 JSON.parse가 실패하는 형태이며, trim 후에도 비어 있지 않다.)
	const invalidJsonSamples = [
		"{invalid", // 닫히지 않은 객체
		"not json", // JSON이 아닌 일반 텍스트
		"{'a':1}", // 작은따옴표 사용(유효 JSON 아님)
		"{a:1}", // 키에 따옴표 없음
		'{"a":}', // 값 누락
		"[1,2,", // 닫히지 않은 배열
		"undefined", // JSON 리터럴 아님
		"{,}", // 잘못된 구분자
	];

	it("Req 5.6: 비어 있지 않은 잘못된 JSON 문자열을 arguments로 주입하면 throw한다", () => {
		for (const badArgs of invalidJsonSamples) {
			const call = {
				id: "call_1",
				type: "function",
				function: {
					name: "doSomething",
					arguments: badArgs,
				},
			};
			// 잘못된 JSON은 JSON.parse 실패 → 예외 전파(정상 호출 미반환)
			expect(() => openAIToolCallsToBlocks([call])).toThrow();
		}
	});

	it("Req 5.6: 유효 호출과 잘못된 JSON 호출이 섞여 있으면 전체 변환이 throw한다(정상 호출 미반환)", () => {
		const calls = [
			{
				id: "call_ok",
				type: "function",
				function: {
					name: "validTool",
					arguments: JSON.stringify({ key: "value" }),
				},
			},
			{
				id: "call_bad",
				type: "function",
				function: {
					name: "brokenTool",
					arguments: "{invalid json", // 비어 있지 않은 invalid JSON
				},
			},
		];
		// 하나라도 파싱 실패하면 결과 배열을 정상 반환하지 않고 throw한다.
		expect(() => openAIToolCallsToBlocks(calls)).toThrow();
	});
});
