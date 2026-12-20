import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { bytesToBase64 } from "./provider-utils";
import { toOpenAIMessages, toOllamaMessages } from "./openai-compatible-format";
import type { ConverseMessage } from "./types";

// ============================================
// 속성 기반 테스트: 메시지 매핑 일관성
// ============================================

describe("openai-compatible-format 메시지 매핑 일관성", () => {
	// Feature: multi-provider-ai-backends, Property 9: 메시지 매핑 일관성
	it("Property 9: toOpenAIMessages/toOllamaMessages는 role(user/assistant)을 보존하고 text/tool_use/tool_result 블록을 공급자 구조로 매핑하며, 각 tool_result가 원 도구 호출 식별자와 일관 매칭된다", () => {
		// --- JSON 직렬화가 round-trip되는 안전한 값 생성기 ---
		// OpenAI는 도구 인자를 JSON 문자열로 직렬화하므로, JSON.parse(JSON.stringify(x))가
		// 원본과 구조적으로 동일해야 검증이 성립한다. 따라서 undefined/함수/심볼/NaN/Infinity/-0
		// 같이 round-trip을 깨뜨리는 값은 제외한다.
		const jsonSafeValue: fc.Arbitrary<unknown> = fc.letrec<{ value: unknown }>(
			(tie) => ({
				value: fc.oneof(
					fc.string(),
					fc.integer(),
					fc
						.double({ noNaN: true, noDefaultInfinity: true })
						.filter((n) => !Object.is(n, -0)),
					fc.boolean(),
					fc.constant(null),
					fc.array(tie("value"), { maxLength: 3 }),
					fc.dictionary(fc.string({ maxLength: 6 }), tie("value"), {
						maxKeys: 3,
					})
				),
			})
		).value;

		// 도구 호출 인자(input) 객체 생성기 — 최상위는 항상 객체(Record)
		const inputArb: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
			fc.string({ maxLength: 8 }),
			jsonSafeValue,
			{ maxKeys: 4 }
		);

		// 도구 호출/결과 쌍 생성기. idCore로 고유성을 보장하여 식별자 매칭 검증이 명확해진다.
		const pairArb = fc.record({
			idCore: fc.string({ minLength: 1, maxLength: 8 }),
			name: fc.string({ maxLength: 15 }),
			input: inputArb,
			result: fc.string({ maxLength: 30 }),
		});

		// idCore 기준으로 중복 없는 쌍 목록(빈 목록 포함). 각 쌍은 assistant tool_use 1개와
		// 이를 참조하는 user tool_result 1개를 만들어 식별자 매칭을 검증한다.
		const pairsArb = fc.uniqueArray(pairArb, {
			selector: (p) => p.idCore,
			maxLength: 5,
		});

		// 블록 표현 방식: 구현은 Bedrock 스타일 중첩과 평면 판별 유니온을 모두 인식한다.
		// 두 표현을 모두 exercise하기 위해 시나리오 단위로 무작위 선택한다.
		const repArb = fc.constantFrom<"flat" | "nested">("flat", "nested");

		// 텍스트 블록 생성(공급자 매퍼는 text 필드를 가진 블록을 텍스트로 인식한다)
		const makeTextBlock = (text: string, rep: "flat" | "nested"): unknown =>
			rep === "nested" ? { text } : { type: "text", text };

		// tool_use 블록 생성(중첩: {toolUse:{...}}, 평면: {type:"tool_use",...})
		const makeToolUseBlock = (
			id: string,
			name: string,
			input: Record<string, unknown>,
			rep: "flat" | "nested"
		): unknown =>
			rep === "nested"
				? { toolUse: { toolUseId: id, name, input } }
				: { type: "tool_use", toolUseId: id, name, input };

		// tool_result 블록 생성(중첩: {toolResult:{toolUseId,content:[{text}]}}, 평면: {type:"tool_result",tool_use_id,content})
		const makeToolResultBlock = (
			id: string,
			content: string,
			rep: "flat" | "nested"
		): unknown =>
			rep === "nested"
				? { toolResult: { toolUseId: id, content: [{ text: content }] } }
				: { type: "tool_result", tool_use_id: id, content };

		fc.assert(
			fc.property(
				pairsArb,
				fc.string({ maxLength: 20 }), // 선행 user 텍스트
				fc.string({ maxLength: 20 }), // 후행 assistant 텍스트
				repArb,
				repArb,
				repArb,
				(rawPairs, leadingText, trailingText, textRep, toolUseRep, toolResultRep) => {
					// idCore에 접두사를 붙여 실제 식별자를 구성한다.
					const pairs = rawPairs.map((p) => ({
						id: `call_${p.idCore}`,
						name: p.name,
						input: p.input,
						result: p.result,
					}));

					// 대화 구성: [선행 user 텍스트] → 각 쌍마다 [assistant tool_use, user tool_result] → [후행 assistant 텍스트]
					const messages: ConverseMessage[] = [];
					messages.push({
						role: "user",
						content: [makeTextBlock(leadingText, textRep)],
					});
					for (const p of pairs) {
						messages.push({
							role: "assistant",
							content: [makeToolUseBlock(p.id, p.name, p.input, toolUseRep)],
						});
						messages.push({
							role: "user",
							content: [makeToolResultBlock(p.id, p.result, toolResultRep)],
						});
					}
					messages.push({
						role: "assistant",
						content: [makeTextBlock(trailingText, textRep)],
					});

					const expectedIds = new Set(pairs.map((p) => p.id));

					// ===== OpenAI 매핑 검증 =====
					{
						const out = toOpenAIMessages(messages) as Array<
							Record<string, unknown>
						>;

						// invariant: 모든 출력 엔트리의 role은 user/assistant/tool 중 하나
						for (const e of out) {
							expect(["user", "assistant", "tool"]).toContain(e.role);
						}

						const assistantEntries = out.filter((e) => e.role === "assistant");
						const userEntries = out.filter((e) => e.role === "user");
						const toolEntries = out.filter((e) => e.role === "tool");

						// invariant: 입력 assistant 메시지 수와 출력 assistant 엔트리 수 일치(각 assistant→1 엔트리)
						expect(assistantEntries.length).toBe(pairs.length + 1);
						// invariant: 텍스트를 가진 user 메시지(선행)만 user 엔트리로 보존 → 정확히 1개
						expect(userEntries.length).toBe(1);
						expect(userEntries[0].content).toBe(leadingText);
						// invariant: tool_result 블록 수와 tool 엔트리 수 일치
						expect(toolEntries.length).toBe(pairs.length);

						// invariant: 식별자 매칭 — tool 엔트리의 tool_call_id 집합 == 원 도구 호출 id 집합
						const toolCallIds = new Set(
							toolEntries.map((e) => e.tool_call_id as string)
						);
						expect(toolCallIds).toEqual(expectedIds);

						// invariant: assistant tool_calls의 id 집합도 동일(호출↔결과 일관 매칭)
						const assistantToolCallIds = new Set<string>();
						for (const a of assistantEntries) {
							const tcs = a.tool_calls as
								| Array<Record<string, unknown>>
								| undefined;
							if (tcs) {
								for (const tc of tcs) {
									assistantToolCallIds.add(tc.id as string);
								}
							}
						}
						expect(assistantToolCallIds).toEqual(expectedIds);

						// 쌍별 상세: tool 결과 내용 + tool_call 인자 round-trip + 이름 보존
						for (const p of pairs) {
							const toolMsg = toolEntries.find(
								(e) => e.tool_call_id === p.id
							);
							expect(toolMsg).toBeDefined();
							expect((toolMsg as Record<string, unknown>).content).toBe(
								p.result
							);

							let foundTc: Record<string, unknown> | undefined;
							for (const a of assistantEntries) {
								const tcs = a.tool_calls as
									| Array<Record<string, unknown>>
									| undefined;
								if (tcs) {
									const hit = tcs.find((t) => t.id === p.id);
									if (hit) foundTc = hit;
								}
							}
							expect(foundTc).toBeDefined();
							const tc = foundTc as Record<string, unknown>;
							expect(tc.type).toBe("function");
							const fn = tc.function as Record<string, unknown>;
							expect(fn.name).toBe(p.name);
							// OpenAI 인자는 JSON 문자열 → 파싱하면 원 input과 구조적으로 동일
							expect(JSON.parse(fn.arguments as string)).toEqual(p.input);
						}

						// invariant: 후행 assistant 텍스트는 role:"assistant"로 보존되며 tool_calls가 없다(role 미교환)
						const textAssistant = assistantEntries.find(
							(a) => a.content === trailingText && a.tool_calls === undefined
						);
						expect(textAssistant).toBeDefined();
					}

					// ===== Ollama 매핑 검증 =====
					{
						const out = toOllamaMessages(messages) as Array<
							Record<string, unknown>
						>;

						for (const e of out) {
							expect(["user", "assistant", "tool"]).toContain(e.role);
						}

						const assistantEntries = out.filter((e) => e.role === "assistant");
						const userEntries = out.filter((e) => e.role === "user");
						const toolEntries = out.filter((e) => e.role === "tool");

						expect(assistantEntries.length).toBe(pairs.length + 1);
						expect(userEntries.length).toBe(1);
						expect(userEntries[0].content).toBe(leadingText);
						expect(toolEntries.length).toBe(pairs.length);

						// Ollama tool 엔트리는 tool_call_id를 사용하지 않으며, 매칭은 순서로 보장된다(Req 5.8).
						for (const e of toolEntries) {
							expect(e.tool_call_id).toBeUndefined();
						}
						// 순서 기반 매칭: tool 결과 내용 시퀀스가 입력 쌍의 결과 시퀀스와 일치
						expect(toolEntries.map((e) => e.content)).toEqual(
							pairs.map((p) => p.result)
						);

						// assistant tool_calls(객체 인자) — 순서대로 이름/인자 보존
						const toolCallEntries = assistantEntries.filter(
							(a) => a.tool_calls !== undefined
						);
						expect(toolCallEntries.length).toBe(pairs.length);
						toolCallEntries.forEach((a, i) => {
							const tcs = a.tool_calls as Array<Record<string, unknown>>;
							expect(tcs.length).toBe(1);
							const fn = tcs[0].function as Record<string, unknown>;
							expect(fn.name).toBe(pairs[i].name);
							// Ollama 인자는 객체 그대로 보존(구조적 동일)
							expect(fn.arguments).toEqual(pairs[i].input);
						});

						// 후행 assistant 텍스트 role 보존 + tool_calls 없음
						const textAssistant = assistantEntries.find(
							(a) => a.content === trailingText && a.tool_calls === undefined
						);
						expect(textAssistant).toBeDefined();
					}
				}
			),
			{ numRuns: 150 }
		);
	});
});

