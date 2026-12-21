// Second Brain 명령 팔레트 등록. 입력이 필요한 도구는 모달로 값을 받아 채팅과 같은 핸들러로 실행한다.

import { MarkdownView, Notice, TFile, normalizePath } from "obsidian";
import { ReviewQueueModal } from "../modals/review-queue-modal";
import { SecondBrainInputModal } from "../modals/second-brain-modals";
import { noticeI18n } from "../notice-i18n";
import { refreshBasesDashboard } from "./bases-dashboard";
import { collectGaps, buildGapReport, writeGapReport, GAP_REPORT_FILE } from "./knowledge-gaps";
import { selectReviewQueue, normalizeAccessLog, recordAccess } from "./review-queue";
import { ensureWikiFolders } from "./wiki-structure";
import { openInboxTriage } from "./review-flows/inbox-triage-flow";
import { openDecisionReview } from "./review-flows/decision-review-flow";
import { openCanonicalize } from "./review-flows/canonicalize-flow";
import { openLinkSuggestions } from "./review-flows/link-suggestions-flow";
import { openReconcileReview } from "./review-flows/reconcile-flow";
import type { SecondBrainCommandHost } from "./review-flows/flow-host";

/** 현재 활성 노트의 제목(basename)을 반환한다. 없으면 빈 문자열. */
function getActiveNoteTitle(host: SecondBrainCommandHost): string {
  return host.app.workspace.getActiveFile()?.basename ?? "";
}

/** 현재 에디터의 선택 텍스트를 반환한다. 선택이 없으면 빈 문자열. */
function getEditorSelection(host: SecondBrainCommandHost): string {
  const view = host.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view) return "";
  return view.editor.getSelection() ?? "";
}

/** 명령 팔레트에서 지금 돌고 있는 도구. 같은 도구를 겹쳐 돌리면 같은 노트를 두 번 쓰고 LLM 비용도 두 배다. */
const runningTools = new Set<string>();

/**
 * 채팅 도구와 동일한 핸들러(ToolExecutor.execute)로 second-brain 도구를 실행하고
 * 결과를 Notice로 표시한다(명령 팔레트 경로 공용, DRY). 결과 문자열은 콘솔에도 남겨
 * 긴 LLM 응답(challenge/connect 등)을 확인할 수 있게 한다.
 */
async function runSecondBrainTool(
  host: SecondBrainCommandHost,
  toolName: string,
  input: Record<string, unknown>,
): Promise<void> {
  const t = noticeI18n(host.settings.language);
  if (runningTools.has(toolName)) {
    new Notice(t.sbToolAlreadyRunning(toolName));
    return;
  }
  // 합성·대조는 LLM 을 수십 초 부른다. 끝날 때까지 진행 알림을 띄워 둬야 멈춘 줄 알지 않는다.
  // 핸들러가 중지 신호를 받지 않으므로 누르면 멈추는 ProgressNotice 는 쓰지 않는다.
  const progress = new Notice(t.sbToolRunning(toolName), 0);
  // 알림을 띄운 뒤에 잡고 알림보다 먼저 푼다. 알림 쪽이 던져도 이 도구가 영영 막히지 않는다.
  runningTools.add(toolName);
  try {
    const result = await host.toolExecutor.execute(toolName, input);
    new Notice(result, 10000);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    new Notice(t.toolFailed(toolName, reason), 10000);
  } finally {
    runningTools.delete(toolName);
    progress.hide();
  }
}

/**
 * 모든 Second Brain 능동 동작을 명령 팔레트에 등록한다 (Req 12.3).
 *
 * 입력이 필요한 도구는 SecondBrainInputModal로 값을 수집한 뒤 runSecondBrainTool로
 * 채팅과 동일한 핸들러를 호출한다. update_index와 스케줄러 실행은 입력이 없으므로 즉시 실행한다.
 */
