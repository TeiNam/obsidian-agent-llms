import { expect, it, vi } from "vitest";
import { allElements, fakeElement, textsOf } from "../__mocks__/fake-element";
import { EMPTY_PLAN } from "../__mocks__/para-fixtures";
import { ensureMissingRoots } from "../para/apply";
import { paraText } from "../para/i18n";
import { planParaReorganize } from "../para/planner";
import { ParaModal } from "./para-modal";
import { ParaReviewModal } from "./para-review-modal";

vi.mock("../para/planner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../para/planner")>()),
  planParaReorganize: vi.fn(),
}));
vi.mock("../para/apply", () => ({ ensureMissingRoots: vi.fn(async () => ["01. Projects"]), applyParaMoves: vi.fn() }));
const t = paraText("en");
const noteMove = { kind: "note", from: "a.md", to: "02. Areas/a.md", reason: "r" } as const;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
function openModal() {
  const modal = new ParaModal({} as any, { settings: { language: "en" } } as any);
  (modal as any).contentEl = fakeElement();
  modal.onOpen();
  const elements = () => allElements((modal as any).contentEl);
  const button = (text: string) => elements().find((el) => el.tag === "button" && el.text === text);
  const click = (text: string) => button(text).listeners.click();
  return { modal, button, click, texts: () => textsOf((modal as any).contentEl) };
}
const planned = vi.mocked(planParaReorganize);

it("시작을 누르기 전에는 아무것도 하지 않는다", () => {
  openModal();
  expect(planned).not.toHaveBeenCalled();
});

it("제안이 있으면 진행 모달을 닫고 승인 화면을 연다", async () => {
  planned.mockResolvedValueOnce({ kind: "plan", plan: { ...EMPTY_PLAN, proposals: [noteMove] } });
  const opened = vi.spyOn(ParaReviewModal.prototype, "open");
  const closed = vi.spyOn(ParaModal.prototype, "close");
  openModal().click(t.start);
  await flush();
  expect(opened).toHaveBeenCalledOnce();
  expect(closed).toHaveBeenCalledOnce();
});

it("같은 분류의 루트가 여럿이면 정리해 달라고 알린다", async () => {
  planned.mockResolvedValueOnce({ kind: "duplicate-roots", duplicates: [{ category: "projects", folders: ["01. Projects", "Projects"] }] });
  const m = openModal();
  m.click(t.start);
  await flush();
  expect(m.texts()).toEqual(expect.arrayContaining([t.duplicateRoots, t.duplicateRootLine(t.categoryNames.projects, "01. Projects, Projects")]));
});

it("옮길 것이 없고 루트가 없으면 폴더 만들기 버튼으로 루트를 만든다", async () => {
  planned.mockResolvedValueOnce({ kind: "plan", plan: { ...EMPTY_PLAN, missingRoots: ["01. Projects"] } });
  const m = openModal();
  m.click(t.start);
  await flush();
  expect(m.texts()).toContain(t.nothingToMove);
  m.click(t.createRoots);
  await flush();
  expect(ensureMissingRoots).toHaveBeenCalledOnce();
});

it("폴더 만들기를 누르면 끝날 때까지 버튼을 꺼 두 번 누를 수 없고, 실패하면 다시 켠다", async () => {
  planned.mockResolvedValueOnce({ kind: "plan", plan: { ...EMPTY_PLAN, missingRoots: ["01. Projects"] } });
  vi.mocked(ensureMissingRoots).mockRejectedValueOnce(new Error("disk full"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const m = openModal();
  m.click(t.start);
  await flush();
  m.click(t.createRoots);
  expect(m.button(t.createRoots).disabled).toBe(true);
  await flush();
  expect(m.button(t.createRoots).disabled).toBe(false);
  log.mockRestore();
});

it("제안이 없는데 백엔드가 멈췄으면 멈춘 사실이 머리말이고, 요약에서 되풀이하지 않는다", async () => {
  planned.mockResolvedValueOnce({ kind: "plan", plan: { ...EMPTY_PLAN, backendStop: { unchecked: 7 } } });
  const m = openModal();
  m.click(t.start);
  await flush();
  const stopped = t.backendStopped(10, 7);
  expect(m.texts()).not.toContain(t.nothingToMove);
  expect(m.texts().filter((text) => text === stopped)).toHaveLength(1);
  expect(textsOf((m.modal as any).contentEl)[0]).toBe(stopped);
});

it("중지를 누르면 실행을 멈추고 '중지했습니다'를 보인다", async () => {
  planned.mockImplementationOnce((_host, { signal }) => new Promise((_resolve, reject) =>
    signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")))));
  const m = openModal();
  m.click(t.start);
  m.click(t.stop);
  await flush();
  expect(m.texts()).toContain(t.stopped);
});

it("중지를 누르면 진행 중인 호출이 끝나기를 기다리는 동안 '중지하는 중'을 보이고 중지 버튼을 끈다", () => {
  planned.mockImplementationOnce(() => new Promise(() => {}));
  const m = openModal();
  m.click(t.start);
  m.click(t.stop);
  expect(m.texts()).toContain(t.stopping);
  expect(m.button(t.stop).disabled).toBe(true);
});

it("그 밖의 예외는 실패 문구로 보인다", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  planned.mockRejectedValueOnce(new Error("boom"));
  const m = openModal();
  m.click(t.start);
  await flush();
  expect(m.texts()).toContain(t.failed("boom"));
  log.mockRestore();
});

it("모달을 닫으면 진행 중인 실행을 멈춘다", () => {
  let seen: AbortSignal | undefined;
  planned.mockImplementationOnce((_host, { signal }) => { seen = signal; return new Promise(() => {}); });
  const m = openModal();
  m.click(t.start);
  m.modal.onClose();
  expect(seen?.aborted).toBe(true);
});

it("닫은 뒤에 끝난 실행은 아무것도 그리지 않는다", async () => {
  let finish: (value: any) => void = () => {};
  planned.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const m = openModal();
  m.click(t.start);
  m.modal.onClose();
  finish({ kind: "plan", plan: { ...EMPTY_PLAN, missingRoots: ["01. Projects"] } });
  await flush();
  expect(m.texts()).toEqual([]);
});

it("결과를 그리다 난 오류는 사라지지 않고 로그로 남으며, 실패 문구로 보이지 않는다", async () => {
  planned.mockResolvedValueOnce({ kind: "plan", plan: { ...EMPTY_PLAN, proposals: [noteMove] } });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const m = openModal();
  // 실제 Obsidian 의 close() 는 onClose() 를 부른다
  vi.spyOn(ParaModal.prototype, "close").mockImplementationOnce(() => m.modal.onClose());
  vi.spyOn(ParaReviewModal.prototype, "open").mockImplementationOnce(() => { throw new Error("render boom"); });
  m.click(t.start);
  await flush();
  expect(log).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ message: "render boom" }));
  expect(m.texts()).not.toContain(t.failed("render boom"));
  log.mockRestore();
});
