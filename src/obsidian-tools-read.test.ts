import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { ToolExecutor } from "./obsidian-tools";
import { READ_NOTE_MAX_CHARS } from "./note-reader";
import { TOOL_I18N } from "./tool-result-i18n";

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

function executorFor(notes: Record<string, string>): ToolExecutor {
  return new ToolExecutor(appWithNotes(notes), {} as any, () => "templates");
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

  it("상한 이하 노트는 그대로 보낸다", async () => {
    const note = "# 짧은 노트\n본문\n";
    const result = await executorFor({ "short.md": note }).execute("read_note", { path: "short.md" });

    expect(result).toBe(TOOL_I18N.en.pathHeader("short.md", note));
  });
});
