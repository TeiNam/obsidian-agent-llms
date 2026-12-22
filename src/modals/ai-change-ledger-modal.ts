import { Modal, Setting } from "obsidian";
import type { App } from "obsidian";
import { changedPaths } from "../ai-change-ledger";
import type { AiChangeLedger, AiChangeRecord } from "../ai-change-ledger";
import { getErrorMessage } from "../error-utils";
import type { Locale } from "../types";

export const AI_CHANGE_I18N = {
  en: {
    title: "AI Change Ledger",
    empty: "No AI changes have been recorded.",
    viewCommand: "Open AI change ledger",
    undoCommand: "Undo last AI change",
    undone: (label: string) => `Undid AI change: ${label}`,
    conflictTitle: "This AI change cannot be undone",
    conflictDetail: (label: string) =>
      `Files touched by "${label}" changed again afterwards. Skip this record to undo the change before it. The files stay as they are now.`,
    skip: "Skip this record",
    cancel: "Cancel",
    failed: (message: string) => `Could not undo the AI change: ${message}`,
  },
  ko: {
    title: "AI 변경 원장",
    empty: "기록된 AI 변경 작업이 없습니다.",
    viewCommand: "AI 변경 원장 열기",
    undoCommand: "마지막 AI 변경 되돌리기",
    undone: (label: string) => `AI 변경을 되돌렸습니다: ${label}`,
    conflictTitle: "이 AI 변경은 되돌릴 수 없습니다",
    conflictDetail: (label: string) =>
      `"${label}" 작업 뒤에 파일이 다시 바뀌었습니다. 이 기록을 건너뛰면 그 이전 변경을 되돌립니다. 파일은 지금 그대로 둡니다.`,
    skip: "이 기록 건너뛰기",
    cancel: "취소",
    failed: (message: string) => `AI 변경을 되돌리지 못했습니다: ${message}`,
  },
  ja: {
    title: "AI変更履歴",
    empty: "記録されたAI変更はありません。",
    viewCommand: "AI変更履歴を開く",
    undoCommand: "最後のAI変更を元に戻す",
    undone: (label: string) => `AI変更を元に戻しました: ${label}`,
    conflictTitle: "このAI変更は元に戻せません",
    conflictDetail: (label: string) =>
      `「${label}」の後にファイルが再び変更されました。この記録をスキップすると、その前の変更を元に戻します。ファイルは今のまま残ります。`,
    skip: "この記録をスキップ",
    cancel: "キャンセル",
    failed: (message: string) => `AI変更を元に戻せませんでした: ${message}`,
  },
} as const;

type AiChangeLabels = (typeof AI_CHANGE_I18N)[Locale];

export function aiChangeLabels(locale: Locale): AiChangeLabels {
  return AI_CHANGE_I18N[locale] ?? AI_CHANGE_I18N.en;
}

/**
 * 마지막 AI 변경을 되돌린다. 그 뒤에 파일이 바뀌어 막힌 기록은 사용자가 고르면 건너뛰고
 * 그 이전 기록을 이어서 되돌린다.
 */
export async function undoLastAiChange(
  ledger: Pick<AiChangeLedger, "undoLast" | "discardLast">,
  labels: AiChangeLabels,
  askSkip: (record: AiChangeRecord) => Promise<boolean>,
  notify: (message: string) => void,
): Promise<void> {
  try {
    for (;;) {
      const result = await ledger.undoLast();
      if (result.ok && result.record) return notify(labels.undone(result.record.label));
      if (result.reason !== "conflict" || !result.record) return notify(labels.empty);
      if (!(await askSkip(result.record))) return;
      await ledger.discardLast();
    }
  } catch (error) {
    console.error("AI 변경 되돌리기 실패:", error);
    notify(labels.failed(getErrorMessage(error)));
  }
}

/** 충돌한 기록을 건너뛸지 묻는다. 창을 그냥 닫으면 건너뛰지 않는다. */
export function askSkipConflict(app: App, locale: Locale, record: AiChangeRecord): Promise<boolean> {
  return new Promise((resolve) => new AiChangeConflictModal(app, aiChangeLabels(locale), record, resolve).open());
}

class AiChangeConflictModal extends Modal {
  private isAnswered = false;

  constructor(
    app: App,
    private labels: AiChangeLabels,
    private record: AiChangeRecord,
    private onAnswer: (shouldSkip: boolean) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.labels.conflictTitle);
    this.contentEl.createEl("p", { text: this.labels.conflictDetail(this.record.label) });
    this.contentEl.createDiv({
      cls: "setting-item-description",
      text: changedPaths(this.record).join(", "),
    });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText(this.labels.skip).setDestructive().onClick(() => this.answer(true)))
      .addButton((button) => button.setButtonText(this.labels.cancel).onClick(() => this.answer(false)));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.isAnswered) this.onAnswer(false);
  }

  private answer(shouldSkip: boolean): void {
    this.isAnswered = true;
    this.onAnswer(shouldSkip);
    this.close();
  }
}

export class AiChangeLedgerModal extends Modal {
  constructor(
    app: App,
    private locale: Locale,
    private records: readonly AiChangeRecord[],
  ) {
    super(app);
  }

  onOpen(): void {
    const t = aiChangeLabels(this.locale);
    this.setTitle(t.title);
    this.contentEl.empty();
    if (this.records.length === 0) {
      this.contentEl.createEl("p", { text: t.empty });
      return;
    }

    const list = this.contentEl.createEl("ol", { cls: "ba-ai-change-ledger" });
    for (const record of this.records) {
      const row = list.createEl("li");
      row.createEl("strong", { text: record.label });
      row.createSpan({ text: ` — ${new Date(record.createdAt).toLocaleString()}` });
      row.createDiv({
        cls: "setting-item-description",
        text: changedPaths(record).join(", "),
      });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
