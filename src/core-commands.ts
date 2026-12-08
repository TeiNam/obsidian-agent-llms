// 기본 명령(대화창 열기, 볼트 색인, AI 변경 기록 보기·되돌리기)을 등록한다.

import { Notice, type App, type Command } from "obsidian";
import type { AiChangeLedger } from "./ai-change-ledger";
import {
  AiChangeLedgerModal,
  aiChangeLabels,
  askSkipConflict,
  undoLastAiChange,
} from "./modals/ai-change-ledger-modal";
import { noticeI18n } from "./notice-i18n";
import type { GeminiAssistantSettings, IndexResult } from "./types";
import type { VaultIndexer } from "./vault-indexer";

/** 색인 완료 표시를 상태바에 남겨 두는 시간. */
const INDEX_DONE_VISIBLE_MS = 3000;

export interface CoreCommandHost {
  readonly app: App;
  readonly settings: GeminiAssistantSettings;
  readonly aiChangeLedger: AiChangeLedger;
  readonly indexer: Pick<VaultIndexer, "isIndexing" | "cancelIndexVault">;
  addCommand(command: Command): Command;
  activateView(): Promise<void>;
  runVaultIndex(onProgress?: (current: number, total: number) => void): Promise<IndexResult>;
}

/** @param statusBarItem 색인 진행률을 보여 줄 상태바 칸 */
export function registerCoreCommands(host: CoreCommandHost, statusBarItem: HTMLElement): void {
  // 명령 이름은 등록 시점에 한 번만 읽힌다(옵시디언이 팔레트를 캐시한다). 언어를 바꾼
  // 뒤에는 앱을 다시 열어야 바뀐 이름이 보인다 — 설정 탭 레이블과 달리 재렌더가 없다.
  const n = noticeI18n(host.settings.language);

  host.addCommand({
    id: "open-assistant",
    name: n.cmdOpenAssistant,
    callback: () => host.activateView(),
  });

  host.addCommand({
    id: "index-vault",
    name: n.cmdIndexVault,
    callback: async () => {
      // 상태바에 인덱싱 진행률 표시
      const t = noticeI18n(host.settings.language);
      statusBarItem.setText(t.statusIndexing(0));
      const result = await host.runVaultIndex((current, total) => {
        const percent = Math.round((current / total) * 100);
        statusBarItem.setText(t.statusIndexing(percent));
      });
      // 완료(또는 멈춤) 표시 후 3초 뒤 텍스트 제거
      statusBarItem.setText(result.isCancelled ? t.statusIndexStopped : t.statusIndexDone);
      window.setTimeout(() => {
        statusBarItem.setText("");
      }, INDEX_DONE_VISIBLE_MS);
    },
  });

  // 색인 중일 때만 팔레트에 보인다. 남은 노트는 다음 볼트 색인이 이어 받는다.
  host.addCommand({
    id: "stop-vault-index",
    name: n.cmdStopIndexVault,
    checkCallback: (checking) => {
      if (!host.indexer.isIndexing) return false;
      if (!checking) host.indexer.cancelIndexVault();
      return true;
    },
  });

  const changeLabels = aiChangeLabels(host.settings.language);
  host.addCommand({
    id: "open-ai-change-ledger",
    name: changeLabels.viewCommand,
    callback: () =>
      new AiChangeLedgerModal(host.app, host.settings.language, host.aiChangeLedger.list()).open(),
  });

  host.addCommand({
    id: "undo-last-ai-change",
    name: changeLabels.undoCommand,
    callback: () =>
      undoLastAiChange(
        host.aiChangeLedger,
        aiChangeLabels(host.settings.language),
        (record) => askSkipConflict(host.app, host.settings.language, record),
        (message) => new Notice(message)
      ),
  });
}
