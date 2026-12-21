import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { ToolExecutor } from "./obsidian-tools";
import { DEFAULT_READ_LIMITS, READ_NOTES_MAX_PATHS, type ReadLimits } from "./note-reader";
import { TOOL_I18N } from "./tool-result-i18n";
import { isToolError } from "./tool-failure-tracker";

/** 경로→본문 노트들을 가진 앱. 메타데이터 캐시의 헤딩은 본문의 `#` 줄로 만든다. */
function appWithNotes(notes: Record<string, string>): any {
  const files = new Map(
    Object.keys(notes).map((path) => {
      const file = new TFile();
      file.path = path;
      return [path, file] as const;
    })
  );
  return {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      cachedRead: async (file: TFile) => notes[file.path],
    },
    metadataCache: {
      getFileCache: (file: TFile) => ({
        headings: [...notes[file.path].matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({
          heading: m[2],
          level: m[1].length,
          position: { start: { offset: m.index ?? 0 } },
        })),
      }),
    },
  };
}

const READ_NOTE_MAX_CHARS = DEFAULT_READ_LIMITS.noteChars;

function executorFor(notes: Record<string, string>, limits?: ReadLimits): ToolExecutor {
  const getLimits = limits ? () => limits : undefined;
  return new ToolExecutor(appWithNotes(notes), {} as any, () => "templates", undefined, undefined, undefined, undefined, getLimits);
}

describe("read_note 길이 상한", () => {
  const LONG = "# 앞\n" + "가".repeat(READ_NOTE_MAX_CHARS) + "\n## 뒤\n" + "나".repeat(5000) + "\n끝 문장\n";

  it("긴 노트는 앞부분만 보내고, 이어 읽을 헤딩을 알려 준다", async () => {
    const result = await executorFor({ "long.md": LONG }).execute("read_note", { path: "long.md" });

    expect(result.length).toBeLessThan(READ_NOTE_MAX_CHARS + 500);
    expect(result).not.toContain("끝 문장");
    // 잘린 자리가 든 절(앞)과 읽지 못한 절(뒤)을 heading 으로 이어 읽게 한다.
    expect(result).toContain(`${READ_NOTE_MAX_CHARS} of ${LONG.length} characters`);
    expect(result).toMatch(/headings: 앞, 뒤\]$/);
  });

  it("헤딩 절이 상한을 넘어도 자른다", async () => {
    const result = await executorFor({ "long.md": LONG }).execute("read_note", { path: "long.md", heading: "앞" });

    expect(result.length).toBeLessThan(READ_NOTE_MAX_CHARS + 500);
    expect(result).toContain("characters");
  });

  it("모델 문맥이 크면 그만큼 더 읽는다", async () => {
    const limits = { noteChars: READ_NOTE_MAX_CHARS * 2, bundleChars: READ_NOTE_MAX_CHARS * 4 };
    const result = await executorFor({ "long.md": LONG }, limits).execute("read_note", { path: "long.md" });

    expect(result).toContain("끝 문장");
  });

  it("상한 이하 노트는 그대로 보낸다", async () => {
    const note = "# 짧은 노트\n본문\n";
    const result = await executorFor({ "short.md": note }).execute("read_note", { path: "short.md" });

    expect(result).toBe(TOOL_I18N.en.pathHeader("short.md", note));
  });
});

describe("read_notes", () => {
  const NOTES = { "Daily/01.md": "# 1일\n첫날 보고\n", "Daily/02.md": "# 2일\n둘째 날 보고\n" };

  it("노트 여러 개를 한 번에 통째로 읽고, 번호와 경로를 붙인다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["Daily/01.md", "Daily/02.md"] });

    expect(result).toBe(
      `[1/2] ${TOOL_I18N.en.pathHeader("Daily/01.md", NOTES["Daily/01.md"])}\n\n` +
        `[2/2] ${TOOL_I18N.en.pathHeader("Daily/02.md", NOTES["Daily/02.md"])}`
    );
  });

  it("없는 노트는 끝에 적고, 읽은 노트는 그대로 준다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["Daily/01.md", "Daily/31.md"] });

    expect(isToolError(result)).toBe(false);
    expect(result).toContain("첫날 보고");
    expect(result).toContain(TOOL_I18N.en.notFound("Daily/31.md"));
  });

  it("하나도 읽지 못하면 도구 실패다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["x.md", "y.md"] });

    expect(isToolError(result)).toBe(true);
    expect(result).toContain("x.md");
  });

  it("한 번에 너무 커지면 뒤 노트는 읽지 않고 다음 호출로 미룬다", async () => {
    const big = (mark: string) => `# ${mark}\n${"가".repeat(READ_NOTE_MAX_CHARS)}${mark}`;
    const notes = { "a.md": big("에이"), "b.md": big("비"), "c.md": big("씨"), "d.md": "# 디\n짧다\n" };
    const result = await executorFor(notes).execute("read_notes", { paths: ["a.md", "b.md", "c.md", "d.md"] });

    expect(result).toContain("[1/2] Path: a.md");
    expect(result).toContain("[2/2] Path: b.md");
    expect(result).not.toContain("Path: c.md");
    // 순서를 지켜야 "나머지"가 분명하다. 짧은 d 도 미룬다.
    expect(result).toContain(TOOL_I18N.en.notesDeferred("c.md, d.md"));
  });

  it("한 번에 보내는 양도 모델 문맥 한도를 따른다", async () => {
    const notes = { "a.md": "가".repeat(900), "b.md": "나".repeat(900) };
    const result = await executorFor(notes, { noteChars: 1_000, bundleChars: 1_500 }).execute("read_notes", {
      paths: ["a.md", "b.md"],
    });

    expect(result).toContain("[1/1] Path: a.md");
    expect(result).toContain(TOOL_I18N.en.notesDeferred("b.md"));
  });

  it("같은 경로를 두 번 넘겨도 한 번만 읽는다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["Daily/01.md", "Daily/01.md"] });

    expect(result.startsWith("[1/1] ")).toBe(true);
  });

  it.each([
    ["빈 목록", []],
    ["문자열이 아닌 원소", ["Daily/01.md", 3]],
    ["목록이 아닌 값", "Daily/01.md"],
    ["너무 많은 경로", Array.from({ length: READ_NOTES_MAX_PATHS + 1 }, (_, i) => `n${i}.md`)],
  ])("paths 가 %s 이면 아무것도 읽지 않고 거부한다", async (_label, paths) => {
    const result = await executorFor(NOTES).execute("read_notes", { paths });

    expect(isToolError(result)).toBe(true);
    expect(result).toContain(TOOL_I18N.en.readNotesPaths(READ_NOTES_MAX_PATHS));
  });

  it("볼트 밖 경로가 섞이면 아무것도 읽지 않는다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["Daily/01.md", "../secret.md"] });

    expect(isToolError(result)).toBe(true);
    expect(result).not.toContain("첫날 보고");
    expect(result).toContain("../secret.md");
  });
});
