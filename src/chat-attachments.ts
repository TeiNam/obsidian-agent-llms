// 첨부 파일 — 입력창 위 파일 칩, 로컬 파일 고르기(선택창·끌어다 놓기·붙여넣기), 첨부 형식 검사
//
// 첨부 상태(경로 → 내용)는 채팅 뷰가 갖는다. 여기서는 그 상태를 그리고, 받은 파일을 읽어 돌려준다.

import { Notice, TFile, setIcon } from "obsidian";
import type { App, Component } from "obsidian";
import type { GeminiAssistantSettings } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { ALLOWED_TEXT_EXTENSIONS, isAllowedTextExtension } from "./file-extension-utils";
import { attachmentShownLengths, type ReadLimits } from "./note-reader";
import {
  supportsAttachmentFormat,
  attachmentKindOf,
  backendsSupportingFormat,
  BINARY_ATTACHMENT_EXTENSIONS,
} from "./provider-utils";
import { voidAsync } from "./async-utils";

/** 로컬 파일을 읽은 결과. 텍스트는 프롬프트에 넣고, 바이너리는 블록으로 보낸다. */
export type LocalAttachment =
  | { kind: "text"; text: string }
  | { kind: "binary"; data: ArrayBuffer };

export interface FileChipsInput {
  app: App;
  container: HTMLElement;
  contextRow: HTMLElement;
  attachedFiles: ReadonlyMap<string, string>;
  attachedBinaryFiles: ReadonlyMap<string, ArrayBuffer>;
  /** 텍스트 첨부를 보낼 때 자르는 한도. 잘리는 첨부의 칩에 표시를 단다 */
  limits: ReadLimits;
  t: ViewLang;
  onRemoveAll: () => void;
  onRemove: (path: string) => void;
}

/** 첨부마다 칩을 그린다. 칩을 누르면 그 파일을 연다. */
export function renderFileChips({
  app,
  container,
  contextRow,
  attachedFiles,
  attachedBinaryFiles,
  limits,
  t,
  onRemoveAll,
  onRemove,
}: FileChipsInput): void {
  container.empty();
  const shownLengths = attachmentShownLengths(attachedFiles, limits);

  const allPaths = new Set([
    ...attachedFiles.keys(),
    ...attachedBinaryFiles.keys(),
  ]);

  if (allPaths.size === 0) {
    contextRow.removeClass("has-content");
    return;
  }

  contextRow.addClass("has-content");

  // 전체 해제 버튼 (파일 칩 목록 앞에 아이콘만 표시)
  const removeAllBtn = container.createDiv({
    cls: "ba-file-chip ba-remove-all-chip",
    attr: { "aria-label": t.removeAllFiles },
  });
  const removeAllIcon = removeAllBtn.createDiv({ cls: "ba-file-chip-icon" });
  setIcon(removeAllIcon, "file-x");
  removeAllBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    onRemoveAll();
  });

  for (const path of allPaths) {
    const chip = container.createDiv({ cls: "ba-file-chip" });

    const iconEl = chip.createDiv({ cls: "ba-file-chip-icon" });
    const ext = path.split(".").pop()?.toLowerCase() || "";
    // 파일 타입별 아이콘
    const iconName = getFileIcon(ext);
    setIcon(iconEl, iconName);

    const basename = path.split("/").pop() || path;
    chip.createSpan({ cls: "ba-file-chip-name", text: basename });

    // 프롬프트에 앞부분만 들어가는 첨부는 칩에서도 알린다.
    const text = attachedFiles.get(path);
    const shown = shownLengths.get(path);
    if (text !== undefined && shown !== undefined && shown < text.length) {
      const truncatedEl = chip.createDiv({
        cls: "ba-file-chip-icon",
        attr: {
          "aria-label": t.attachmentTruncatedChip(shown, text.length),
        },
      });
      setIcon(truncatedEl, "scissors");
    }

    const removeBtn = chip.createDiv({ cls: "ba-file-chip-remove", text: "×" });
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onRemove(path);
    });

    chip.addEventListener("click", () => {
      const f = app.vault.getAbstractFileByPath(path);
      if (f instanceof TFile) void app.workspace.getLeaf(false).openFile(f);
    });
  }
}

