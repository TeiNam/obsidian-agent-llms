// 업데이트 안내 — 1.0.0 이전 버전에서 올라온 사용자에게 한 번만 띄운다(settings-migration.ts).
// 뺀 기능과 함께 새 기능·바뀐 점·고친 점의 요점을 보이고, 전체 내역은 CHANGELOG 로 잇는다.

import { Modal, type App } from "obsidian";
import { noticeI18n } from "../notice-i18n";
import type { Locale } from "../types";

const CHANGELOG_URL = "https://github.com/TeiNam/obsidian-agent-llms/blob/main/CHANGELOG.md";

interface NoticeSection {
  heading: string;
  items: Record<string, string>;
  note?: string;
}

export class UpdateNoticeModal extends Modal {
  constructor(app: App, private readonly locale: Locale) {
    super(app);
  }

  onOpen(): void {
    const t = noticeI18n(this.locale).updateNotice;
    this.setTitle(t.title);
    this.contentEl.createEl("p", { text: t.intro });
    const sections: NoticeSection[] = [t.removed, t.added, t.changed, t.fixed];
    for (const section of sections) this.renderSection(section);

    this.contentEl.createEl("p").createEl("a", { text: t.changelog, href: CHANGELOG_URL });
    const row = this.contentEl.createDiv({ cls: "ba-tool-confirm-btn-row" });
    row.createEl("button", { text: t.ok, cls: "mod-cta" }).addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderSection(section: NoticeSection): void {
    this.contentEl.createEl("h4", { text: section.heading });
    const list = this.contentEl.createEl("ul");
    for (const item of Object.values(section.items)) list.createEl("li", { text: item });
    if (section.note) this.contentEl.createEl("p", { cls: "setting-item-description", text: section.note });
  }
}
