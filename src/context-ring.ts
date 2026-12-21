// 컨텍스트 사용량 링 — 입력창 옆 SVG 링으로 대화가 컨텍스트 윈도우를 얼마나 쓰는지 보인다
//
// 토큰 수는 글자 수로 어림한다(estimateTextTokens). 넘치기 전에 알리려는 표시라 정확하지 않아도 된다.

import type { ChatMessage } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { attachmentTokenEstimate, estimateTextTokens } from "./token-trimmer";
import { attachmentShownLengths, type ReadLimits } from "./note-reader";
import { messageTextForModel } from "./chat-memory";

export interface ContextRing {
  /** 사용량만큼 채우는 프로그레스 원 */
  progressEl: SVGCircleElement;
  /** 링 옆의 사용량 라벨 */
  labelEl: HTMLElement;
}

/** 토큰을 어림할 대상. 채팅 뷰의 지금 상태를 그대로 넘긴다. */
export interface ContextUsage {
  messages: readonly ChatMessage[];
  attachedFiles: ReadonlyMap<string, string>;
  attachedBinaryFiles: ReadonlyMap<string, ArrayBuffer>;
  /** 텍스트 첨부를 보낼 때 자르는 한도. 보내는 만큼만 센다 */
  limits: ReadLimits;
  /** 입력창에 쓰고 있는 글 */
  input: string;
  systemPrompt: string;
  /** 도구·첨부 기록을 펼칠 때 쓰는 레이블 */
  t: ViewLang;
}

/** 빈 링을 만든다. */
export function createContextRing(parent: HTMLElement, ariaLabel: string): ContextRing {
  const ringContainer = parent.createDiv({ cls: "ba-context-ring-container", attr: { "aria-label": ariaLabel } });
  const ringSize = 22;
  const strokeWidth = 2.5;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = ringContainer.doc.createElementNS(svgNS, "svg");
  svg.setAttribute("width", String(ringSize));
  svg.setAttribute("height", String(ringSize));
  svg.setAttribute("viewBox", `0 0 ${ringSize} ${ringSize}`);
  svg.classList.add("ba-context-ring-svg");

  // 배경 원
  const bgCircle = ringContainer.doc.createElementNS(svgNS, "circle");
  bgCircle.setAttribute("cx", String(ringSize / 2));
  bgCircle.setAttribute("cy", String(ringSize / 2));
  bgCircle.setAttribute("r", String(radius));
  bgCircle.setAttribute("fill", "none");
  bgCircle.setAttribute("stroke", "var(--background-modifier-border)");
  bgCircle.setAttribute("stroke-width", String(strokeWidth));
  svg.appendChild(bgCircle);

  // 프로그레스 원
  const progressCircle = ringContainer.doc.createElementNS(svgNS, "circle");
  progressCircle.setAttribute("cx", String(ringSize / 2));
  progressCircle.setAttribute("cy", String(ringSize / 2));
  progressCircle.setAttribute("r", String(radius));
  progressCircle.setAttribute("fill", "none");
  progressCircle.setAttribute("stroke", "var(--ba-brand)");
  progressCircle.setAttribute("stroke-width", String(strokeWidth));
  progressCircle.setAttribute("stroke-dasharray", String(circumference));
  progressCircle.setAttribute("stroke-dashoffset", String(circumference));
  progressCircle.setAttribute("stroke-linecap", "round");
  progressCircle.classList.add("ba-context-ring-progress");
  svg.appendChild(progressCircle);

  ringContainer.appendChild(svg);
  const labelEl = ringContainer.createSpan({ cls: "ba-context-ring-label", text: "0%" });
  return { progressEl: progressCircle, labelEl };
}

/** 대화·첨부·입력·시스템 프롬프트를 합친 토큰 수를 어림한다. */
export function estimateContextTokens(usage: ContextUsage): number {
  // 텍스트 첨부는 보내는 앞부분만 센다
  const shown = attachmentShownLengths(usage.attachedFiles, usage.limits);
  const texts = [
    // 대화 히스토리 — 도구·첨부 기록까지 모델에 보내는 글 그대로 센다
    ...usage.messages.map((msg) => messageTextForModel(msg, usage.t)),
    ...[...usage.attachedFiles].map(([path, text]) => text.slice(0, shown.get(path) ?? text.length)),
    usage.input,
    usage.systemPrompt,
  ];

  // 바이너리 첨부는 보낼 때 대화를 자르는 잣대와 같게 센다(token-trimmer.ts). 다르면 고리만 가득 차 보인다.
  let binaryTokens = 0;
  for (const [path, data] of usage.attachedBinaryFiles) {
    const ext = path.split(".").pop()?.toLowerCase() || "";
    const imageExts = ["png", "jpg", "jpeg", "gif", "webp"];
    binaryTokens += attachmentTokenEstimate(imageExts.includes(ext) ? "image" : "document", data.byteLength);
  }

  // 글은 estimateTokens 와 같은 잣대(한글은 글자마다 한 토큰)로 한 번에 잰다
  return Math.ceil(estimateTextTokens(texts.join("")) + binaryTokens);
}

/** 어림한 토큰 수를 링과 라벨에 그린다. 70%·90%를 넘으면 색을 바꾼다. */
export function renderContextRing(
  ringEl: SVGCircleElement,
  labelEl: HTMLElement,
  estimatedTokens: number,
  contextWindow: number,
  t: ViewLang,
): void {
  const ratio = Math.min(estimatedTokens / contextWindow, 1);

  // SVG 링 업데이트 (선형 비율 사용 — 라벨 수치와 일치)
  const ringSize = 22;
  const strokeWidth = 2.5;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);
  ringEl.setAttribute("stroke-dashoffset", String(offset));

  // 색상 변경 (실제 비율 기준)
  if (ratio > 0.9) {
    ringEl.setAttribute("stroke", "var(--text-error)");
  } else if (ratio > 0.7) {
    ringEl.setAttribute("stroke", "var(--color-yellow)");
  } else {
    ringEl.setAttribute("stroke", "var(--ba-brand)");
  }

  // 라벨: 실제 토큰 수 (K 단위)
  const usedK = (estimatedTokens / 1000).toFixed(1);
  const totalK = (contextWindow / 1000).toFixed(0);
  labelEl.setText(`${usedK}K`);
  labelEl.parentElement?.setAttribute(
    "aria-label",
    t.contextLabel(usedK, totalK)
  );
}
