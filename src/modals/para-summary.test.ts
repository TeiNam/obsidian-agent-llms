import { describe, expect, it } from "vitest";
import { fakeElement, textsOf } from "../__mocks__/fake-element";
import { EMPTY_PLAN } from "../__mocks__/para-fixtures";
import { paraText } from "../para/i18n";
import type { ParaRunPlan } from "../para/planner";
import { MIN_GROUP_NOTES } from "../para/neighbors";
import { renderParaSummary } from "./para-summary";

const t = paraText("en");
const EMPTY: ParaRunPlan = EMPTY_PLAN;
const render = (plan: Partial<ParaRunPlan>) => {
  const el = fakeElement();
  renderParaSummary(el, { ...EMPTY, ...plan }, t);
  return textsOf(el);
};

describe("renderParaSummary", () => {
  it("0보다 큰 개수만 줄로 보인다", () => {
    const texts = render({ skipped: { ...EMPTY.skipped, noVector: 2, overLimit: 3 } });
    expect(texts).toEqual(expect.arrayContaining([t.skipNoVector(2), t.skipOverLimit(200, 3)]));
    expect(texts).not.toContain(t.kept(0));
    expect(texts).not.toContain(t.skipLlmFailed(0));
  });

  it("보호 폴더는 '경로 · 출처'로, 보호 파일은 출처마다 한 줄로 보인다", () => {
    const texts = render({
      protection: {
        folders: [
          { path: "Templates", sources: [{ kind: "self" }, { kind: "core", feature: "templates" }] },
          { path: "Excalidraw", sources: [{ kind: "plugin-name", name: "Excalidraw" }] },
        ],
        files: [{ source: { kind: "plugin", name: "Recent Files" }, count: 300 }],
      },
    });
    expect(texts).toEqual(expect.arrayContaining([
      t.protectedHeading(2),
      `Templates · ${t.sourceSelf}, ${t.sourceCore.templates}`,
      `Excalidraw · ${t.sourceNameMatch("Excalidraw")}`,
      t.protectedFiles("Recent Files", 300),
    ]));
  });

  it("백엔드가 멈추면 멈춘 까닭과 확인하지 못한 수를, 오류는 목록으로 보인다", () => {
    expect(render({ backendStop: { unchecked: 5 }, errors: ["a.md: 503"] }))
      .toEqual(expect.arrayContaining([t.backendStopped(10, 5), t.errorsHeading(1), "a.md: 503"]));
  });

  it("영어 화면의 요약에는 한글이 없다", () => {
    const texts = render({
      protection: { folders: [{ path: "Templates", sources: [{ kind: "self" }] }], files: [{ source: { kind: "core", feature: "daily-notes" }, count: 1 }] },
      unreadablePlugins: 1, kept: 2, backendStop: { unchecked: 1 },
      skipped: { noVector: 1, smallGroup: 1, nameTaken: 1, llmFailed: 1, overLimit: 1 },
    });
    expect(texts.join("\n")).not.toMatch(/[\uac00-\ud7a3]/);
  });

  // 건너뛴 줄은 실제로 세는 것과 맞아야 한다: 작은 폴더의 노트 수, 실패했거나 쓸 수 없는 답
  it("건너뛴 줄이 세는 대상을 정확히 말한다", () => {
    const small = { en: /notes/, ko: /노트/, ja: /ノート/ };
    const failed = { en: /unusable|could not be used/, ko: /답을 쓸 수 없/, ja: /回答を使えなかった/ };
    for (const locale of ["en", "ko", "ja"] as const) {
      const text = paraText(locale);
      expect(text.skipSmallGroup(2)).toMatch(small[locale]);
      expect(text.skipSmallGroup(2)).toContain(String(MIN_GROUP_NOTES));
      expect(text.skipLlmFailed(2)).toMatch(failed[locale]);
    }
  });
});
