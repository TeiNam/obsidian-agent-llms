// 링크 제안 흐름: 노트에 붙일 링크를 계산해 승인한 것만 쓴다.

import { Notice, TFile, normalizePath } from "obsidian";
import { isAbortError } from "../../abort-utils";
import { VIEW_I18N } from "../../chat-view-i18n";
import { LinkSuggestionModal } from "../../modals/link-suggestion-modal";
import { noticeI18n } from "../../notice-i18n";
import { ProgressNotice } from "../../progress-notice";
import type { VaultIndexEntry } from "../../types";
import { suggestLinks, mergeRelatedLinksBlock, parseRelatedLinksBlock, groupBySource, RELATED_LINKS_BLOCK_KEY, type LinkSuggestion } from "../link-suggestions";
import { upsertGeneratedBlock, getGeneratedBlock } from "../sentinel-blocks";
import { processIfChanged } from "../vault-write";
import { findOrphanNotes, findStubNotes } from "../knowledge-gaps";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply } from "./index-sync";

type ViewText = (typeof VIEW_I18N)[keyof typeof VIEW_I18N];

/**
 * 링크를 붙일 노트의 범위.
 * - gaps: 고아·스텁 노트. 위키 노트는 출발점에서도 후보에서도 뺀다.
 * - wiki: 위키 폴더의 노트 전부. 후보는 색인된 모든 노트이고, 쓰는 곳은 위키 노트뿐이다.
 */
export type LinkSuggestionScope = "gaps" | "wiki";

/** 범위에 맞는 출발 노트. 마크다운이 아닌 파일에 블록을 쓰면 파일이 깨지므로 .md 만 고른다. */
function linkSources(entries: VaultIndexEntry[], wikiFolder: string, scope: LinkSuggestionScope): VaultIndexEntry[] {
  if (scope === "wiki") {
    const prefix = `${normalizePath(wikiFolder)}/`;
    return entries.filter((e) => e.path.startsWith(prefix) && /\.md$/i.test(e.path));
  }
  // 연결이 필요한 노트 = 고아(연결 0) + 스텁(내용 부족). 둘 다 그래프 순회에서
  // 사실상 도달 불가라 RAG 이웃 확장 혜택을 못 받는다.
  const gapPaths = new Set([
    ...findOrphanNotes(entries, wikiFolder).map((g) => g.path),
    ...findStubNotes(entries, wikiFolder).map((g) => g.path),
  ]);
  return entries.filter((e) => gapPaths.has(e.path));
}

/**
 * 노트에 붙일 링크 후보를 계산해 승인 화면을 띄운다.
 *
 * LLM 호출이 없다 — 인덱스에 이미 있는 임베딩으로 답할 수 있는 질문이다.
 * 링크는 그래프를 영구히 바꾸므로 Second Brain 활성 여부를 먼저 확인하고,
 * 후보가 0건이면 화면을 띄우지 않는다.
 */
export async function openLinkSuggestions(host: ReviewFlowHost, scope: LinkSuggestionScope = "gaps"): Promise<void> {
  if (!host.settings.secondBrain.enabled) {
    new Notice(noticeI18n(host.settings.language).sbDisabled);
    return;
  }

  const t = VIEW_I18N[host.settings.language] || VIEW_I18N.en;
  const entries = host.indexer.getEntries();
  const wikiFolder = host.settings.secondBrain.wikiFolder;
  const sources = linkSources(entries, wikiFolder, scope);
  if (scope === "wiki" && sources.length === 0) {
    new Notice(t.linkSuggestNoWikiNotes(wikiFolder), 8000);
    return;
  }

  // 위키 범위에서는 위키 노트도 후보다. 위키 노트끼리 이어야 위키 그래프가 이어진다.
  const suggestions = await findWithProgress(sources, entries, scope === "gaps" ? wikiFolder : undefined, t);
  if (suggestions === null) {
    new Notice(t.linkSuggestCancelled);
    return;
  }
  if (suggestions.length === 0) {
    new Notice(t.linkSuggestNone, 8000);
    return;
  }

  new LinkSuggestionModal(host.app, host, suggestions, (approved) =>
    host.aiChangeLedger.run(
      "link-suggestions",
      approved.map((item) => item.sourcePath),
      () => applyApprovedLinks(host, approved, t.linkSuggestHeading)
    )
  ).open();
}

