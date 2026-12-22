import { describe, it, expect, vi } from "vitest";
import {
  parseJudgeReply,
  paraSystemPrompt,
  notePrompt,
  folderPrompt,
  noteExcerpt,
  categoryOptions,
  rootOptions,
  askJudge,
} from "./judge";

const options = [
  { value: "03. Resources/b", folder: "03. Resources/b", hint: "nearest notes: b1; b2" },
  { value: "02. Areas", folder: "02. Areas", hint: "areas root" },
];

describe("parseJudgeReply", () => {
  it("고를 수 있는 값이면 그 값과 이유를 돌려준다", () => {
    expect(parseJudgeReply('{"choice": "03. Resources/b", "reason": "AWS 자료다."}', options))
      .toEqual({ kind: "move", option: options[0], reason: "AWS 자료다." });
  });

  it("keep 은 그대로 두기다", () => {
    expect(parseJudgeReply('{"choice": "keep", "reason": "홈 노트"}', options)).toEqual({ kind: "keep" });
  });

  it.each([
    '```json\n{"choice": "`03. Resources/b/`", "reason": "r"}\n```',
    '먼저 {"choice": "x"} 를 생각했지만 답은 {"choice": "03. resources/B", "reason": "r"}',
    '{"choice": "03. Resources/b/note.md", "reason": "r"}',
  ])("꾸밈을 떼고 맞춘다: %s", (text) => {
    expect(parseJudgeReply(text, options)).toMatchObject({ kind: "move", option: options[0] });
  });

  it.each([
    '{"choice": "04. Archives", "reason": "r"}',
    '{"choice": "03. Resources/new", "reason": "r"}',
    "projects",
    "",
    '{"reason": "r"}',
  ])("허용 밖이거나 읽을 수 없으면 invalid: %s", (text) => {
    expect(parseJudgeReply(text, options)).toEqual({ kind: "invalid" });
  });

  it("대소문자까지 같은 값을 먼저 고른다", () => {
    const two = [{ value: "R/aws", folder: "R/aws" }, { value: "R/AWS", folder: "R/AWS" }];
    expect(parseJudgeReply('{"choice": "R/AWS", "reason": "r"}', two)).toMatchObject({ option: two[1] });
  });

  it("모델이 NFC 로 적은 경로도 볼트의 NFD 경로에 맞춘다", () => {
    const nfd = "03. Resources/자료".normalize("NFD");
    const one = [{ value: nfd, folder: nfd }];
    expect(parseJudgeReply('{"choice": "03. Resources/자료", "reason": "r"}', one)).toMatchObject({ option: one[0] });
  });

  it("이유는 한 줄로 접고 200자에서 자른다", () => {
    const reply = parseJudgeReply(JSON.stringify({ choice: "02. Areas", reason: `a\n  b ${"x".repeat(300)}` }), options);
    expect(reply.kind === "move" && reply.reason.startsWith("a b ") && reply.reason.length === 200).toBe(true);
  });
});

describe("프롬프트와 값 목록", () => {
  it("시스템 프롬프트는 정의·질문 순서·keep 을 담고, Archives 는 담지 않고, 이유를 UI 언어로 쓰게 한다", () => {
    const text = paraSystemPrompt("ko");
    expect(text).toContain("Is it a project? If not, is it an area? If not, is it a resource?");
    expect(text).toContain('"keep"');
    expect(text.toLowerCase()).not.toContain("archive");
    expect(text).toContain("Korean");
  });

  it("노트 프롬프트에 경로·제목·발췌와 고를 수 있는 값을 모두 넣는다", () => {
    const text = notePrompt({ path: "02. Areas/a/s.md", title: "s", excerpt: "본문" }, options);
    for (const part of ["02. Areas/a/s.md", "s", "본문", "- keep", "- 03. Resources/b — nearest notes: b1; b2", "- 02. Areas — areas root"]) {
      expect(text).toContain(part);
    }
  });

  it("폴더 프롬프트에 폴더 이름과 최근 노트 제목을 넣는다", () => {
    const text = folderPrompt({ name: "Inbox", titles: ["회의", "할 일"] }, categoryOptions({ projects: null, areas: null, resources: null, archives: null }));
    for (const part of ["Inbox", "회의; 할 일", "- keep", "- projects", "- areas", "- resources"]) expect(text).toContain(part);
  });

  it("발췌는 프론트매터를 빼고 앞 1,500자다", () => {
    expect(noteExcerpt(`---\ntags: [a]\n---\n${"가".repeat(2000)}`)).toBe("가".repeat(1500));
  });

  it("분류 값은 루트로 가고, 자기 루트는 뺀다", () => {
    const roots = { projects: null, areas: "Areas", resources: null, archives: null };
    expect(categoryOptions(roots, "areas")).toEqual([
      { value: "projects", folder: "01. Projects" },
      { value: "resources", folder: "03. Resources" },
    ]);
    expect(rootOptions(roots, "projects")).toEqual([
      { value: "Areas", folder: "Areas", hint: "areas root" },
      { value: "03. Resources", folder: "03. Resources", hint: "resources root" },
    ]);
  });

  it("askJudge 는 설정한 클라이언트를 256 토큰으로 부르고, 백엔드 오류는 그대로 올린다", async () => {
    const ai = { converseLight: vi.fn(async () => ({ text: '{"choice": "keep", "reason": "r"}' })) };
    expect(await askJudge(ai, "p", options, "en")).toEqual({ kind: "keep" });
    expect(ai.converseLight).toHaveBeenCalledWith("p", paraSystemPrompt("en"), 256);
    ai.converseLight.mockRejectedValueOnce(new Error("429"));
    await expect(askJudge(ai, "p", options, "en")).rejects.toThrow("429");
  });
});
