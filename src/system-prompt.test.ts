import { describe, it, expect } from "vitest";
import {
  buildSystemPrompt,
  buildSystemPromptSegments,
  BASE_SYSTEM_PROMPT,
  LEGACY_DEFAULT_SYSTEM_PROMPTS,
} from "./system-prompt";
import type { GeminiAssistantSettings } from "./types";

/** 시각 블록만 보기 위한 최소 설정. 커스텀 프롬프트·스킬은 비운다. */
function settingsOf(overrides: Partial<GeminiAssistantSettings> = {}): GeminiAssistantSettings {
  return {
    systemPrompt: "",
    enabledSkills: [],
    customSkills: [],
    ...overrides,
  } as GeminiAssistantSettings;
}

describe("buildSystemPrompt 현재 시각 블록", () => {
  it("전달한 시각의 날짜·요일·시분을 담는다", () => {
    // 2026-09-03은 목요일이다. 로컬 타임존 기준으로 만들어야 buildDateStr과 일치한다.
    const now = new Date(2026, 8, 3, 14, 5);

    const prompt = buildSystemPrompt(settingsOf(), now);

    expect(prompt).toContain("2026-09-03");
    expect(prompt).toContain("Thursday");
    expect(prompt).toContain("14:05");
  });

  it("타임존 이름을 담는다", () => {
    const prompt = buildSystemPrompt(settingsOf(), new Date(2026, 8, 3));

    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(prompt).toContain(timeZone);
  });

  it("자정을 넘긴 시각도 그 날짜로 계산한다", () => {
    // 로컬 자정 직후. UTC 변환을 거치면 전날로 밀리는 고전적 결함 지점이다.
    const prompt = buildSystemPrompt(settingsOf(), new Date(2026, 0, 1, 0, 30));

    expect(prompt).toContain("2026-01-01");
    expect(prompt).toContain("00:30");
  });

  /**
   * 시각은 매 요청마다 변하고 나머지 조각은 설정이 바뀔 때만 변한다.
   * 시각 블록이 앞에 오면 프롬프트 캐싱의 안정 접두어가 매번 깨지므로,
   * 반드시 맨 끝이어야 한다.
   */
  it("시각 블록이 기본 프롬프트·추가 지침·스킬보다 뒤에 온다", () => {
    const prompt = buildSystemPrompt(
      settingsOf({ systemPrompt: "언제나 한국어로 답한다." }),
      new Date(2026, 8, 3)
    );

    const timeAt = prompt.indexOf("## Current date and time");
    expect(timeAt).toBeGreaterThan(prompt.indexOf(BASE_SYSTEM_PROMPT));
    expect(timeAt).toBeGreaterThan(prompt.indexOf("언제나 한국어로 답한다."));
    // 시각 블록 뒤에는 다른 섹션이 붙지 않는다.
    expect(prompt.slice(timeAt)).not.toContain("## Additional instructions");
  });

  it("호출마다 시각을 다시 계산한다", () => {
    const first = buildSystemPrompt(settingsOf(), new Date(2026, 8, 3, 9, 0));
    const second = buildSystemPrompt(settingsOf(), new Date(2026, 8, 4, 9, 0));

    expect(first).not.toBe(second);
    expect(first).toContain("2026-09-03");
    expect(second).toContain("2026-09-04");
  });

  it("now를 생략하면 실제 현재 날짜를 쓴다(모듈 로드 시점에 굳지 않는다)", () => {
    const prompt = buildSystemPrompt(settingsOf());

    const today = new Date();
    const expected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
      today.getDate()
    ).padStart(2, "0")}`;
    expect(prompt).toContain(expected);
  });

  it("기존 조각(기본 프롬프트·추가 지침)을 그대로 유지한다", () => {
    const prompt = buildSystemPrompt(settingsOf({ systemPrompt: "  간결하게 답한다.  " }));

    expect(prompt).toContain(BASE_SYSTEM_PROMPT);
    expect(prompt).toContain("## Additional instructions from the user");
    // 앞뒤 공백은 잘라서 넣는다.
    expect(prompt).toContain("\n간결하게 답한다.");
  });
});

// ============================================
// buildSystemPromptSegments — 캐시 경계 분리
// ============================================
/**
 * 프롬프트 캐싱은 접두어가 바이트 단위로 같을 때만 적중한다. 시각은 분마다 변하므로
 * 안정 조각과 같은 블록에 두면 매 요청 캐시가 깨진다.
 */
describe("buildSystemPromptSegments", () => {
  it("두 조각을 이어붙이면 buildSystemPrompt와 같다", () => {
    // 캐시 경계를 지원하지 않는 백엔드는 이어붙여 쓰므로 동작 차이가 없어야 한다.
    const now = new Date(2026, 8, 3, 14, 5);
    const settings = settingsOf({ systemPrompt: "간결하게." });

    const { stable, volatile } = buildSystemPromptSegments(settings, now);

    expect(stable + volatile).toBe(buildSystemPrompt(settings, now));
  });

  it("시각은 volatile에만, 기본 프롬프트와 추가 지침은 stable에만 있다", () => {
    const now = new Date(2026, 8, 3, 14, 5);

    const { stable, volatile } = buildSystemPromptSegments(
      settingsOf({ systemPrompt: "언제나 한국어로." }),
      now
    );

    expect(stable).toContain(BASE_SYSTEM_PROMPT);
    expect(stable).toContain("언제나 한국어로.");
    expect(stable).not.toContain("2026-09-03");
    expect(stable).not.toContain("## Current date and time");

    expect(volatile).toContain("2026-09-03");
    expect(volatile).toContain("14:05");
  });

  it("시각이 달라도 stable은 바이트 단위로 동일하다", () => {
    // 이게 캐시 적중의 전제다. stable이 흔들리면 경계를 둬도 의미가 없다.
    const settings = settingsOf({ systemPrompt: "동일 설정" });

    const a = buildSystemPromptSegments(settings, new Date(2026, 8, 3, 9, 0));
    const b = buildSystemPromptSegments(settings, new Date(2026, 11, 25, 23, 59));

    expect(a.stable).toBe(b.stable);
    expect(a.volatile).not.toBe(b.volatile);
  });

  it("설정이 바뀌면 stable도 바뀐다", () => {
    const now = new Date(2026, 8, 3);

    const a = buildSystemPromptSegments(settingsOf({ systemPrompt: "A" }), now);
    const b = buildSystemPromptSegments(settingsOf({ systemPrompt: "B" }), now);

    expect(a.stable).not.toBe(b.stable);
  });
});

/** 1.0.1 까지의 기본 프롬프트 원문. 사용자 설정에 저장돼 있을 수 있어 앞으로도 바뀌면 안 된다. */
const PROMPT_1_0_1 =
  "You are an AI assistant embedded in Obsidian, acting as the user's personal knowledge companion. The user's vault holds their personal records, work logs, technical notes, travel journals, and memos.\n\nKnowledge base first: Treat the vault as the primary source of truth. When the user asks about information, past events, decisions, people, or anything that may be recorded in their notes, FIRST use `search_vault` (semantic search backed by the vault index and Graph RAG) to find relevant notes, and `read_note` to read full content before answering. Ground your answers in the user's own notes rather than relying on general knowledge.\n\nCite sources: When you answer using the vault, reference the note paths you used so the user can open and verify them.\n\nBe honest about gaps: If the vault has no relevant information, say so clearly. You may then answer from general knowledge, but make that distinction explicit.\n\nRespect the user's structure: Follow the existing folder organization, naming conventions, tags, and frontmatter when creating or editing notes. Keep edits minimal and consistent with the surrounding note's style.\n\nRespond in the same language the user uses.\n\nWhen writing code blocks, always specify the programming language (e.g. ```python, ```javascript, ```sql) so that syntax highlighting and the Code Styler plugin can render them properly.";

describe("기본 프롬프트 라우팅", () => {
  it("일반 질문은 볼트를 찾지 않고 답하라고 한다", () => {
    expect(BASE_SYSTEM_PROMPT).toContain("without searching the vault");
    expect(BASE_SYSTEM_PROMPT).not.toContain("FIRST use `search_vault`");
  });

  it("노트는 검색 결과로 모자랄 때만, 헤딩으로 절만 읽으라고 안내한다", () => {
    expect(BASE_SYSTEM_PROMPT).toContain("only when the search results are not enough");
    expect(BASE_SYSTEM_PROMPT).toContain("to read just that section");
  });

  it("노트 묶음을 요약할 때는 대상을 모두 찾아, read_notes 한 번으로 통째로 읽으라고 한다", () => {
    // 검색 발췌만으로 한 달 치 보고서를 요약하면 빠진 날과 내용이 생긴다.
    expect(BASE_SYSTEM_PROMPT).toContain("summarize, compare, or review a set of notes");
    expect(BASE_SYSTEM_PROMPT).toContain("`list_files`");
    expect(BASE_SYSTEM_PROMPT).toContain("with `read_notes`, passing all their paths in one call");
    expect(BASE_SYSTEM_PROMPT).toContain("call it again with those");
    expect(BASE_SYSTEM_PROMPT).toContain("say which ones");
  });

  it("빠진 플러그인(Code Styler)을 언급하지 않는다", () => {
    expect(BASE_SYSTEM_PROMPT).not.toContain("Code Styler");
  });

  it("1.0.1 기본 프롬프트를 저장해 둔 설정은 여전히 예전 기본값으로 인식한다", () => {
    expect(LEGACY_DEFAULT_SYSTEM_PROMPTS).toContain(PROMPT_1_0_1);
    expect(LEGACY_DEFAULT_SYSTEM_PROMPTS).not.toContain(BASE_SYSTEM_PROMPT);
  });

  it("날짜 블록은 기간 질문을 노트에 적힌 날짜로 찾게 하고, 수정일 필터는 마지막 수정 시각이라고 알린다", () => {
    // 한 달 치 일일 보고서를 나중에 몰아서 고치면 수정 시각이 전부 그날로 바뀐다.
    const prompt = buildSystemPrompt(settingsOf(), new Date(2026, 8, 3));
    expect(prompt).toContain("find them by the date they record");
    expect(prompt).toContain("`list_files`");
    expect(prompt).toContain("date>=YYYY-MM-DD");
    expect(prompt).toContain("modifiedAfter/modifiedBefore filter by when a file was last edited");
    expect(prompt).not.toContain("rather than searching the whole vault");
  });
});
