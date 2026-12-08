import { describe, it, expect, vi, beforeEach } from "vitest";

const { notices, FakeNotice } = vi.hoisted(() => {
  const notices: Array<InstanceType<typeof FakeNotice>> = [];
  class FakeNotice {
    containerEl = new EventTarget();
    isHidden = false;
    constructor(
      public message: string,
      public duration?: number
    ) {
      notices.push(this);
    }
    setMessage(message: string): this {
      this.message = message;
      return this;
    }
    hide(): void {
      this.isHidden = true;
    }
  }
  return { notices, FakeNotice };
});

vi.mock("obsidian", () => ({ Notice: FakeNotice }));

import { ProgressNotice } from "./progress-notice";

describe("ProgressNotice", () => {
  beforeEach(() => {
    notices.length = 0;
  });

  it("처음 알릴 때 닫히지 않는 알림을 띄우고, 다음부터는 글만 바꾼다", () => {
    const progress = new ProgressNotice(new AbortController());

    progress.update("10%");
    progress.update("50%");

    expect(notices).toHaveLength(1);
    expect(notices[0].duration).toBe(0);
    expect(notices[0].message).toBe("50%");
  });

  it("알림을 누르면 작업을 취소한다", () => {
    // 옵시디언은 알림을 누르면 닫는다. 닫힌 뒤에도 작업이 돌면 멈출 방법이 없다.
    const controller = new AbortController();
    const progress = new ProgressNotice(controller);

    progress.update("10%");
    notices[0].containerEl.dispatchEvent(new Event("click"));

    expect(controller.signal.aborted).toBe(true);
  });

  it("알린 적이 없으면 아무것도 띄우지 않고, 띄운 알림은 닫는다", () => {
    const quiet = new ProgressNotice(new AbortController());
    quiet.hide();
    expect(notices).toHaveLength(0);

    const shown = new ProgressNotice(new AbortController());
    shown.update("10%");
    shown.hide();
    expect(notices[0].isHidden).toBe(true);
  });
});
