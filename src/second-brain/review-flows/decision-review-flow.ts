// 결정 원장 흐름: 주제 관련 노트에서 결정을 뽑아 승인한 것만 원장에 합친다.

import { Notice, TFile, normalizePath } from "obsidian";
import { VIEW_I18N } from "../../chat-view-i18n";
import { DecisionReviewModal } from "../../modals/decision-review-modal";
import { noticeI18n } from "../../notice-i18n";
import { toolI18n } from "../../tool-result-i18n";
import { decisionsI18n } from "../decisions-i18n";
import { buildDecisionPrompt, parseDecisionReport, parseLedgerDetailed, mergeLedger, formatLedger, DECISION_BLOCK_KEY, DECISION_LEDGER_FILE } from "../decisions";
import { unreadableReplyMessage } from "../llm-json";
import { upsertGeneratedBlock, getGeneratedBlock } from "../sentinel-blocks";
import { ensureWikiFolders } from "../wiki-structure";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply } from "./index-sync";

/**
 * 주제 관련 노트에서 결정을 추출해 승인 화면을 띄우고, 승인분을 원장에 병합한다.
 *
 * 해석 실패("결정 없음"이 아니라 응답을 못 읽음)를 구분해 알린다 — 잘린 응답을
 * "결정 없음"으로 보고하면 사용자가 문제를 놓친다.
 */
export async function openDecisionReview(host: ReviewFlowHost, topic: string): Promise<void> {
  const n = noticeI18n(host.settings.language);
  if (!host.settings.secondBrain.enabled) {
    new Notice(n.sbDisabled);
    return;
  }

  const t = VIEW_I18N[host.settings.language] || VIEW_I18N.en;
  const trimmed = topic.trim();
  if (trimmed === "") {
    new Notice(n.decisionTopicRequired);
    return;
  }

  try {
    const search = await host.indexer.search(trimmed);
    if (search.items.length === 0) {
      new Notice(t.decisionNone, 8000);
      return;
    }

    const prompt = buildDecisionPrompt(
      trimmed,
      // 적중 청크를 우선 준다. excerpt는 노트 앞 500자로 고정이라 결정이 뒤쪽에 있으면
      // 검색은 성공해도 LLM에 결정 문장이 전달되지 않는다.
      search.items.map((i) => ({ path: i.path, excerpt: i.matchedText || i.excerpt })),
      host.settings.language
    );
    const response = await host.aiClient.converseLight(
      prompt,
      "You are a tool that accurately extracts decisions from notes. Output only a JSON array.",
      2000
    );

    // 근거는 이번 검색에 걸린 노트로 제한한다. 원장에 실재하지 않는 근거가 쌓이면
    // "왜 이렇게 결정했나"를 되짚을 수 없고, 원장 전체를 믿을 수 없게 된다.
    const parsed = parseDecisionReport(
      response.text,
      new Set(search.items.map((i) => i.path))
    );
    if (!parsed.ok) {
      new Notice(unreadableReplyMessage(response.text, host.settings.language), 10000);
      return;
    }
    if (parsed.items.length === 0) {
      new Notice(
        parsed.dropped > 0
          ? decisionsI18n(host.settings.language).droppedAll(parsed.dropped)
          : t.decisionNone,
        8000
      );
      return;
    }

    new DecisionReviewModal(host.app, host, parsed.items, async (rawApproved) => {
      // 검색 이후 근거 노트가 지워지거나 이름이 바뀔 수 있다. allowedPaths 검사는 검색
      // 시점의 스냅샷만 봤으므로, 병합 직전에 다시 확인하지 않으면 원장에 확인할 수 없는
      // 깨진 근거 링크가 남는다 — 원장의 가치는 근거를 되짚을 수 있다는 것뿐이다.
      const approved = rawApproved
        .map((entry) => ({
          ...entry,
          sources: entry.sources.filter(
            (path) => host.app.vault.getAbstractFileByPath(path) instanceof TFile
          ),
        }))
        .filter((entry) => entry.sources.length > 0);

      if (approved.length === 0) {
        return { merged: 0, total: 0 };
      }

      const wikiFolder = host.settings.secondBrain.wikiFolder;
      const ledgerPath = normalizePath(`${wikiFolder}/${DECISION_LEDGER_FILE}`);
      return host.aiChangeLedger.run("decision-review", [ledgerPath], async () => {
      const existing = host.app.vault.getAbstractFileByPath(ledgerPath);

      // 콜백 안에서 채워지는 값을 non-null 단정으로 꺼내면, 콜백이 불리지 않는 경우
      // (파일이 그 사이 사라짐 등) 런타임에 터진다. 승인분만으로 계산한 값을 기본값으로
      // 두고 콜백이 성공하면 갱신한다.
      let merged = mergeLedger([], approved);

      if (existing instanceof TFile) {
        // 원장을 되읽어 병합한다. 사용자가 원장에서 직접 고친 값을 유지하려면
        // 그 값을 읽어와야 한다.
        await host.app.vault.process(existing, (content) => {
          // **생성 블록만** 되읽는다. 문서 전체로 폴백하면, 마커 없는 기존 Decisions.md에
          // 손으로 만든 표가 있을 때 그 항목을 읽어 생성 블록에 복사하고 원본 표는 그대로
          // 남겨 같은 표가 두 번 보인다. 그리고 이후 실행은 생성 블록만 읽으므로 사용자가
          // 원본 표를 고쳐도 반영되지 않는다.
          //
          // 해석하지 못한 행은 원문으로 되돌려 쓴다. 생성 블록 전체가 교체되므로
          // 넘기지 않으면 사용자가 손으로 고친 행이 이 승인으로 삭제된다.
          const parsed = parseLedgerDetailed(getGeneratedBlock(content, DECISION_BLOCK_KEY) ?? "");
          merged = mergeLedger(parsed.entries, approved);
          return upsertGeneratedBlock(
            content,
            DECISION_BLOCK_KEY,
            formatLedger(merged, parsed.unparsed, host.settings.language)
          );
        });
      } else {
        // 위키 폴더가 아직 없으면 create가 실패한다 — 첫 실행에서 항상 그렇다.
        await ensureWikiFolders(host.app, wikiFolder);
        await host.app.vault.create(
          ledgerPath,
          upsertGeneratedBlock(
            toolI18n(host.settings.language).ledgerHeading,
            DECISION_BLOCK_KEY,
            formatLedger(merged, [], host.settings.language)
          )
        );
      }

      // 원장 표의 근거 칸은 각 노트로 향하는 위키링크다 — 그 노트들의 백링크도 바뀐다.
      await syncIndexAfterApply(host, 
        [ledgerPath],
        merged.flatMap((entry) => entry.sources)
      );

      return { merged: approved.length, total: merged.length };
      });
    }).open();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    new Notice(n.decisionFailed(reason), 10000);
  }
}