/**
 * 큰 볼트에서는 계산이 수십 초 걸린다. 길어지면 진행 알림을 띄우고, 알림을 누르면 멈춘다.
 * 멈췄으면 null.
 */
async function findWithProgress(
  sources: readonly VaultIndexEntry[],
  entries: readonly VaultIndexEntry[],
  excludedFolder: string | undefined,
  t: ViewText
): Promise<LinkSuggestion[] | null> {
  const controller = new AbortController();
  const progress = new ProgressNotice(controller);
  return suggestLinks(sources, entries, {
    wikiFolder: excludedFolder,
    signal: controller.signal,
    onProgress: (done, total) => progress.update(t.linkSuggestProgress(Math.round((done / total) * 100))),
  })
    .catch((error: unknown) => {
      if (isAbortError(error, controller.signal)) return null;
      throw error;
    })
    .finally(() => progress.hide());
}

/** 승인한 링크를 노트마다 관련 노트 블록에 합쳐 쓰고, 실제로 바뀐 노트와 링크 수를 돌려준다. */
async function applyApprovedLinks(
  host: ReviewFlowHost,
  approved: readonly LinkSuggestion[],
  heading: string
): Promise<{ notes: number; links: number }> {
  let links = 0;
  /** 실제로 쓰기가 일어난 노트. 안 바뀐 노트를 재인덱싱할 이유가 없다. */
  const touched = new Set<string>();
  /** 링크가 새로 향한 노트. 본문은 그대로이므로 백링크만 갱신한다. */
  const linkTargets = new Set<string>();

  for (const [sourcePath, group] of groupBySource(approved)) {
    const file = host.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile)) continue;

    // 승인 화면이 열려 있는 동안 대상 노트가 지워지거나 이름이 바뀔 수 있다. 낡은
    // 목록을 그대로 쓰면 깨진 링크를 만드는데, 이름 변경 시점에는 그 링크가 존재하지
    // 않았으므로 옵시디언도 보정해주지 못한다 — 적용 직전에 다시 확인한다.
    const live = group.filter(
      (s) => host.app.vault.getAbstractFileByPath(s.targetPath) instanceof TFile
    );
    if (live.length === 0) continue;

    // 원자적으로 읽고 고친다. 사용자가 같은 노트를 편집 중일 수 있고, 기존 블록의
    // 링크를 읽어 합집합으로 써야 한다 — 새 승인분만으로 블록을 만들면 이전에
    // 승인한 링크가 사라진다. 내용이 그대로면 쓰지 않아 불필요한 재임베딩을 막는다.
    //
    // added 대입은 transform이 두 번 불려도 안전하다(같은 값을 두 번 넣는다).
    // 실제로 쓰인 것은 마지막 호출의 결과이므로 그 값이 남는 것이 맞다.
    let added = 0;
    const wrote = await processIfChanged(host.app, file, (content) => {
      const existing = getGeneratedBlock(content, RELATED_LINKS_BLOCK_KEY);
      const merged = mergeRelatedLinksBlock(existing, live, heading);
      // 이미 붙어 있던 링크를 다시 세면 "N건 추가"가 사실과 달라진다.
      added = parseRelatedLinksBlock(merged).length - parseRelatedLinksBlock(existing).length;
      return upsertGeneratedBlock(content, RELATED_LINKS_BLOCK_KEY, merged);
    });

    if (!wrote) continue;
    links += added;
    touched.add(sourcePath);
    // 링크 **대상**의 백링크도 갱신 대상이다. backlinks는 대상 엔트리에 역산해
    // 저장되는데 대상의 mtime은 바뀌지 않으므로 indexFile이 즉시 반환한다 —
    // 대상에서 시작한 그래프 순회와 고아·스텁 판정이 새 링크를 계속 못 본다.
    for (const s of live) linkTargets.add(s.targetPath);
  }

  // 링크가 바뀌었으므로 인덱스의 그래프도 갱신해야 다음 검색에 반영된다.
  await syncIndexAfterApply(host, touched, linkTargets);

  // 모달이 열린 동안 소스가 사라졌거나 링크가 이미 붙어 있어 쓰기를 건너뛴 경우까지
  // 묶음 수에 들어간다. 실제로 바뀐 노트 수를 보고한다.
  return { notes: touched.size, links };
}
