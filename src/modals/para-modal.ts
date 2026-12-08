// P.A.R.A 환경 설정 모달 — 시작 전 안내, 분류 진행, 결과 요약
//
// 분류 단계는 노트를 옮기지 않는다. 무엇을 옮길지는 검토 모달(ParaReviewModal)에서
// 노트마다 고른다. 예전에는 모달이 열리자마자 확인 없이 노트를 옮겼다.

import { Modal } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import { ensureParaFolders, listRootNotes, planParaMoves, type ParaPlan, type ParaPlanText } from "../para-organizer";
import { getErrorMessage } from "../error-utils";
import { ParaReviewModal } from "./para-review-modal";

/** 설정 탭 i18n에서 전달받는 P.A.R.A 관련 텍스트 */
export interface ParaI18n extends ParaPlanText {
  paraModalTitle: string;
  paraModalIntro: string;
  paraModalRootCount: (count: number) => string;
  paraModalStart: string;
  paraModalCancel: string;
  paraModalRunning: string;
  paraModalCreated: string;
  paraModalProposed: (count: number) => string;
  paraModalSkipped: string;
  paraModalErrors: string;
  paraModalNoFiles: string;
  paraModalReview: string;
  paraModalClose: string;
  paraReviewTitle: string;
  paraReviewIntro: string;
  paraReviewSelectAll: string;
  paraReviewApply: (count: number) => string;
  paraReviewApplying: string;
  paraReviewApplied: (moved: number, skipped: number) => string;
  paraReviewFailed: (message: string) => string;
}

/**
 * P.A.R.A 환경 설정 모달.
 * 안내와 루트 노트 수를 먼저 보여 주고, 사용자가 시작을 눌러야 폴더를 만들고 분류한다.
 */
export class ParaModal extends Modal {
  private plugin: GeminiAssistantPlugin;
  private t: ParaI18n;
  /** 모달을 닫으면 남은 분류를 멈춘다. 아무도 보지 않을 결과에 호출 비용을 쓰지 않는다. */
  private controller = new AbortController();

  constructor(app: App, plugin: GeminiAssistantPlugin, t: ParaI18n) {
    super(app);
    this.plugin = plugin;
    this.t = t;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("ba-para-modal");
    this.setTitle(this.t.paraModalTitle);

    contentEl.createEl("p", { text: this.t.paraModalIntro, cls: "setting-item-description" });
    contentEl.createEl("p", { text: this.t.paraModalRootCount(listRootNotes(this.app).length) });

    const row = contentEl.createDiv({ cls: "ba-approval-btn-row" });
    row.createEl("button", { text: this.t.paraModalCancel }).addEventListener("click", () => this.close());
    row
      .createEl("button", { text: this.t.paraModalStart, cls: "mod-cta" })
      .addEventListener("click", () => void this.run());
  }

  /** 폴더를 만들고 루트 노트를 분류한다. 노트는 옮기지 않는다. */
  private async run(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", { text: this.t.paraModalRunning });
    const progressEl = contentEl.createEl("p", { cls: "setting-item-description" });

    let created: string[];
    let plan: ParaPlan;
    try {
      created = await ensureParaFolders(this.app);
      plan = await planParaMoves(
        this.app,
        this.plugin,
        this.t,
        (current, total, fileName) => progressEl.setText(`${current} / ${total} — ${fileName}`),
        this.controller.signal
      );
    } catch (e: unknown) {
      // 폴더를 만들지 못하면(같은 이름의 파일 등) 분류도 의미가 없다.
      created = [];
      plan = { proposals: [], skipped: [], errors: [getErrorMessage(e)] };
    }

    // 분류 중에 모달을 닫았으면 그리지 않는다.
    if (this.controller.signal.aborted) return;
    contentEl.empty();
    this.renderSummary(created, plan);
  }

  private renderSummary(created: string[], plan: ParaPlan): void {
    const { contentEl } = this;

    if (created.length > 0) {
      contentEl.createEl("p", { text: `${this.t.paraModalCreated}: ${created.join(", ")}` });
    }
    if (plan.proposals.length > 0) {
      contentEl.createEl("p", { text: this.t.paraModalProposed(plan.proposals.length) });
    } else if (plan.errors.length === 0) {
      contentEl.createEl("p", { text: this.t.paraModalNoFiles });
    }
    if (plan.skipped.length > 0) {
      contentEl.createEl("p", { text: `${this.t.paraModalSkipped}: ${plan.skipped.length}` });
    }
    if (plan.errors.length > 0) {
      contentEl.createEl("p", { text: `${this.t.paraModalErrors}: ${plan.errors.length}` });
      const ul = contentEl.createEl("ul");
      for (const error of plan.errors) ul.createEl("li", { text: error });
    }

    const row = contentEl.createDiv({ cls: "ba-approval-btn-row" });
    row.createEl("button", { text: this.t.paraModalClose }).addEventListener("click", () => this.close());
    if (plan.proposals.length === 0) return;
    row
      .createEl("button", { text: this.t.paraModalReview, cls: "mod-cta" })
      .addEventListener("click", () => {
        this.close();
        new ParaReviewModal(this.app, this.plugin, plan.proposals, this.t).open();
      });
  }

  onClose(): void {
    this.controller.abort();
    this.contentEl.empty();
  }
}