// 파일 확장자에 따른 아이콘 반환
export function getFileIcon(ext: string): string {
  const imageExts = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"];
  if (imageExts.includes(ext)) return "image";
  if (ext === "pdf") return "file-text";
  if (["xls", "xlsx", "csv"].includes(ext)) return "table";
  if (["doc", "docx"].includes(ext)) return "file-text";
  if (ext === "md") return "file-text";
  return "file";
}

/**
 * 로컬 파일을 첨부할 수 있는지 보고 읽는다. 받을 수 없으면 이유를 알리고 null.
 *
 * @param backend 지금 쓰는 백엔드. 바이너리 형식은 백엔드마다 받는 것이 다르다.
 */
export async function readLocalAttachment(
  file: File,
  backend: GeminiAssistantSettings["aiBackend"],
  t: ViewLang,
): Promise<LocalAttachment | null> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  // 텍스트로 읽어 프롬프트에 인라인하는 형식 — 모든 백엔드에서 동작한다.
  // 볼트 노트 첨부(addFileContext)와 같은 목록을 쓴다.
  const isText = isAllowedTextExtension(ext);
  // 바이너리로 전달하는 형식 목록은 provider-utils가 단일 출처로 갖고 있다.
  const isBinary = attachmentKindOf(ext) !== null;

  if (!isText && !isBinary) {
    new Notice(t.unsupportedExt(ext));
    return null;
  }

  // 종류가 아니라 형식 단위로 판정한다 — Gemini는 PDF는 받지만 docx는 못 받는다.
  // 붙이게 놔두면 전송 시점에 조용히 버려지므로 여기서 거절해 이유를 알린다.
  if (isBinary && !supportsAttachmentFormat(backend, ext)) {
    new Notice(
      t.binaryUnsupported(ext, backend, backendsSupportingFormat(ext).join(", "))
    );
    return null;
  }

  if (isText) {
    const text = await file.text();
    return { kind: "text", text };
  }
  const buffer = await file.arrayBuffer();
  return { kind: "binary", data: buffer };
}

/**
 * 로컬 디바이스의 파일 선택창을 연다(네이티브 파일 선택).
 * 고른 파일을 하나씩 순서대로 넘긴다.
 */
export function openLocalFilePicker(addFile: (file: File) => Promise<void>): void {
  const input = createEl("input");
  input.type = "file";
  // addLocalFile이 받는 형식과 같은 목록이어야 선택창에서 파일이 보인다.
  input.accept = [...BINARY_ATTACHMENT_EXTENSIONS, ...ALLOWED_TEXT_EXTENSIONS]
    .map((ext) => `.${ext}`)
    .join(",");
  input.multiple = true;
  input.addEventListener("change", voidAsync(async () => {
    if (!input.files) return;
    for (const file of Array.from(input.files)) {
      await addFile(file);
    }
  }));
  input.click();
}

/** 입력 영역에 끌어다 놓거나 붙여넣은 파일을 하나씩 순서대로 넘긴다. */
export function registerFileDrop(
  events: Component,
  inputWrapper: HTMLElement,
  inputEl: HTMLTextAreaElement,
  addFile: (file: File) => Promise<void>,
): void {
  // 드래그 앤 드롭 파일 첨부
  events.registerDomEvent(inputWrapper, "dragover", (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    inputWrapper.addClass("ba-drag-over");
  });
  events.registerDomEvent(inputWrapper, "dragleave", (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    inputWrapper.removeClass("ba-drag-over");
  });
  events.registerDomEvent(inputWrapper, "drop", async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    inputWrapper.removeClass("ba-drag-over");
    if (e.dataTransfer?.files) {
      for (const file of Array.from(e.dataTransfer.files)) {
        await addFile(file);
      }
    }
  });

  // 클립보드 붙여넣기 (스크린샷 등)
  events.registerDomEvent(inputEl, "paste", async (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await addFile(file);
        }
      }
    }
  });
}
