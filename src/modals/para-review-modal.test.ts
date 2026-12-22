import { expect, it, vi } from "vitest";
import { allElements, fakeElement, textsOf } from "../__mocks__/fake-element";
import { EMPTY_PLAN } from "../__mocks__/para-fixtures";
import { applyParaMoves, type ParaMoveProposal } from "../para/apply";
import { paraText } from "../para/i18n";
import { ParaReviewModal } from "./para-review-modal";

vi.mock("../para/apply", () => ({
  applyParaMoves: vi.fn(async (_app: unknown, approved: unknown[]) => ({ moved: approved, skipped: [], failed: [], createdRoots: [] })),
}));
const t = paraText("en");
const folderMove = { kind: "folder", from: "Inbox", to: "01. Projects/Inbox", reason: "Project notes." } as const;
const noteMove = { kind: "note", from: "02. Areas/a/s.md", to: "03. Resources/b/s.md", reason: "AWS reference." } as const;
function open(proposals: ParaMoveProposal[]) {
  const owner = { settings: { language: "en" }, aiChangeLedger: { runMoves: vi.fn(async (_l: string, _p: string[], action: () => unknown) => action()) } };
  const modal = new ParaReviewModal({} as any, owner as any, { ...EMPTY_PLAN, proposals, missingRoots: ["01. Projects"] });
  (modal as any).contentEl = fakeElement();
  modal.onOpen();
  return { modal, owner, elements: allElements((modal as any).contentEl), texts: textsOf((modal as any).contentEl) };
}

it("폴더 구역과 노트 구역을 나누고, 줄마다 이전 → 이후와 이유를 보인다. 처음엔 아무것도 체크하지 않는다", () => {
  const { texts, elements } = open([folderMove, noteMove]);
  expect(texts).toEqual(expect.arrayContaining([
    t.sectionFolders(1), t.sectionNotes(1),
    "Inbox → 01. Projects/Inbox", "Project notes.", "02. Areas/a/s.md → 03. Resources/b/s.md",
  ]));
  expect(elements.filter((el) => el.tag === "input").every((el) => el.checked === false)).toBe(true);
});

it("이유가 비어 있으면 이유 줄을 그리지 않는다", () => {
  const { elements } = open([{ ...noteMove, reason: "" }]);
  expect(elements.some((el) => el.cls === "ba-para-reason")).toBe(false);
});

it("제안이 없는 구역은 그리지 않는다", () => {
  const { texts } = open([noteMove]);
  expect(texts).not.toContain(t.sectionFolders(0));
});

it("폴더째 옮기는 제안이 있을 때만 경고를 보인다", () => {
  expect(open([folderMove]).texts).toContain(t.folderWarning);
  expect(open([noteMove]).texts).not.toContain(t.folderWarning);
});

it("목록 위에 새로 만들 루트를 보인다", () => {
  const { elements } = open([noteMove]);
  const roots = elements.findIndex((el) => el.text === t.rootsToCreate("01. Projects"));
  expect(roots).toBeGreaterThan(-1);
  expect(roots).toBeLessThan(elements.findIndex((el) => el.cls === "ba-approval-list"));
});

it("승인한 것만 원장의 runMoves 로 한 번에 옮긴다", async () => {
  const { modal, owner } = open([folderMove, noteMove]);
  const summary = await (modal as any).applyApproved([noteMove]);
  expect(owner.aiChangeLedger.runMoves).toHaveBeenCalledWith("para-organize", [noteMove.from, noteMove.to], expect.any(Function));
  expect(applyParaMoves).toHaveBeenCalledWith(expect.anything(), [noteMove]);
  expect(summary).toBe(t.applied(1, 0, 0));
});

it("실패한 항목이 있을 때만 알림에 실패 수를 보인다", () => {
  expect(t.applied(2, 0, 0)).not.toMatch(/could not be moved/);
  expect(t.applied(2, 1, 3)).toContain("3 could not be moved");
});
