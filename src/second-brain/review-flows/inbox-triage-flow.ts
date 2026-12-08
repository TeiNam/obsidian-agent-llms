// Inbox 검토 흐름: 지정 폴더의 노트에 제목·이동·태그 제안을 받아 승인한 것만 반영한다.

import { Notice, TFile, normalizePath, TFolder } from "obsidian";
import { VIEW_I18N } from "../../chat-view-i18n";
import { stripFrontmatterFromContent } from "../../graph-rag/graph-extractor";
import { TriageReviewModal } from "../../modals/triage-review-modal";
import { noticeI18n } from "../../notice-i18n";
import { buildTriagePrompt, parseTriageReport, sanitizeTag, resolveTargetPath, MAX_TRIAGE_NOTES } from "../inbox-triage";
import { unreadableReplyMessage } from "../llm-json";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply } from "./index-sync";

/**
 * Inbox 검토에 넘길 노트 발췌의 최대 길이.
 *
 * 인덱서의 발췌 길이와 같게 둔다 — LLM이 보는 양이 경로에 따라 달라질 이유가 없다.
 */
const TRIAGE_EXCERPT_CHARS = 500;

/** 정리 제안이 JSON 배열만 내도록 묶는 시스템 프롬프트. */
const TRIAGE_SYSTEM_PROMPT = "You are a tool that suggests how to organize notes. Output only a JSON array.";

/** Inbox 검토 흐름이 띄우는 문구. */
export const INBOX_TRIAGE_FLOW_I18N = {
  en: {
    allDropped: (count: number) =>
      `All ${count} suggestions were invalid and discarded (paths or folders not in the context). Try running it again.`,
  },
  ko: {
    allDropped: (count: number) =>
      `제안 ${count}건이 모두 유효하지 않아 버렸습니다(문맥에 없는 경로·폴더). 다시 실행해 보세요.`,
  },
  ja: {
    allDropped: (count: number) =>
      `${count} 件の提案はすべて無効なため破棄しました(コンテキストにないパス・フォルダ)。もう一度実行してください。`,
  },
} as const;

/**
 * 지정 폴더의 노트에 제목·이동·태그 제안을 받아 승인 화면을 띄운다.
 *
 * 기존 P.A.R.A 정리와 달리 볼트 전체를 건드리지 않고 지정 폴더만 본다. 한 번에
 * MAX_TRIAGE_NOTES건만 처리한다 — LLM 비용과 승인 화면의 판단 가능성을 함께 제한한다.
 */