// provider-utils.test.ts 의 "첨부 능력 판정"과 짝이다. 판정이 변환기의 실제 동작과 어긋나면 안 된다.
describe("변환기가 첨부를 실제로 전달한다", () => {
	const PNG_BYTES = new Uint8Array([137, 80, 78, 71]);
	const imageMessage = [
		{
			role: "user" as const,
			content: [
				{ image: { format: "png", source: { bytes: PNG_BYTES } } },
				{ text: "이 이미지를 설명해줘" },
			],
		},
	];

	it("OpenAI는 이미지를 image_url 데이터 URL로 보낸다", () => {
		const out = toOpenAIMessages(imageMessage) as Array<Record<string, unknown>>;

		expect(out).toHaveLength(1);
		const parts = out[0].content as Array<Record<string, unknown>>;
		expect(Array.isArray(parts)).toBe(true);
		const image = parts.find((p) => p.type === "image_url");
		expect((image?.image_url as Record<string, string>).url).toBe(
			`data:image/png;base64,${bytesToBase64(PNG_BYTES)}`
		);
		// 같은 메시지의 텍스트도 함께 실린다.
		expect(parts.find((p) => p.type === "text")?.text).toBe("이 이미지를 설명해줘");
	});

	it("Ollama는 이미지를 메시지 레벨 images 배열로 보낸다", () => {
		const out = toOllamaMessages(imageMessage) as Array<Record<string, unknown>>;

		expect(out).toHaveLength(1);
		expect(out[0].images).toEqual([bytesToBase64(PNG_BYTES)]);
		expect(out[0].content).toBe("이 이미지를 설명해줘");
	});

	it("이미지가 없으면 content는 문자열 그대로다(기존 동작 유지)", () => {
		const textOnly = [{ role: "user" as const, content: [{ text: "안녕" }] }];

		expect((toOpenAIMessages(textOnly)[0] as Record<string, unknown>).content).toBe("안녕");
		const ollama = toOllamaMessages(textOnly)[0] as Record<string, unknown>;
		expect(ollama.content).toBe("안녕");
		expect(ollama.images).toBeUndefined();
	});

	it("문서 블록은 OpenAI·Ollama에서 실리지 않는다(지원하지 않는다고 판정한 것과 일치)", () => {
		const doc = [
			{
				role: "user" as const,
				content: [
					{ document: { format: "pdf", name: "x", source: { bytes: PNG_BYTES } } },
					{ text: "요약해줘" },
				],
			},
		];

		expect(JSON.stringify(toOpenAIMessages(doc))).not.toContain("base64");
		expect(JSON.stringify(toOllamaMessages(doc))).not.toContain("base64");
		// 텍스트는 유실되지 않는다.
		expect(JSON.stringify(toOpenAIMessages(doc))).toContain("요약해줘");
	});

	it("바이트가 없는 media 블록은 무시한다", () => {
		const empty = [
			{
				role: "user" as const,
				content: [
					{ image: { format: "png", source: { bytes: new Uint8Array([]) } } },
					{ text: "질문" },
				],
			},
		];

		const out = toOpenAIMessages(empty)[0] as Record<string, unknown>;
		// 전달할 것이 없으므로 파트 배열로 바꾸지 않는다.
		expect(out.content).toBe("질문");
	});

	it("이미지만 붙이고 질문 없이 보내도 메시지가 만들어진다", () => {
		const imageOnly = [
			{
				role: "user" as const,
				content: [{ image: { format: "png", source: { bytes: PNG_BYTES } } }],
			},
		];

		expect(toOpenAIMessages(imageOnly)).toHaveLength(1);
		expect(toOllamaMessages(imageOnly)).toHaveLength(1);
	});
});

// 도구 라운드 한도에서 마지막 답을 받을 때, 지시를 마지막 도구 결과 메시지에 붙인다(agent-loop.ts).
// 공급자 형식으로 바꿔도 도구 결과(본문 포함)가 먼저 가고 지시 글이 뒤따라야 한다.
describe("한도 마지막 턴: 도구 결과와 지시가 한 user 메시지에 있을 때", () => {
	const LIMIT_TURN: ConverseMessage[] = [
		{
			role: "user",
			content: [
				{ toolResult: { toolUseId: "t1", name: "read_note", content: [{ text: "본문" }] } },
				{ text: "지시" },
			],
		},
	];

	it("OpenAI 는 tool 메시지(본문 포함) 뒤에 user 글을 둔다", () => {
		expect(toOpenAIMessages(LIMIT_TURN)).toMatchObject([
			{ role: "tool", tool_call_id: "t1", content: "본문" },
			{ role: "user", content: "지시" },
		]);
	});

	it("Ollama 도 tool 메시지(본문 포함) 뒤에 user 글을 둔다", () => {
		expect(toOllamaMessages(LIMIT_TURN)).toMatchObject([
			{ role: "tool", content: "본문" },
			{ role: "user", content: "지시" },
		]);
	});
});
