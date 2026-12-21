import { afterEach, describe, it, expect, vi } from "vitest";

// 볼트의 PDF 는 경로 → 쪽 글로 둔다. readBinary 가 경로를 바이트로 돌려주면 가짜 PDF.js 가 그 경로의 쪽을 연다.
const pdfs = vi.hoisted(() => new Map<string, string[]>());
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadPdfJs: async () => ({
    getDocument: ({ data }: { data: Uint8Array }) => {
      const pages = pdfs.get(new TextDecoder().decode(data)) ?? [];
      return {
        promise: Promise.resolve({
          numPages: pages.length,
          getPage: async (n: number) => ({ getTextContent: async () => ({ items: [{ str: pages[n - 1] }] }) }),
        }),
        destroy: async () => undefined,
      };
    },
  }),
}));

import { TFile } from "obsidian";
import { ToolExecutor } from "./obsidian-tools";
import { DEFAULT_READ_LIMITS, READ_NOTES_MAX_PATHS, type ReadLimits } from "./note-reader";
import { TOOL_I18N } from "./tool-result-i18n";
import { isToolError } from "./tool-failure-tracker";

/** 경로→본문 노트들을 가진 앱. 메타데이터 캐시의 헤딩은 본문의 `#` 줄로 만든다. */
function appWithNotes(notes: Record<string, string>): any {
  const files = new Map(
    [...Object.keys(notes), ...pdfs.keys()].map((path) => {
      const file = new TFile();
      file.path = path;
      file.extension = path.split(".").pop() ?? "";
      return [path, file] as const;
    })
  );
  return {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      cachedRead: async (file: TFile) => notes[file.path],
      readBinary: async (file: TFile) => new TextEncoder().encode(file.path).buffer,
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
    expect(result).toContain(`cut at character ${READ_NOTE_MAX_CHARS} of ${LONG.length}`);
    expect(result).toContain(`offset ${READ_NOTE_MAX_CHARS}`);
    expect(result).toMatch(/headings: 앞, 뒤\.\]$/);
  });

  it("헤딩 절이 상한을 넘어도 자른다", async () => {
    const result = await executorFor({ "long.md": LONG }).execute("read_note", { path: "long.md", heading: "앞" });

    expect(result.length).toBeLessThan(READ_NOTE_MAX_CHARS + 500);
    expect(result).toContain(`heading "앞" and offset ${READ_NOTE_MAX_CHARS}`);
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

  it("없는 노트를 알리고, 읽은 노트는 그대로 준다", async () => {
    const result = await executorFor(NOTES).execute("read_notes", { paths: ["Daily/01.md", "Daily/31.md"] });

    expect(isToolError(result)).toBe(false);
    expect(result).toContain("첫날 보고");
    expect(result).toContain(TOOL_I18N.en.notFound("Daily/31.md"));
  });

  it("없는 노트와 미룬 노트를 맨 앞에 적어, 결과 뒤가 잘려도 무엇을 못 읽었는지 남는다", async () => {
    const big = (mark: string) => `# ${mark}\n${"가".repeat(READ_NOTE_MAX_CHARS)}${mark}`;
    const notes = { "a.md": big("에이"), "b.md": big("비"), "c.md": big("씨") };
    const result = await executorFor(notes).execute("read_notes", { paths: ["a.md", "x.md", "b.md", "c.md"] });

    expect(result.startsWith(
      `${TOOL_I18N.en.notFound("x.md")}\n${TOOL_I18N.en.notesDeferred("c.md")}\n\n[1/2] Path: a.md`
    )).toBe(true);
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

  it("한 번에 보낼 양이 차면, 미룬 뒤의 노트는 파일을 읽지도 않는다", async () => {
    // 예전에는 노트 50개(PDF 포함)를 모두 읽은 뒤에 묶어, 보내지도 않을 파일을 읽느라 기다렸다.
    const app = appWithNotes({ "a.md": "가".repeat(900), "b.md": "나".repeat(900), "c.md": "다", "d.md": "라" });
    const cachedRead = vi.spyOn(app.vault, "cachedRead");
    const limits = { noteChars: 1_000, bundleChars: 1_500 };
    const executor = new ToolExecutor(app, {} as any, () => "templates", undefined, undefined, undefined, undefined, () => limits);

    const result = await executor.execute("read_notes", { paths: ["a.md", "b.md", "c.md", "d.md"] });

    expect(result).toContain(TOOL_I18N.en.notesDeferred("b.md, c.md, d.md"));
    expect(cachedRead.mock.calls.map(([file]) => (file as TFile).path)).toEqual(["a.md", "b.md"]);
  });

  it("한 번에 보내는 양도 모델 문맥 한도를 따른다", async () => {
    const notes = { "a.md": "가".repeat(900), "b.md": "나".repeat(900) };
    const result = await executorFor(notes, { noteChars: 1_000, bundleChars: 1_500 }).execute("read_notes", {
      paths: ["a.md", "b.md"],
    });

    expect(result).toContain("[1/1] Path: a.md");
    expect(result).toContain(TOOL_I18N.en.notesDeferred("b.md"));
  });

  it("중지하면 남은 노트를 읽지 않고 중지 오류로 끝난다", async () => {
    // 예전에는 Stop 을 눌러도 노트 50개(PDF 포함)를 끝까지 읽은 뒤에야 멈췄다.
    const controller = new AbortController();
    const app = appWithNotes({ "a.md": "가", "b.md": "나", "c.md": "다" });
    const cachedRead = vi.spyOn(app.vault, "cachedRead").mockImplementation(async (file: unknown) => {
      if ((file as TFile).path === "b.md") controller.abort();
      return "본문";
    });
    const executor = new ToolExecutor(app, {} as any, () => "templates");

    const reading = executor.execute("read_notes", { paths: ["a.md", "b.md", "c.md"] }, controller.signal);

    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(cachedRead).toHaveBeenCalledTimes(2);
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

describe("잘린 노트·절·쪽 이어 읽기(offset)", () => {
  afterEach(() => pdfs.clear());
  const LONG = "# 앞\n" + "가".repeat(READ_NOTE_MAX_CHARS) + "\n## 뒤\n" + "나".repeat(5000) + "\n끝 문장\n";
  const small = { noteChars: 1_000, bundleChars: 2_000 };

  it("잘린 노트는 안내한 offset 으로 잘린 자리부터 이어 읽는다", async () => {
    const result = await executorFor({ "long.md": LONG }).execute("read_note", { path: "long.md", offset: READ_NOTE_MAX_CHARS });

    expect(result).toBe(TOOL_I18N.en.pathHeader("long.md", LONG.slice(READ_NOTE_MAX_CHARS)));
  });

  it("하위 헤딩이 없는 긴 절도 같은 heading 과 offset 으로 끝까지 읽는다", async () => {
    // 예전에는 같은 heading 으로 다시 읽으면 같은 앞부분이 다시 나왔다.
    const note = "# 긴 절\n" + "가".repeat(1_500) + "끝 문장\n";
    const executor = executorFor({ "s.md": note }, small);

    const first = await executor.execute("read_note", { path: "s.md", heading: "긴 절" });
    const rest = await executor.execute("read_note", { path: "s.md", heading: "긴 절", offset: 1_000 });

    expect(first).toContain('heading "긴 절" and offset 1000');
    expect(first).not.toContain("끝 문장");
    expect(rest).toContain("끝 문장");
    expect(rest).not.toContain("# 긴 절");
  });

  it("한 쪽이 한도보다 긴 PDF 는 그 쪽 안의 offset 으로 이어 읽는다", async () => {
    pdfs.set("page.pdf", ["가".repeat(1_500) + "끝"]);
    const executor = executorFor({}, small);

    const first = await executor.execute("read_note", { path: "page.pdf" });
    const rest = await executor.execute("read_note", { path: "page.pdf", pages: "1-1", offset: 993 });

    // 쪽 표시 "[p. 1]\n"(7자) 뒤 993자를 보냈다.
    expect(first).toContain(TOOL_I18N.en.pdfCut(1, "1-1", 993));
    expect(rest).toBe(TOOL_I18N.en.pathHeader("page.pdf", "[p. 1]\n" + "가".repeat(507) + "끝"));
  });

  it("앞쪽이 스캔본이어도 글 없는 쪽이 한도를 채우지 않아, 뒤쪽의 글을 읽는다", async () => {
    // 예전에는 빈 쪽마다 [p. N] 표시가 한도를 채워, 글이 있는 쪽에 닿기 전에 "글이 없다"고 했다.
    pdfs.set("scan-first.pdf", [...Array<string>(300).fill(""), "본문 쪽"]);

    const result = await executorFor({}, small).execute("read_note", { path: "scan-first.pdf" });

    expect(result).toBe(TOOL_I18N.en.pathHeader("scan-first.pdf", "[p. 301]\n본문 쪽"));
  });

  it("offset 이 글 끝을 넘으면 더 읽을 글이 없다고 알린다", async () => {
    const note = "# 짧은 노트\n본문\n";

    const result = await executorFor({ "short.md": note }).execute("read_note", { path: "short.md", offset: 999 });

    expect(isToolError(result)).toBe(true);
    expect(result).toContain(TOOL_I18N.en.offsetPastEnd(999));
  });

  it("offset 이 0 이상의 정수가 아니면 읽지 않고 알린다", async () => {
    const executor = executorFor({ "short.md": "본문" });

    for (const offset of [-1, 1.5, "앞"]) {
      const result = await executor.execute("read_note", { path: "short.md", offset });
      expect(isToolError(result)).toBe(true);
      expect(result).toContain(TOOL_I18N.en.offsetInvalid(String(offset)));
    }
  });
});

describe("볼트의 PDF 읽기", () => {
  afterEach(() => pdfs.clear());

  it("read_note 는 PDF 의 글을 쪽 표시와 함께 읽는다", async () => {
    pdfs.set("papers/report.pdf", ["요약 쪽", "본론 쪽"]);

    const result = await executorFor({}).execute("read_note", { path: "papers/report.pdf" });

    expect(result).toBe(TOOL_I18N.en.pathHeader("papers/report.pdf", "[p. 1]\n요약 쪽\n\n[p. 2]\n본론 쪽"));
  });

  it("pages 를 주면 그 쪽만 읽는다", async () => {
    pdfs.set("report.pdf", ["하나", "둘", "셋"]);

    const result = await executorFor({}).execute("read_note", { path: "report.pdf", pages: "2" });

    expect(result).toBe(TOOL_I18N.en.pathHeader("report.pdf", "[p. 2]\n둘"));
  });

  it("긴 PDF 는 잘린 쪽부터 이어 읽을 범위를 알린다", async () => {
    pdfs.set("book.pdf", ["가".repeat(800), "나".repeat(800), "다".repeat(800)]);

    const result = await executorFor({}, { noteChars: 1_000, bundleChars: 2_000 }).execute("read_note", { path: "book.pdf" });

    // 1쪽(7+800자)과 줄바꿈 둘 뒤에 191자가 남아, 2쪽은 쪽 표시 뒤 184자까지 갔다.
    expect(result).toContain(TOOL_I18N.en.pdfCut(2, "2-3", 184));
    expect(result).not.toContain("다");
  });

  it("글이 없는 PDF(스캔본)와 쪽 범위가 틀린 요청은 도구 실패로 알린다", async () => {
    pdfs.set("scan.pdf", ["", ""]);
    const executor = executorFor({});

    const scanned = await executor.execute("read_note", { path: "scan.pdf" });
    const badPages = await executor.execute("read_note", { path: "scan.pdf", pages: "7" });

    expect(isToolError(scanned)).toBe(true);
    expect(scanned).toContain(TOOL_I18N.en.pdfNoText("scan.pdf"));
    expect(badPages).toContain(TOOL_I18N.en.pdfPages("7", 2));
  });

  it("read_notes 는 노트와 PDF 를 함께 읽고, 이미지 같은 바이너리는 읽지 않는다", async () => {
    pdfs.set("report.pdf", ["PDF 본문"]);
    const result = await executorFor({ "a.md": "# 노트\n본문\n", "photo.png": "\u0089PNG" }).execute("read_notes", {
      paths: ["a.md", "report.pdf", "photo.png"],
    });

    expect(result).toContain("[2/2] Path: report.pdf\n\n[p. 1]\nPDF 본문");
    expect(result).toContain(TOOL_I18N.en.notReadable("photo.png"));
  });

  it("녹음·영상·압축 파일은 열지 않고 읽을 수 없다고 알린다", async () => {
    // 예전에는 m4a·mp4·zip 을 글로 읽어 깨진 글자를 모델에 보냈고, 큰 영상도 통째로 읽었다.
    const app = appWithNotes({ "rec.m4a": "\u0000\u0000\u0000\u0018ftypM4A ", "clip.MP4": "\u0000\u0000ftyp", "a.zip": "PK\u0003\u0004" });
    const cachedRead = vi.spyOn(app.vault, "cachedRead");
    const executor = new ToolExecutor(app, {} as any, () => "templates");

    for (const path of ["rec.m4a", "clip.MP4", "a.zip"]) {
      const result = await executor.execute("read_note", { path });
      expect(isToolError(result)).toBe(true);
      expect(result).toContain(TOOL_I18N.en.notReadable(path));
    }
    expect(cachedRead).not.toHaveBeenCalled();
  });

  it("heading 을 넘겨도 바이너리는 열지 않거나 글로 보내지 않는다", async () => {
    // 예전에는 heading 이 있으면 바이너리 검사를 건너뛰고 파일을 통째로 읽었다.
    const app = appWithNotes({ "rec.m4a": "\u0000\u0000ftypM4A ", "dump.bin": "# 머리\nSQLite format 3\u0000" });
    const cachedRead = vi.spyOn(app.vault, "cachedRead");
    const executor = new ToolExecutor(app, {} as any, () => "templates");

    const media = await executor.execute("read_note", { path: "rec.m4a", heading: "머리" });
    expect(cachedRead).not.toHaveBeenCalled();
    const dump = await executor.execute("read_note", { path: "dump.bin", heading: "머리" });

    expect(media).toContain(TOOL_I18N.en.notReadable("rec.m4a"));
    expect(dump).toContain(TOOL_I18N.en.notReadable("dump.bin"));
  });

  it("확장자로 알 수 없는 바이너리도 앞부분에 NUL 이 있으면 읽지 않는다", async () => {
    const result = await executorFor({ "dump.bin": "SQLite format 3\u0000\u0010\u0000" }).execute("read_note", { path: "dump.bin" });

    expect(isToolError(result)).toBe(true);
    expect(result).toContain(TOOL_I18N.en.notReadable("dump.bin"));
  });
});

describe("read_note 의 빈 offset", () => {
  it("빈 문자열 offset 은 heading·pages 처럼 넘기지 않은 것으로 본다", async () => {
    // 작은 모델은 선택 인자를 "" 로 채운다. 예전에는 offset 만 형식 오류로 실패해 도구 실패로 셌다.
    const tools = executorFor({ "a.md": "본문" });
    for (const offset of ["", "  "]) {
      const result = await tools.execute("read_note", { path: "a.md", heading: "", pages: "", offset });
      expect(isToolError(result)).toBe(false);
      expect(result).toContain("본문");
    }
  });
});