export async function openInboxTriage(host: ReviewFlowHost, folder: string): Promise<void> {
  const n = noticeI18n(host.settings.language);
  if (!host.settings.secondBrain.enabled) {
    new Notice(n.sbDisabled);
    return;
  }

  const t = VIEW_I18N[host.settings.language] || VIEW_I18N.en;
  const target = normalizePath(folder.trim());
  if (target === "") {
    new Notice(n.triageFolderRequired);
    return;
  }

  try {
    // 대상 폴더의 마크다운 노트를 최근 수정 순으로 모은다. 최근에 캡처한 것이
    // 정리 대기 중일 가능성이 높다.
    const inboxFiles = host.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path === target || f.path.startsWith(`${target}/`))
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, MAX_TRIAGE_NOTES);

    if (inboxFiles.length === 0) {
      new Notice(t.triageEmptyFolder(target), 8000);
      return;
    }

    const entries = host.indexer.getEntries();
    const byPath = new Map(entries.map((e) => [e.path, e]));

    // 볼트의 기존 폴더와 자주 쓰는 태그를 프롬프트에 함께 준다. 주지 않으면 LLM이
    // 매번 새 폴더·태그 체계를 지어내고 볼트가 비슷한 뜻으로 갈라진다.
    // 실재하는 폴더를 직접 열거한다. 마크다운 파일의 부모만 모으면 비어 있는 폴더와
    // 중간 조상 폴더가 빠진다 — `Projects/Client/a.md`만 있으면 `Projects`가 목록에
    // 없고, 그러면 parseTriageReport가 실재하는 폴더로의 이동 제안을 거부한다.
    const folders = host.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder)
      .map((f) => f.path)
      // 루트 폴더("/")와 Inbox 자신·그 하위는 이동 대상이 아니다.
      .filter((d) => d !== "" && d !== "/" && d !== target && !d.startsWith(`${target}/`))
      .sort();

    const tagCounts = new Map<string, number>();
    for (const entry of entries) {
      for (const tag of entry.tags ?? []) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const commonTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 30)
      .map(([tag]) => tag);

    // 발췌는 인덱스가 아니라 **파일에서 직접** 읽는다. 방금 만들거나 고친 노트는
    // 디바운스·임베딩 큐를 아직 통과하지 않았고, 플러그인이 꺼져 있는 동안 만든 노트는
    // 인덱스에 아예 없다. 그러면 빈 문자열이나 이전 내용으로 이름 변경·이동을
    // 제안하게 되는데, 그건 사용자가 검토를 맡긴 그 노트에 대한 제안이 아니다.
    //
    // 최대 MAX_TRIAGE_NOTES(12)개라 읽기 비용은 무시할 수 있다.
    const excerpts = await Promise.all(
      inboxFiles.map(async (f) => {
        try {
          const content = await host.app.vault.cachedRead(f);
          // 프론트매터를 빼야 YAML이 발췌를 채워 LLM이 본문을 못 보는 일을 막는다.
          // 경계는 **읽은 내용에서** 계산한다 — 방금 만든 노트는 metadataCache의 오프셋이
          // 아직 없거나 낡아서, 캐시를 쓰면 YAML이 발췌에 들어가거나 본문 앞이 잘린다.
          const body = stripFrontmatterFromContent(content);
          return { path: f.path, excerpt: body.slice(0, TRIAGE_EXCERPT_CHARS).trim() };
        } catch (error) {
          // 읽기 실패는 인덱스 발췌로 폴백한다 — 한 파일 때문에 검토 전체를 막지 않는다.
          console.error(`[Inbox 검토] 노트 읽기 실패 (${f.path}):`, error);
          return { path: f.path, excerpt: byPath.get(f.path)?.excerpt ?? "" };
        }
      })
    );

    const prompt = buildTriagePrompt(excerpts, folders, commonTags, host.settings.language);

    const response = await host.aiClient.converseLight(
      prompt,
      TRIAGE_SYSTEM_PROMPT,
      2500
    );

    // 프롬프트에 보여준 Inbox 노트만 대상으로 인정한다. 볼트 전체를 허용하면 LLM이
    // 문맥에 없던 노트를 이름 변경·이동 대상으로 지어낼 수 있고, 그건 사용자가 검토를
    // 요청하지도 않은 노트를 건드리는 것이다.
    const candidatePaths = new Set(inboxFiles.map((f) => f.path));
    const parsed = parseTriageReport(response.text, new Set(folders), candidatePaths);

    if (!parsed.ok) {
      new Notice(unreadableReplyMessage(response.text, host.settings.language), 10000);
      return;
    }
    if (parsed.items.length === 0) {
      // 제안은 있었지만 전부 무효(지어낸 경로·폴더)였던 경우와 정말로 제안이 없는
      // 경우를 구분한다. 전자를 "정리할 것 없음"으로 보고하면 오작동을 놓친다.
      new Notice(
        parsed.dropped > 0
          ? (INBOX_TRIAGE_FLOW_I18N[host.settings.language] ?? INBOX_TRIAGE_FLOW_I18N.en).allDropped(
              parsed.dropped
            )
          : t.triageNone,
        8000
      );
      return;
    }

    new TriageReviewModal(host.app, host, parsed.items, async (approved) => {
      const snapshotTaken = new Set(host.app.vault.getMarkdownFiles().map((f) => f.path));
      const changePaths = approved.flatMap((plan) => {
        const destination = resolveTargetPath(plan, snapshotTaken);
        if (destination !== null) {
          snapshotTaken.add(destination);
          snapshotTaken.delete(plan.path);
        }
        return destination === null ? [plan.path] : [plan.path, destination];
      });
      return host.aiChangeLedger.run("inbox-triage", changePaths, async () => {
      let moved = 0;
      let tagged = 0;
      let skipped = 0;

      // 이번 배치에서 만들어질 경로도 충돌 검사에 포함한다. 두 노트에 같은 제목을
      // 제안하면 뒤엣것이 앞엣것을 덮어쓸 수 있다.
      const taken = new Set(host.app.vault.getMarkdownFiles().map((f) => f.path));
      /** 반영이 끝난 뒤의 최종 경로. 이름이 바뀌었으면 새 경로다. */
      const finalPaths = new Set<string>();

      for (const plan of approved) {
        const file = host.app.vault.getAbstractFileByPath(plan.path);
        if (!(file instanceof TFile)) {
          skipped++;
          continue;
        }

        // 이동 대상을 먼저 계산한다. 태그를 붙인 뒤 이동을 건너뛰면 "무엇을 했는지"를
        // 셀 수 없어져, 아무 일도 안 한 항목과 태그만 붙은 항목이 뒤섞인다.
        const destination = resolveTargetPath(plan, taken);

        // 태그는 이동보다 먼저 붙인다. 이동 후에는 경로가 바뀌어 파일 참조를 다시 찾아야 한다.
        let tagsAdded = false;
        if (plan.tags.length > 0) {
          await host.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            // 비교 기준은 **정규화 후** 목록이다. 문자열 아닌 값이나 중복이 섞인
            // `["work", "work"]`에서 원시 길이와 비교하면 태그가 실제로 늘었는데도
            // 안 늘어난 것으로 보고 쓰기를 건너뛴다.
            const rawTags = fm.tags;
            const raw = Array.isArray(rawTags)
              ? (rawTags as unknown[]).filter((v): v is string => typeof v === "string")
              : typeof rawTags === "string"
                ? [rawTags]
                : [];
            // 중복 판정은 **제안 태그와 같은 정규화 기준**으로 한다. 기존 `Work`나
            // `#work`가 있는데 제안 `work`를 별개로 추가하면 의미가 같은 태그가 둘
            // 생긴다. 표시는 기존 원문을 그대로 살린다.
            const seen = new Set<string>();
            const existing: string[] = [];
            for (const tag of raw) {
              const key = sanitizeTag(tag);
              if (key === "" || seen.has(key)) continue;
              seen.add(key);
              existing.push(tag);
            }
            const merged = [...existing];
            for (const tag of plan.tags) {
              if (seen.has(tag)) continue;
              seen.add(tag);
              merged.push(tag);
            }
            // 실제로 태그가 늘어난 경우만 센다. 이미 다 붙어 있는데 "태그 N건"이라고
            // 보고하면 사용자가 무엇이 바뀌었는지 잘못 안다.
            if (merged.length > existing.length) {
              fm.tags = merged;
              tagsAdded = true;
            }
          });
          if (tagsAdded) {
            tagged++;
            finalPaths.add(plan.path);
          }
        }

        if (destination !== null) finalPaths.add(plan.path);

        if (destination === null) {
          // 대상이 이미 있거나 바뀌는 것이 없다 — 덮어쓰지 않고 넘어간다.
          // 태그도 안 붙었으면 이 항목은 아무것도 하지 못한 것이다.
          if (!tagsAdded) skipped++;
          continue;
        }

        // fileManager.renameFile은 이 노트를 가리키는 링크를 자동으로 갱신한다.
        // vault.rename은 갱신하지 않아 볼트의 링크가 깨진다.
        //
        // 실패를 이 항목에 격리한다. 예약 이름·길이 제한·권한 등으로 한 건이 실패할 때
        // 예외를 밖으로 던지면 같은 배치의 **뒤쪽 항목이 전부 반영되지 않는다** —
        // 사용자는 무엇이 적용되고 무엇이 안 됐는지 알 수 없게 된다.
        try {
          await host.app.fileManager.renameFile(file, destination);
        } catch (error) {
          console.error(`[Inbox 검토] 이름 변경 실패 (${plan.path} → ${destination}):`, error);
          if (!tagsAdded) skipped++;
          continue;
        }
        taken.add(destination);
        taken.delete(plan.path);
        finalPaths.add(destination);
        finalPaths.delete(plan.path);
        moved++;
      }

      // 이름 변경·태그가 인덱스에 반영되게 한다. 디바운스만 믿으면 2초 안에 옵시디언을
      // 닫거나 플러그인을 내렸을 때 예약이 취소된다 — 이름 변경은 구 경로를 즉시
      // 제거하므로 이동된 노트가 재시작 후에도 검색에서 빠지고, 태그만 바뀐 노트는
      // 낡은 태그로 남는다.
      await syncIndexAfterApply(host, finalPaths);

      return { moved, tagged, skipped };
      });
    }).open();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    new Notice(n.triageFailed(reason), 10000);
  }
}
