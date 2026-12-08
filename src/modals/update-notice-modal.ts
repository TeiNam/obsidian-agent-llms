// 1.0.0 대규모 업데이트 안내 — 1.0.0 이전 버전에서 올라온 사용자에게 한 번만 띄운다(settings-migration.ts).
// 뺀 기능·새 기능·바뀐 점·고친 점·보안을 모두 보이고, 하단에 CHANGELOG 링크와 후원 배너를 둔다.

import { Modal, type App } from "obsidian";
import { updateNoticeI18n } from "../update-notice-i18n";
import { renderSponsorBanner } from "../sponsor-banner";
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
    const t = updateNoticeI18n(this.locale);
    const { removed, added, changed, fixed, security } = t.sections;
    this.setTitle(t.title);
    this.contentEl.createEl("p", { text: t.intro });
    const sections: NoticeSection[] = [removed, added, changed, fixed, security];
    for (const section of sections) this.renderSection(section);

    this.contentEl.createEl("p").createEl("a", { text: t.changelog, href: CHANGELOG_URL });
    renderSponsorBanner(this.contentEl.createDiv(), t.sponsor);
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
