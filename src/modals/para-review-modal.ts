// P.A.R.A 이동 검토 모달 — 분류 결과 중 사용자가 고른 노트만 옮긴다.
//
// 이동은 AI 변경 기록에 남긴다. "마지막 AI 변경 되돌리기" 명령으로 되돌릴 수 있다.

import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import { applyParaMoves, type ParaProposal } from "../para-organizer";
import { ApprovalListModal, type ApprovalLabels } from "./approval-list-modal";
import type { ParaI18n } from "./para-modal";

export class ParaReviewModal extends ApprovalListModal<ParaProposal> {
  constructor(
    app: App,
    private readonly owner: GeminiAssistantPlugin,
    proposals: ParaProposal[],
    private text: ParaI18n
  ) {
    super(app, owner, proposals);
  }

  protected containerClass(): string {
    return "ba-para-review-modal";
  }

  protected labels(): ApprovalLabels {
    const t = this.text;
    return {
      title: t.paraReviewTitle,
      intro: t.paraReviewIntro,
      // 제안이 최대 200개라 하나씩 체크하게 두면 쓸 수 없다. 기본 선택은 여전히 비어 있다.
      selectAll: t.paraReviewSelectAll,
      apply: t.paraReviewApply,
      cancel: t.paraModalCancel,
      applying: t.paraReviewApplying,
      failed: t.paraReviewFailed,
    };
  }

  protected renderItems(list: HTMLElement): void {
    this.items.forEach((item, index) => {
      const row = list.createEl("label", { cls: "ba-para-proposal" });
      this.createCheckbox(row, index);
      row.createSpan({ text: `${item.from} → ${item.to}` });
    });
  }

  protected async applyApproved(approved: ParaProposal[]): Promise<string> {
    const result = await this.owner.aiChangeLedger.run(
      "para-organize",
      approved.flatMap((proposal) => [proposal.from, proposal.to]),
      () => applyParaMoves(this.app, approved),
      (r) => r.moved.length === 0
    );
    return this.text.paraReviewApplied(result.moved.length, result.skipped.length);
  }
}
