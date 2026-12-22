// 업데이트 안내 — 이번 안내를 아직 보지 않은 기존 사용자에게 한 번만 띄운다(settings-migration.ts isUpdateNoticeDue).
// 이번 버전(1.1.0)의 변경을 먼저, 이어서 1.0.6·1.0.5·1.0.2 변경, 1.0.1 추가 사항과 1.0.0 대규모 업데이트의 뺀 기능·새 기능·바뀐 점·고친 점·보안을 모두 보이고,
// 하단에 CHANGELOG 링크와 후원 배너를 둔다.

import { Modal, type App } from "obsidian";
import { updateNoticeI18n } from "../update-notice-i18n";
import { renderSponsorBanner } from "../sponsor-banner";
import { repoFileUrl } from "../branding";
import type { Locale } from "../types";

const CHANGELOG_URL = repoFileUrl("CHANGELOG.md");

interface NoticeSection {
  heading: string;
  items: Record<string, string>;
  note?: string;
}

/** 버전 하나의 변경. 절은 문구 파일에 적은 순서대로 보인다. */
interface NoticeVersion {
  heading: string;
  sections: Record<string, NoticeSection>;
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
    for (const version of [t.latest, t.v106, t.v105, t.v102]) this.renderVersion(version);
    this.contentEl.createEl("h4", { text: t.previous.heading });
    this.renderItems(t.previous.items);
    this.contentEl.createEl("h4", { text: t.majorHeading });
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

  private renderVersion(version: NoticeVersion): void {
    this.contentEl.createEl("h4", { text: version.heading });
    for (const section of Object.values(version.sections)) this.renderSection(section);
  }

  private renderItems(items: Record<string, string>): void {
    const list = this.contentEl.createEl("ul");
    for (const item of Object.values(items)) list.createEl("li", { text: item });
  }

  private renderSection(section: NoticeSection): void {
    this.contentEl.createEl("h5", { text: section.heading });
    this.renderItems(section.items);
    if (section.note) this.contentEl.createEl("p", { cls: "setting-item-description", text: section.note });
  }
}
