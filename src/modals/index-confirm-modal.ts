// 큰 볼트 색인을 시작하기 전에 작업량(노트·임베딩 요청·토큰)을 보여 주고 묻는다

import { Modal, type App } from "obsidian";
import { noticeI18n } from "../notice-i18n";
import type { IndexEstimate, Locale } from "../types";

/** 작업량을 보여 주고 시작할지 묻는다. 답 없이 닫으면 시작하지 않는다. */
export function confirmIndexVault(app: App, locale: Locale, estimate: IndexEstimate): Promise<boolean> {
  return new Promise((resolve) => new IndexConfirmModal(app, locale, estimate, resolve).open());
}

export class IndexConfirmModal extends Modal {
  private isAnswered = false;

  constructor(
    app: App,
    private readonly locale: Locale,
    private readonly estimate: IndexEstimate,
    private readonly onAnswer: (isStarted: boolean) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const t = noticeI18n(this.locale);
    const { notes, requests, tokens } = this.estimate;
    this.setTitle(t.indexConfirmTitle);
    this.contentEl.createEl("p", { text: t.indexConfirmBody(notes, requests, tokens) });
    this.contentEl.createEl("p", { cls: "setting-item-description", text: t.indexConfirmHint });
    const row = this.contentEl.createDiv({ cls: "ba-tool-confirm-btn-row" });
    row.createEl("button", { text: t.indexConfirmCancel }).addEventListener("click", () => this.answer(false));
    row.createEl("button", { text: t.indexConfirmStart, cls: "mod-cta" }).addEventListener("click", () => this.answer(true));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.isAnswered) this.onAnswer(false);
  }

  private answer(isStarted: boolean): void {
    this.isAnswered = true;
    this.onAnswer(isStarted);
    this.close();
  }
}
