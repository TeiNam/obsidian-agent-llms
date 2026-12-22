// P.A.R.A 정리 진행 모달 — 안내, 진행·중지, 결과. 노트는 옮기지 않는다.
//
// 무엇을 옮길지는 승인 화면(ParaReviewModal)에서 고른다.

import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { isAbortError } from "../abort-utils";
import { getErrorMessage } from "../error-utils";
import { ensureMissingRoots } from "../para/apply";
import { paraText, type ParaText } from "../para/i18n";
import { MAX_CONSECUTIVE_ERRORS, planParaReorganize, type ParaHost, type ParaProgress, type ParaRunPlan, type ParaRunResult } from "../para/planner";
import { ParaReviewModal, type ParaReviewHost } from "./para-review-modal";
import { renderParaSummary } from "./para-summary";

export class ParaModal extends Modal {
  private readonly plugin: ParaHost & ParaReviewHost;
  /** 모달을 닫거나 중지를 누르면 실행을 멈춘다. 아무도 보지 않을 결과에 호출 비용을 쓰지 않는다. */
  private readonly controller = new AbortController();
  private isClosed = false;

  constructor(app: App, plugin: ParaHost & ParaReviewHost) {
    super(app);
    this.plugin = plugin;
  }

  // 기반 클래스들과 겹치지 않게 `t` 필드는 두지 않는다
  private get para(): ParaText {
    return paraText(this.plugin.settings.language);
  }

  onOpen(): void {
    const t = this.para;
    const { contentEl } = this;
    contentEl.addClass("ba-para-modal");
    this.setTitle(t.title);
    contentEl.createEl("p", { text: t.intro, cls: "setting-item-description" });
    const row = contentEl.createDiv({ cls: "ba-approval-btn-row" });
    this.addButton(row, t.close, () => this.close());
    this.addButton(row, t.start, () => void this.run(), "mod-cta");
  }

  private addButton(row: HTMLElement, text: string, onClick: () => void, cls?: string): HTMLButtonElement {
    const button = row.createEl("button", { text, cls });
    button.addEventListener("click", onClick);
    return button;
  }

  private progressText(progress: ParaProgress): string {
    const t = this.para;
    const phases = { neighbors: t.phaseNeighbors, folders: t.phaseFolders, notes: t.phaseNotes };
    return phases[progress.phase](progress.done, progress.total);
  }

  private async run(): Promise<void> {
    const t = this.para;
    const { contentEl } = this;
    // await 전에 진행 줄과 중지 버튼부터 그린다
    contentEl.empty();
    const progressEl = contentEl.createEl("p", { text: t.phaseNeighbors(0, 0) });
    const row = contentEl.createDiv({ cls: "ba-approval-btn-row" });
    const stopButton = this.addButton(row, t.stop, () => {
      this.controller.abort();
      // 진행 중인 AI 호출은 끊지 못해 끝나야 멈춘다. 그동안 누른 것이 먹혔음을 보인다.
      stopButton.disabled = true;
      progressEl.setText(t.stopping);
    });

    let result: ParaRunResult;
    try {
      result = await planParaReorganize(this.plugin, {
        signal: this.controller.signal,
        onProgress: (progress) => progressEl.setText(this.progressText(progress)),
      });
    } catch (error: unknown) {
      if (this.isClosed) return;
      if (isAbortError(error, this.controller.signal)) {
        this.showMessage(t.stopped);
        return;
      }
      console.error("P.A.R.A 정리 실패:", error);
      this.showMessage(t.failed(getErrorMessage(error)));
      return;
    }
    // 닫은 뒤에 끝난 실행은 그리지 않는다
    if (this.isClosed) return;
    try {
      this.showResult(result);
    } catch (error: unknown) {
      // 그리기 버그는 정리 실패가 아니다. 모달이 닫혔어도 조용히 삼키지 않는다.
      console.error("P.A.R.A 결과 표시 실패:", error);
    }
  }

  private showResult(result: ParaRunResult): void {
    if (result.kind === "duplicate-roots") {
      const t = this.para;
      this.showMessage(t.duplicateRoots, (parent) => {
        for (const { category, folders } of result.duplicates) {
          parent.createDiv({ text: t.duplicateRootLine(t.categoryNames[category], folders.join(", ")) });
        }
      });
      return;
    }
    if (result.plan.proposals.length > 0) {
      this.close();
      new ParaReviewModal(this.app, this.plugin, result.plan).open();
      return;
    }
    this.showNothingToMove(result.plan);
  }

  private showNothingToMove(plan: ParaRunPlan): void {
    const t = this.para;
    // 백엔드가 멈췄으면 그 사실이 머리말이다. 같은 문장을 요약에서 되풀이하지 않는다.
    const headline = plan.backendStop ? t.backendStopped(MAX_CONSECUTIVE_ERRORS, plan.backendStop.unchecked) : t.nothingToMove;
    this.showMessage(headline, (parent) => renderParaSummary(parent, { ...plan, backendStop: null }, t), plan.missingRoots.length > 0);
  }

  /** 메시지, 덧붙일 내용, [닫기] 를 보인다. 루트를 만들 수 있으면 [폴더 만들기] 도 둔다. */
  private showMessage(message: string, extra?: (parent: HTMLElement) => void, canCreateRoots = false): void {
    const t = this.para;
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", { text: message });
    extra?.(contentEl);
    const row = contentEl.createDiv({ cls: "ba-approval-btn-row" });
    this.addButton(row, t.close, () => this.close());
    if (canCreateRoots) {
      const createButton = this.addButton(row, t.createRoots, () => void this.createRoots(createButton), "mod-cta");
    }
  }

  /** 끝날 때까지 버튼을 꺼 두 번 눌러도 한 번만 만든다. 실패하면 다시 누를 수 있다. */
  private async createRoots(button: HTMLButtonElement): Promise<void> {
    const t = this.para;
    button.disabled = true;
    try {
      const created = await ensureMissingRoots(this.app);
      new Notice(t.rootsCreated(created.join(", ")));
      this.close();
    } catch (error: unknown) {
      console.error("P.A.R.A 정리 실패:", error);
      new Notice(t.failed(getErrorMessage(error)));
      button.disabled = false;
    }
  }

  onClose(): void {
    this.isClosed = true;
    this.controller.abort();
    this.contentEl.empty();
  }
}
