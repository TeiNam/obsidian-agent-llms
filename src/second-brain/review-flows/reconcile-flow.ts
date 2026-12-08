// 모순 검토 흐름: 주제 관련 노트의 모순을 찾아 승인한 해소안만 반영한다.

import { Notice } from "obsidian";
import { buildDateStr } from "../../date-utils";
import { ReconcileReviewModal } from "../../modals/reconcile-review-modal";
import { noticeI18n } from "../../notice-i18n";
import { runReconcileDetailed, applyReconciliations } from "../reconcile";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply, wikiLinkTargets } from "./index-sync";

/**
 * 주제로 모순을 점검하고, 발견되면 승인 화면을 띄운다.
 *
 * 점검(1단계)은 비파괴이므로 옵트인 검사 없이 실행할 수 있지만, 반영(2단계)은 노트를
 * 고치므로 Second Brain 기능 활성 여부를 먼저 확인한다. 모순이 0건이거나 점검이
 * 실패하면 리포트만 알리고 승인 화면을 띄우지 않는다 — 빈 목록을 보여줄 이유가 없다.
 */
export async function openReconcileReview(host: ReviewFlowHost, topic: string): Promise<void> {
  const n = noticeI18n(host.settings.language);
  if (!host.settings.secondBrain.enabled) {
    new Notice(n.sbDisabled);
    return;
  }

  let outcome: Awaited<ReturnType<typeof runReconcileDetailed>>;
  try {
    outcome = await runReconcileDetailed(host.buildSecondBrainContext(), topic);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    new Notice(n.reconcileFailed(reason), 10000);
    return;
  }

  if (outcome.contradictions.length === 0) {
    new Notice(outcome.report, 10000);
    return;
  }

  // 후보가 있어도 검색이 낡은 인덱스로 돌았다면 그 사실을 알린다. 리포트에만 담아
  // 모달로 넘기면 사용자는 검색 품질이 떨어진 것을 모른 채 노트 수정을 승인한다.
  if (outcome.staleWarning !== "") new Notice(outcome.staleWarning, 10000);

  new ReconcileReviewModal(
    host.app,
    host,
    outcome.contradictions,
    async (approved) => {
      return host.aiChangeLedger.run(
        "reconcile-review",
        approved.flatMap((item) => item.notePaths),
        async () => {
      // 항목별로 따로 반영하면 두 항목이 같은 노트를 가리킬 때 뒤엣것이 앞엣것을
      // 덮어쓴다(둘 다 같은 Sentinel_Block 키를 쓴다). 노트 단위로 합쳐 한 번씩 쓴다.
      const summary = await applyReconciliations(
        host.buildSecondBrainContext(),
        approved,
        buildDateStr(new Date())
      );

      // 본문과 learned_at이 바뀌었으므로 인덱스를 맞춘다. 디바운스 재색인만 믿으면
      // 그 전에 앱이 닫히면 갱신이 사라지고, 정정안에 위키링크가 있으면 대상 노트의
      // mtime은 바뀌지 않아 백링크가 계속 낡는다.
      await syncIndexAfterApply(host, 
        new Set(approved.flatMap((item) => item.notePaths)),
        approved.flatMap((item) =>
          item.notePaths.flatMap((notePath) =>
            wikiLinkTargets(host.app, item.suggestion, notePath)
          )
        )
      );

      return summary;
        }
      );
    }
  ).open();
}
