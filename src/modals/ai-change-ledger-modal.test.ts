import { describe, expect, it, vi } from "vitest";
import type { AiChangeRecord, UndoResult } from "../ai-change-ledger";
import { aiChangeLabels, undoLastAiChange } from "./ai-change-ledger-modal";

const labels = aiChangeLabels("ko");
const record = (label: string) => ({ label }) as AiChangeRecord;

function fakeLedger(...results: UndoResult[]) {
  const undoLast = vi.fn<() => Promise<UndoResult>>();
  for (const result of results) undoLast.mockResolvedValueOnce(result);
  return { undoLast, discardLast: vi.fn(async () => null) };
}

describe("undoLastAiChange — 마지막 AI 변경 되돌리기 명령", () => {
  it("충돌한 기록을 건너뛰기로 고르면 빼고 그 이전 기록을 되돌린다", async () => {
    // 예전에는 마지막 기록이 충돌하면 그 아래 기록은 영영 되돌릴 수 없었다.
    const ledger = fakeLedger(
      { ok: false, reason: "conflict", record: record("edit b") },
      { ok: true, record: record("edit a") },
    );
    const notify = vi.fn();

    await undoLastAiChange(ledger, labels, async () => true, notify);

    expect(ledger.discardLast).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledExactlyOnceWith(labels.undone("edit a"));
  });

  it("건너뛰지 않으면 기록을 그대로 둔다", async () => {
    const ledger = fakeLedger({ ok: false, reason: "conflict", record: record("edit b") });
    const notify = vi.fn();

    await undoLastAiChange(ledger, labels, async () => false, notify);

    expect(ledger.discardLast).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("되돌리다 실패하면 이유를 알린다", async () => {
    const ledger = fakeLedger();
    ledger.undoLast.mockRejectedValueOnce(new Error("디스크 오류"));
    const notify = vi.fn();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await undoLastAiChange(ledger, labels, async () => true, notify);

    expect(notify).toHaveBeenCalledExactlyOnceWith(labels.failed("디스크 오류"));
    logged.mockRestore();
  });
});
