// 스트리밍 응답 표시 — 라운드마다 <pre> 로 빠르게 보이고, 라운드가 끝나면 마크다운으로 바꾼다
//
// Dataview 등 다른 플러그인 간섭을 막으려고 MarkdownRenderer 는 라운드가 끝난 뒤에만 부른다.

import type { App, Component } from "obsidian";
import { renderUntrustedMarkdown } from "./untrusted-markdown";

export interface StreamRenderer {
  /** 텍스트 조각을 더한다. 화면은 다음 프레임에 한 번만 갱신한다. */
  append(delta: string): void;
  /** 라운드를 마친다. 받은 텍스트를 마크다운으로 다시 그리고 다음 라운드를 준비한다. */
  finish(roundText: string): Promise<void>;
}

/**
 * @param component 마크다운 렌더링의 수명을 묶을 뷰
 * @param onPaint 화면을 갱신한 뒤 부른다(스크롤 등)
 */
export function createStreamRenderer(
  app: App,
  component: Component,
  contentEl: HTMLElement,
  onPaint: () => void,
): StreamRenderer {
  let roundText = "";
  let wrapper: HTMLElement | null = null;
  let pre: HTMLPreElement | null = null;
  let frame: number | null = null;

  const paint = (): void => {
    frame = null;
    if (!wrapper || !pre) {
      wrapper = contentEl.createDiv({ cls: "ba-streaming-wrapper" });
      pre = wrapper.createEl("pre", { cls: "ba-streaming-text" });
    }
    pre.textContent = roundText;
    onPaint();
  };

  return {
    append(delta: string): void {
      // 첫 텍스트가 오면 "생각 중..." 표시를 지운다(다음 라운드를 기다리던 표시 포함).
      contentEl.querySelectorAll(".ba-thinking").forEach((el) => el.remove());
      roundText += delta;
      if (frame === null) frame = window.requestAnimationFrame(paint);
    },

    async finish(text: string): Promise<void> {
      // 아직 그리지 않은 프레임을 취소한다. 남겨 두면 마크다운 아래에 같은 텍스트가 한 번 더 그려진다.
      if (frame !== null) window.cancelAnimationFrame(frame);
      const target = wrapper;
      frame = null;
      wrapper = null;
      pre = null;
      roundText = "";
      if (!text) return;

      const el = target ?? contentEl.createDiv({ cls: "ba-streaming-wrapper" });
      el.empty();
      await renderUntrustedMarkdown(app, text, el, component);
      onPaint();
    },
  };
}
