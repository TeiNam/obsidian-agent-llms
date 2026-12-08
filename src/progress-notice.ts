import { Notice } from "obsidian";

/**
 * 오래 걸리는 작업의 진행 알림.
 *
 * 처음 update 할 때 띄운다. 금방 끝나는 작업에는 알림이 깜빡이지 않는다. 옵시디언은 알림을 누르면
 * 닫으므로, 누르면 작업도 취소한다 — 닫힌 뒤에도 작업이 돌면 멈출 방법이 없다.
 */
export class ProgressNotice {
  private notice: Notice | null = null;

  constructor(private readonly controller: AbortController) {}

  update(message: string): void {
    if (this.notice) {
      this.notice.setMessage(message);
      return;
    }
    this.notice = new Notice(message, 0);
    this.notice.containerEl.addEventListener("click", () => this.controller.abort());
  }

  hide(): void {
    this.notice?.hide();
    this.notice = null;
  }
}
