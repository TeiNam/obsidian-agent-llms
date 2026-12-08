// 기능 정리 공지 — 0.9.0 이전 버전에서 올라온 사용자에게 한 번만 띄운다(settings-migration.ts).

import { Modal, type App } from "obsidian";
import { noticeI18n } from "../notice-i18n";
import type { Locale } from "../types";

export class UpdateNoticeModal extends Modal {
  constructor(app: App, private readonly locale: Locale) {
    super(app);
  }

  onOpen(): void {
    const t = noticeI18n(this.locale);
    this.setTitle(t.updateNoticeTitle);
    this.contentEl.createEl("p", { text: t.updateNoticeIntro });
    const list = this.contentEl.createEl("ul");
    list.createEl("li", { text: t.updateNoticeRemovedTodo });
    list.createEl("li", { text: t.updateNoticeRemovedPlugins });
    this.contentEl.createEl("p", { cls: "setting-item-description", text: t.updateNoticeKept });
    const row = this.contentEl.createDiv({ cls: "ba-tool-confirm-btn-row" });
    row.createEl("button", { text: t.updateNoticeOk, cls: "mod-cta" }).addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
