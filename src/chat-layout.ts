// 채팅 뷰의 틀 — 헤더와 입력 영역을 만들고, 버튼·입력창 이벤트를 넘겨받은 핸들러에 잇는다
//
// 상태는 갖지 않는다. 무엇을 할지는 채팅 뷰가 핸들러로 정한다. 이벤트는 넘겨받은 컴포넌트에
// 등록하므로 뷰를 다시 그릴 때 함께 풀린다.

import { Platform, setIcon } from "obsidian";
import type { Component } from "obsidian";
import type { ViewLang } from "./chat-view-i18n";
import { BRANDING } from "./branding";
import { WEB_SEARCH_ICON_ID } from "./web-search-icon";
import { createContextRing, type ContextRing } from "./context-ring";

/** 입력창 자동 확장 상한(px). 이보다 길어지면 내부 스크롤로 넘긴다. */
const INPUT_MAX_HEIGHT_PX = 200;

/** IME 조합 중임을 뜻하는 legacy keyCode. */
const IME_COMPOSING_KEY_CODE = 229;

/** 이벤트 핸들러. 돌려주는 값(Promise 포함)은 쓰지 않는다. */
type Handler = () => unknown;

export interface ChatHeaderHandlers {
  onIndexVault: Handler;
  onNewChat: Handler;
  onExportChat: Handler;
  onShowHistory: Handler;
}

export interface InputAreaHandlers {
  onGenerateTags: Handler;
  onWebClip: Handler;
  onAttachNote: Handler;
  onSearchFile: Handler;
  onAttachFile: Handler;
  onToggleWebSearch: Handler;
  onSend: Handler;
  onStop: Handler;
  /** 입력 내용이 바뀌어 입력창 높이를 맞춘 뒤 부른다. */
  onInput: Handler;
}

/** 채팅 뷰가 나중에 다시 쓰는 입력 영역 요소 */
export interface InputAreaElements {
  inputContainer: HTMLElement;
  inputWrapper: HTMLElement;
  contextRow: HTMLElement;
  fileChipContainer: HTMLElement;
  inputEl: HTMLTextAreaElement;
  webSearchBtn: HTMLElement;
  contextRing: ContextRing;
  sendBtn: HTMLElement;
  stopBtn: HTMLElement;
}

export function createChatHeader(
  container: HTMLElement,
  t: ViewLang,
  events: Component,
  handlers: ChatHeaderHandlers,
): void {
  const header = container.createDiv({ cls: "ba-header" });

  // 타이틀
  const titleSlot = header.createDiv({ cls: "ba-title-slot" });
  const titleIcon = titleSlot.createDiv({ cls: "ba-title-icon" });
  setIcon(titleIcon, BRANDING.icon.id);
  titleSlot.createEl("h4", { text: BRANDING.displayName, cls: "ba-title-text" });

  // 액션 버튼들
  const actions = header.createDiv({ cls: "ba-header-actions" });

  // 인덱싱 버튼
  const indexBtn = actions.createDiv({ cls: "ba-header-btn", attr: { "aria-label": t.indexVault } });
  setIcon(indexBtn, "file-search");
  events.registerDomEvent(indexBtn, "click", () => handlers.onIndexVault());

  // 새 대화 버튼
  const newBtn = actions.createDiv({ cls: "ba-header-btn", attr: { "aria-label": t.newChat } });
  setIcon(newBtn, "square-pen");
  events.registerDomEvent(newBtn, "click", () => handlers.onNewChat());

  // 대화 내보내기 버튼
  const exportBtn = actions.createDiv({ cls: "ba-header-btn", attr: { "aria-label": t.exportChat } });
  setIcon(exportBtn, "download");
  events.registerDomEvent(exportBtn, "click", () => handlers.onExportChat());

  // 지난 대화 버튼
  const historyBtn = actions.createDiv({ cls: "ba-header-btn", attr: { "aria-label": t.chatHistory } });
  setIcon(historyBtn, "history");
  events.registerDomEvent(historyBtn, "click", () => handlers.onShowHistory());
}

/**
 * 입력 영역(액션 툴바·첨부 칩 줄·입력창·툴바)을 만든다.
 * 하단 바(모델 선택·MCP 상태)는 열린 노트를 첨부한 뒤 채팅 뷰가 붙인다.
 */
