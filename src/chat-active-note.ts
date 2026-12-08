// 지금 보던 노트 — 가장 최근에 활성화된 마크다운 탭을 찾고, 그 노트에 AI 태그를 붙인다
//
// 사이드바에서 버튼을 누르면 활성 뷰가 채팅 뷰로 바뀐다. 그래서 활성 뷰 대신 마지막으로 활성화된 leaf 를 본다.

import { MarkdownView, Notice, getFrontMatterInfo } from "obsidian";
import type { App, WorkspaceLeaf } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { ConverseMessage } from "./types";
import type { ViewLang } from "./chat-view-i18n";
import { addTagsToNote, parseTagResponse, MIN_GENERATED_TAGS } from "./tag-generator";

/**
 * leaf가 마지막으로 활성화된 시각.
 *
 * `activeTime`은 공개 타입 정의에 없는 내부 필드다. 없으면 0으로 보는데,
 * 용도가 정렬뿐이라 최악의 경우 "가장 최근" 판정이 흔들릴 뿐 동작은 유지된다.
 */
export function leafActiveTime(leaf: WorkspaceLeaf): number {
  const activeTime = (leaf as WorkspaceLeaf & { activeTime?: number }).activeTime;
  return typeof activeTime === "number" ? activeTime : 0;
}

/** 가장 최근에 활성화된 마크다운 탭의 노트 경로. 열린 노트가 없으면 null. */
export function activeNotePath(app: App): string | null {
  // 사이드바에서 버튼 클릭 시 active view가 채팅 뷰로 바뀌므로,
  // 모든 leaf에서 마크다운 뷰를 찾아야 함
  const markdownLeaves = app.workspace.getLeavesOfType("markdown");
  // 가장 최근 활성화된 마크다운 leaf 찾기
  const sorted = markdownLeaves.sort(
    (a, b) => leafActiveTime(b) - leafActiveTime(a)
  );
  const leaf = sorted[0];
  if (!leaf) return null;

  const view = leaf.view as MarkdownView;
  if (!view?.file) return null;
  return view.file.path;
}

// 현재 노트에 AI 기반 태그 자동 생성.
// 본문은 그대로 두고 frontmatter 의 tags 에만 더한다(tag-generator).
export async function generateTagsForActiveNote(
  app: App,
  plugin: Pick<GeminiAssistantPlugin, "aiClient">,
  t: ViewLang,
): Promise<void> {
  const leaf = [...app.workspace.getLeavesOfType("markdown")].sort(
    (a, b) => leafActiveTime(b) - leafActiveTime(a)
  )[0];
  const file = leaf?.view instanceof MarkdownView ? leaf.view.file : null;
  if (!file) {
    new Notice(t.noOpenNote);
    return;
  }

  new Notice(t.generatingTags);
  try {
    const content = await app.vault.cachedRead(file);
    // 본문의 기존 태그도 그대로 보낸다. 모델이 이미 쓰는 태그와 어울리는 태그를 고른다.
    const body = content.slice(getFrontMatterInfo(content).contentStart);
    const tagMessages: ConverseMessage[] = [
      { role: "user", content: [{ text: t.tagPrompt(file.basename, body.slice(0, 4000)) }] },
    ];
    const result = await plugin.aiClient.converse(tagMessages, []);
    const textBlock = result.contentBlocks.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      new Notice(t.tagsFailed);
      return;
    }

    const tags = parseTagResponse(textBlock.text);
    if (tags.length < MIN_GENERATED_TAGS) {
      new Notice(t.tagsExtractFail);
      return;
    }

    const added = await addTagsToNote(app, file, tags);
    new Notice(added.length > 0 ? t.tagsAdded(added.join(", ")) : t.tagsAlreadyPresent);
  } catch (error) {
    console.error("Tag generation error:", error);
    new Notice(t.tagsError(error instanceof Error ? error.message : String(error)));
  }
}
