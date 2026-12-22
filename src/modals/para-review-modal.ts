// P.A.R.A 이동 승인 화면 — 사용자가 체크한 이동만 적용한다.
//
// 이동은 AI 변경 기록에 남긴다. "마지막 AI 변경 되돌리기" 명령으로 되돌릴 수 있다.

import type { App } from "obsidian";
import type { AiChangeLedger } from "../ai-change-ledger";
import { applyParaMoves, type ParaMoveProposal } from "../para/apply";
import { paraText, type ParaText } from "../para/i18n";
import type { ParaRunPlan } from "../para/planner";
import { ApprovalListModal, type ApprovalHost, type ApprovalLabels } from "./approval-list-modal";
import { renderParaSummary } from "./para-summary";

export type ParaReviewHost = ApprovalHost & { aiChangeLedger: Pick<AiChangeLedger, "runMoves"> };

export class ParaReviewModal extends ApprovalListModal<ParaMoveProposal> {
  constructor(
    app: App,
    private readonly owner: ParaReviewHost,
    private readonly plan: ParaRunPlan
  ) {
    super(app, owner, plan.proposals);
  }

  // 기반 클래스의 getter `t` 와 겹치지 않게 다른 이름을 쓴다
  private get para(): ParaText {
    return paraText(this.owner.settings.language);
  }

  protected containerClass(): string {
    return "ba-para-review-modal";
  }

  protected labels(): ApprovalLabels {
    const t = this.para;
    return {
      title: t.reviewTitle,
      intro: t.reviewIntro,
      selectAll: t.selectAll,
      apply: t.apply,
      cancel: t.cancel,
      applying: t.applying,
      failed: t.applyFailed,
    };
  }

  protected renderHeader(parent: HTMLElement): void {
    const t = this.para;
    if (this.items.some((item) => item.kind === "folder")) {
      parent.createEl("p", { text: t.folderWarning, cls: "ba-para-warning" });
    }
    if (this.plan.missingRoots.length > 0) {
      parent.createEl("p", { text: t.rootsToCreate(this.plan.missingRoots.join(", ")) });
    }
    renderParaSummary(parent, this.plan, t);
  }

  protected renderItems(list: HTMLElement): void {
    const t = this.para;
    const sections: [ParaMoveProposal["kind"], (n: number) => string][] = [
      ["folder", t.sectionFolders],
      ["note", t.sectionNotes],
    ];
    for (const [kind, heading] of sections) {
      const indexes = this.items.flatMap((item, index) => (item.kind === kind ? [index] : []));
      if (indexes.length === 0) continue;
      list.createDiv({ text: heading(indexes.length), cls: "ba-para-section" });
      for (const index of indexes) this.renderProposal(list, this.items[index], index);
    }
  }

  private renderProposal(list: HTMLElement, item: ParaMoveProposal, index: number): void {
    const row = list.createEl("label", { cls: "ba-para-proposal" });
    this.createCheckbox(row, index);
    const body = row.createDiv();
    body.createDiv({ text: `${item.from} → ${item.to}` });
    // 이유가 비면 빈 줄을 남기지 않는다
    if (item.reason) body.createDiv({ text: item.reason, cls: "ba-para-reason" });
  }

  protected async applyApproved(approved: ParaMoveProposal[]): Promise<string> {
    const result = await this.owner.aiChangeLedger.runMoves(
      "para-organize",
      approved.flatMap((proposal) => [proposal.from, proposal.to]),
      () => applyParaMoves(this.app, approved)
    );
    return this.para.applied(result.moved.length, result.skipped.length, result.failed.length);
  }
}