export function createInputArea(
  container: HTMLElement,
  t: ViewLang,
  events: Component,
  handlers: InputAreaHandlers,
): InputAreaElements {
  const inputContainer = container.createDiv({ cls: "ba-input-container" });

  // 액션 툴바 (입력창 바로 위)
  const actionToolbar = inputContainer.createDiv({ cls: "ba-action-toolbar" });

  // 태그 생성 버튼
  const tagBtn = actionToolbar.createDiv({ cls: "ba-action-btn", attr: { "aria-label": t.generateTags } });
  setIcon(tagBtn, "tag");
  events.registerDomEvent(tagBtn, "click", () => handlers.onGenerateTags());

  // 웹 페이지 요약 버튼
  const webClipBtn = actionToolbar.createDiv({ cls: "ba-action-btn", attr: { "aria-label": t.webClip } });
  setIcon(webClipBtn, "app-window");
  events.registerDomEvent(webClipBtn, "click", () => handlers.onWebClip());

  const inputWrapper = inputContainer.createDiv({ cls: "ba-input-wrapper" });

  // 컨텍스트 행 (첨부된 파일 칩 표시)
  const contextRow = inputWrapper.createDiv({ cls: "ba-context-row" });
  const fileChipContainer = contextRow.createDiv({ cls: "ba-file-chips" });

  // 텍스트 입력
  const inputEl = inputWrapper.createEl("textarea", {
    cls: "ba-input",
    attr: { placeholder: t.placeholder, rows: "1" },
  });

  // 툴바
  const toolbar = inputWrapper.createDiv({ cls: "ba-input-toolbar" });
  const toolbarLeft = toolbar.createDiv({ cls: "ba-toolbar-left" });

  // 현재 노트 첨부 버튼
  const attachBtn = toolbarLeft.createDiv({ cls: "ba-toolbar-btn", attr: { "aria-label": t.attachNote } });
  setIcon(attachBtn, "file-plus");
  events.registerDomEvent(attachBtn, "click", () => handlers.onAttachNote());

  // 파일 검색 첨부 버튼
  const searchBtn = toolbarLeft.createDiv({ cls: "ba-toolbar-btn", attr: { "aria-label": t.searchFile } });
  setIcon(searchBtn, "search");
  events.registerDomEvent(searchBtn, "click", () => handlers.onSearchFile());

  // 파일 첨부 버튼 (md·txt 같은 텍스트, 이미지, PDF, XLSX 등)
  const clipBtn = toolbarLeft.createDiv({ cls: "ba-toolbar-btn", attr: { "aria-label": t.attachFile } });
  setIcon(clipBtn, "paperclip");
  events.registerDomEvent(clipBtn, "click", () => handlers.onAttachFile());

  // 웹 서치 토글 버튼
  const webSearchBtn = toolbarLeft.createDiv({ cls: "ba-toolbar-btn ba-web-search-btn", attr: { "aria-label": t.webSearch } });
  setIcon(webSearchBtn, WEB_SEARCH_ICON_ID);
  events.registerDomEvent(webSearchBtn, "click", () => handlers.onToggleWebSearch());

  // 툴바 오른쪽 (링 + 전송/중지)
  const toolbarRight = toolbar.createDiv({ cls: "ba-toolbar-right" });

  // 컨텍스트 사용량 링
  const contextRing = createContextRing(toolbarRight, t.contextUsage);

  // 전송/중지 버튼
  const sendBtn = toolbarRight.createEl("button", { cls: "ba-send-btn" });
  setIcon(sendBtn, "arrow-up");

  const stopBtn = toolbarRight.createEl("button", { cls: "ba-stop-btn" });
  setIcon(stopBtn, "square");

  // 이벤트
  events.registerDomEvent(sendBtn, "click", () => handlers.onSend());
  events.registerDomEvent(stopBtn, "click", () => handlers.onStop());

  events.registerDomEvent(inputEl, "keydown", (e: KeyboardEvent) => {
    // 한글 등 IME 조합 중에는 Enter 무시.
    // keyCode 는 폐기된 속성이지만 조합 중 isComposing 을 올리지 않는 IME 가 있어
    // 229(조합 중)를 함께 본다. 빼면 한글 입력이 조합 도중 전송된다.
    const legacyKeyCode = (e as unknown as { readonly keyCode?: number }).keyCode;
    if (e.isComposing || legacyKeyCode === IME_COMPOSING_KEY_CODE) return;
    // 모바일 Enter는 줄바꿈이며, 전송 버튼 또는 Ctrl/Cmd+Enter로 보낸다.
    if (e.key === "Enter" && !e.shiftKey && (!Platform.isMobileApp || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      void handlers.onSend();
    }
  });

  // 자동 높이 조절 — 내용 높이를 재려면 먼저 인라인 height를 지워 스타일시트의 auto로 되돌린다.
  events.registerDomEvent(inputEl, "input", () => {
    inputEl.setCssStyles({ height: "" });
    const height = Math.min(inputEl.scrollHeight, INPUT_MAX_HEIGHT_PX);
    inputEl.setCssStyles({ height: `${height}px` });
    handlers.onInput();
  });

  return {
    inputContainer,
    inputWrapper,
    contextRow,
    fileChipContainer,
    inputEl,
    webSearchBtn,
    contextRing,
    sendBtn,
    stopBtn,
  };
}