export function registerSecondBrainCommands(host: SecondBrainCommandHost): void {
  // 명령 이름은 등록 시점에 확정된다(옵시디언이 팔레트를 캐시). 모달 레이블은 열 때마다
  // 다시 읽어야 언어 변경이 즉시 반영되므로 콜백 안에서 noticeI18n을 다시 호출한다.
  const n = noticeI18n(host.settings.language);

  // create_wiki_note — 위키 노트 생성 (제목 + 본문). 활성 노트 제목/선택 텍스트를 프리필.
  host.addCommand({
    id: "second-brain-create-wiki-note",
    name: n.cmdCreateWikiNote,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalCreateWikiNote,
        submitLabel: t.submitCreate,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "title",
            label: t.fieldTitle,
            type: "text",
            placeholder: t.fieldTitlePlaceholder,
            defaultValue: getActiveNoteTitle(host),
          },
          {
            key: "body",
            label: t.fieldBody,
            type: "textarea",
            placeholder: t.fieldBodyPlaceholder,
            defaultValue: getEditorSelection(host),
          },
        ],
        onSubmit: (values) =>
          runSecondBrainTool(host, "create_wiki_note", {
            title: values.title,
            body: values.body,
          }),
      }).open();
    },
  });

  // update_index — 위키 인덱스 카탈로그 갱신 (입력 불필요, 즉시 실행).
  host.addCommand({
    id: "second-brain-update-index",
    name: n.cmdUpdateIndex,
    callback: () => runSecondBrainTool(host, "update_index", {}),
  });

  // synthesize_topic — 주제 종합. 활성 노트 제목을 기본값으로.
  host.addCommand({
    id: "second-brain-synthesize",
    name: n.cmdSynthesize,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalSynthesize,
        submitLabel: t.submitSynthesize,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "topic",
            label: t.fieldTopic,
            type: "text",
            placeholder: t.fieldTopicSynthesizePlaceholder,
            defaultValue: getActiveNoteTitle(host),
          },
        ],
        onSubmit: (values) =>
          runSecondBrainTool(host, "synthesize_topic", { topic: values.topic }),
      }).open();
    },
  });

  // reconcile_topic — 모순 점검(비파괴). 활성 노트 제목을 기본값으로.
  host.addCommand({
    id: "second-brain-reconcile",
    name: n.cmdReconcile,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalReconcile,
        submitLabel: t.submitReconcile,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "topic",
            label: t.fieldTopic,
            type: "text",
            placeholder: t.fieldTopicReconcilePlaceholder,
            defaultValue: getActiveNoteTitle(host),
          },
        ],
        onSubmit: (values) =>
          runSecondBrainTool(host, "reconcile_topic", { topic: values.topic }),
      }).open();
    },
  });

  // 모순 검토·반영 — reconcile 2단계(applyReconciliations)의 유일한 진입점.
  //
  // 기존 "모순 점검"은 비파괴 리포트만 낸다(Req 8.2). 반영은 명시적 승인을 요구하도록
  // 처음부터 별 함수로 분리돼 있었지만(Req 8.4) 승인 화면이 없어 도달할 수 없었다.
  host.addCommand({
    id: "second-brain-reconcile-review",
    name: n.cmdReconcileReview,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalReconcileReview,
        submitLabel: t.submitReconcile,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "topic",
            label: t.fieldTopic,
            type: "text",
            placeholder: t.fieldTopicReconcilePlaceholder,
            defaultValue: getActiveNoteTitle(host),
          },
        ],
        onSubmit: (values) => openReconcileReview(host, values.topic),
      }).open();
    },
  });

  // challenge — 주장 반박. 에디터 선택 텍스트를 기본값으로.
  host.addCommand({
    id: "second-brain-challenge",
    name: n.cmdChallenge,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalChallenge,
        submitLabel: t.submitChallenge,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "claim",
            label: t.fieldClaim,
            type: "textarea",
            placeholder: t.fieldClaimPlaceholder,
            defaultValue: getEditorSelection(host),
          },
        ],
        onSubmit: (values) =>
          runSecondBrainTool(host, "challenge", { claim: values.claim }),
      }).open();
    },
  });

  // connect — 두 주제 연결 (topicA, topicB).
  host.addCommand({
    id: "second-brain-connect",
    name: n.cmdConnect,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalConnect,
        submitLabel: t.submitConnect,
        cancelLabel: t.submitCancel,
        fields: [
          { key: "topicA", label: t.fieldTopicA, type: "text", placeholder: t.fieldTopicAPlaceholder },
          { key: "topicB", label: t.fieldTopicB, type: "text", placeholder: t.fieldTopicBPlaceholder },
        ],
        onSubmit: (values) =>
          runSecondBrainTool(host, "connect", {
            topicA: values.topicA,
            topicB: values.topicB,
          }),
      }).open();
    },
  });

  // emerge — 최근 N일 패턴 발견 (days, 기본 7).
  host.addCommand({
    id: "second-brain-emerge",
    name: n.cmdEmerge,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalEmerge,
        submitLabel: t.submitEmerge,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "days",
            label: t.fieldDays,
            type: "number",
            placeholder: "7",
            defaultValue: "7",
          },
        ],
        onSubmit: (values) => {
          // 숫자 변환 — 비숫자/빈값은 핸들러(selectRecentNotes)가 보정하도록 기본 7로 둔다.
          const parsed = Number(values.days);
          const days = Number.isFinite(parsed) ? parsed : 7;
          return runSecondBrainTool(host, "emerge", { days });
        },
      }).open();
    },
  });

  // architect — 코드베이스 아키텍트. 경로 입력(미입력 시 볼트 전체).
  host.addCommand({
    id: "second-brain-architect",
    name: n.cmdArchitect,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalArchitect,
        submitLabel: t.submitArchitect,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "path",
            label: t.fieldScanPath,
            type: "text",
            placeholder: t.fieldScanPathPlaceholder,
          },
        ],
        onSubmit: (values) => {
          // 경로가 비어 있으면 path를 생략하여 볼트 전체를 대상으로 한다.
          const path = values.path.trim();
          const input: Record<string, unknown> = path ? { path } : {};
          return runSecondBrainTool(host, "architect", input);
        },
      }).open();
    },
  });

  // 지식 공백 리포트 수동 실행 — LLM 호출 없이 구조 지표만 계산해 리포트를 갱신한다.
  // 스케줄러 파이프라인에도 같은 단계가 있지만, 주기를 기다리지 않고 즉시 보고 싶을 때 쓴다.
  host.addCommand({
    id: "second-brain-knowledge-gaps",
    name: n.cmdKnowledgeGaps,
    callback: async () => {
      const t = noticeI18n(host.settings.language);
      if (!host.settings.secondBrain.enabled) {
        new Notice(t.sbDisabled);
        return;
      }
      try {
        const wikiFolder = host.settings.secondBrain.wikiFolder;
        // metadataCache가 아직 준비되지 않았을 수 있다. 없으면 깨진 링크 지표만 비고,
        // 인덱스 기반 세 지표는 그대로 계산된다.
        const unresolved =
          (host.app.metadataCache as
            | { unresolvedLinks?: Record<string, Record<string, number>> }
            | undefined)?.unresolvedLinks ?? {};
        const gaps = collectGaps(host.indexer.getEntries(), unresolved, wikiFolder);
        await ensureWikiFolders(host.app, wikiFolder);
        await writeGapReport(host.app, wikiFolder, buildGapReport(gaps, host.settings.language));
        const reportPath = normalizePath(`${wikiFolder}/${GAP_REPORT_FILE}`);
        new Notice(gaps.length === 0 ? t.gapsNone : t.gapsWritten(gaps.length, reportPath));
        // 공백이 있으면 리포트를 바로 연다. 경로만 알리면 위키 폴더에서 찾아 열어야 한다.
        const report = host.app.vault.getAbstractFileByPath(reportPath);
        if (gaps.length > 0 && report instanceof TFile) await host.app.workspace.getLeaf(false).openFile(report);
      } catch (error) {
        new Notice(t.gapsFailed(error instanceof Error ? error.message : String(error)));
      }
    },
  });

  host.addCommand({
    id: "second-brain-bases-dashboard",
    name: n.cmdDashboard,
    callback: async () => {
      const t = noticeI18n(host.settings.language);
      if (!host.settings.secondBrain.enabled) {
        new Notice(t.sbDisabled);
        return;
      }
      try {
        const result = await refreshBasesDashboard(
          host.buildSecondBrainContext(),
          Date.now(),
        );
        new Notice(t.dashboardUpdated(result.itemCount, result.basePath), 10000);
        const file = host.app.vault.getAbstractFileByPath(result.basePath);
        if (file instanceof TFile) await host.app.workspace.getLeaf(false).openFile(file);
      } catch (error) {
        new Notice(
          t.dashboardFailed(error instanceof Error ? error.message : String(error)),
          10000,
        );
      }
    },
  });

  // 복습 큐 — 오래 열지 않았지만 연결 가치가 높은 노트를 소수만 제시한다.
  // LLM 호출 0회. 점수는 인덱스 데이터 + 접근 이력으로만 계산한다.
  host.addCommand({
    id: "second-brain-inbox-triage",
    name: n.cmdInboxTriage,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalInboxTriage,
        submitLabel: t.submitTriage,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "folder",
            label: t.fieldFolder,
            type: "text",
            placeholder: t.fieldFolderPlaceholder,
            defaultValue: "Inbox",
          },
        ],
        onSubmit: (values) => openInboxTriage(host, values.folder),
      }).open();
    },
  });

  host.addCommand({
    id: "second-brain-decisions",
    name: n.cmdDecisions,
    callback: () => {
      const t = noticeI18n(host.settings.language);
      new SecondBrainInputModal(host.app, {
        title: t.modalDecisions,
        submitLabel: t.submitExtract,
        cancelLabel: t.submitCancel,
        fields: [
          {
            key: "topic",
            label: t.fieldTopic,
            type: "text",
            placeholder: t.fieldTopicDecisionPlaceholder,
            defaultValue: getActiveNoteTitle(host),
          },
        ],
        onSubmit: (values) => openDecisionReview(host, values.topic),
      }).open();
    },
  });

  host.addCommand({
    id: "second-brain-canonicalize",
    name: n.cmdCanonicalize,
    callback: () => void openCanonicalize(host),
  });

  host.addCommand({
    id: "second-brain-link-suggestions",
    name: n.cmdLinkSuggestions,
    callback: () => void openLinkSuggestions(host),
  });

  host.addCommand({
    id: "second-brain-wiki-link-suggestions",
    name: n.cmdWikiLinkSuggestions,
    callback: () => void openLinkSuggestions(host, "wiki"),
  });

  host.addCommand({
    id: "second-brain-review-queue",
    name: n.cmdReviewQueue,
    callback: async () => {
      const t = noticeI18n(host.settings.language);
      if (!host.settings.secondBrain.enabled) {
        new Notice(t.sbDisabled);
        return;
      }
      const now = Date.now();
      const sb = host.settings.secondBrain;
      const queue = selectReviewQueue(
        host.indexer.getEntries(),
        normalizeAccessLog(sb.accessLog),
        now,
        normalizeAccessLog(sb.reviewSurfaced),
        sb.wikiFolder,
      );

      if (queue.length === 0) {
        new Notice(t.reviewQueueEmpty);
        return;
      }

      // 제시한 노트를 쿨다운에 기록해 며칠 연속 같은 노트가 나오지 않게 한다.
      let surfaced = normalizeAccessLog(sb.reviewSurfaced);
      for (const item of queue) {
        surfaced = recordAccess(surfaced, item.path, now);
      }
      sb.reviewSurfaced = surfaced;
      await host.saveSettings();

      new ReviewQueueModal(host.app, host, queue).open();
    },
  });

  // 스케줄러 수동 실행 — 비파괴 Cleanup_Pipeline을 즉시 실행 (Req 11.1).
  // 옵트인 격리: enabled=false면 runCleanupPipeline은 단계 내부에서 쓰기를 수행하지 않는다.
  // (자동 트리거와 달리 수동 실행은 schedulerEnabled와 무관하게 사용자 명시 요청으로 동작)
  host.addCommand({
    id: "second-brain-run-scheduler",
    name: n.cmdRunScheduler,
    callback: async () => {
      const t = noticeI18n(host.settings.language);
      if (!host.settings.secondBrain.enabled) {
        new Notice(t.sbDisabled);
        return;
      }
      try {
        // 실행 결과를 그대로 보고한다. 과거에는 모든 단계가 실패해도 성공 Notice를
        // 띄워 사용자가 실패를 알 수 없었다.
        const result = await host.secondBrainScheduler.runCleanupPipeline(
          host.buildSecondBrainContext(),
          Date.now(),
        );
        if (!result.ran) {
          new Notice(result.skipReason === "index-not-ready" ? t.schedulerIndexNotReady : t.schedulerBusy);
        } else if (result.failed === 0) {
          new Notice(t.schedulerDone);
        } else if (result.succeeded === 0) {
          new Notice(t.schedulerAllFailed(result.failedSteps.join(", ")));
        } else {
          new Notice(
            t.schedulerPartial(result.succeeded, result.failed, result.failedSteps.join(", "))
          );
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        new Notice(t.schedulerFailed(reason));
      }
    },
  });
}
