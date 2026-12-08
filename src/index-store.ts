// 색인 파일을 읽고 쓴다. 읽지 못한 색인은 저장하지 않아, 남은 파일을 빈 색인으로 덮어쓰지 않는다.
// 숨김 파일(.으로 시작)은 Vault API 캐시에 없으므로 adapter 를 직접 쓴다.

import { Notice, type App } from "obsidian";
import { BRANDING } from "./branding";
import { loadIndexFile, saveIndexFile, type IndexLoadResult } from "./index-persistence";
import { IMPORTANT_NOTICE_MS, noticeI18n } from "./notice-i18n";
import { refreshAllSynthesisProvenance } from "./second-brain/synthesis-provenance";
import { createSerialWriter } from "./session-recovery";
import type { GeminiAssistantSettings, IndexEstimate, IndexResult } from "./types";
import type { IndexVaultOptions, VaultIndexer } from "./vault-indexer";

const INDEX_FILE = BRANDING.files.index;
const INDEX_BACKUP_FILE = BRANDING.files.indexBackup;
/** 볼트 색인 중 이만큼 처리할 때마다 중간 저장한다. 끊겨도 그때까지 낸 임베딩 비용이 남는다. */
const INDEX_CHECKPOINT_FILES = 100;
/** 시작 후 따라잡기가 묻지 않고 처리하는 변경(바뀐 노트 + 사라진 노트) 수의 한도 */
export const STARTUP_CATCH_UP_MAX_CHANGES = 100;
/** 다시 색인할 노트가 이만큼 이상이면 시작하기 전에 작업량을 보여 주고 묻는다 */
export const INDEX_CONFIRM_MIN_NOTES = 100;

export interface IndexStoreRunOptions extends IndexVaultOptions {
  /** 노트가 많으면 시작 전에 작업량을 보여 주고 묻는다. false 면 시작하지 않는다 */
  confirm?: (estimate: IndexEstimate) => Promise<boolean>;
}

type IndexStoreSettings = Pick<GeminiAssistantSettings, "language" | "secondBrain">;

export class IndexStore {
  // 색인 파일을 읽기 전이거나 읽지 못했으면 저장하지 않는다. 남은 파일을 빈 색인으로 덮어쓰지 않게 한다.
  private isSaveBlocked = true;
  // 마지막으로 읽거나 저장한 시점의 색인 변경 수. 같으면 다시 쓰지 않는다.
  private savedChanges = 0;
  // 색인 쓰기는 한 번에 하나씩 한다. 겹치면 백업·원본 순서가 섞인다.
  private readonly writeSerially = createSerialWriter<void>(() => this.writeIfChanged());
  // 저장 실패를 이미 알렸는지. 실패가 이어지는 동안 체크포인트마다 알림이 쌓이지 않게 한다.
  private isSaveFailureShown = false;

  constructor(
    private readonly app: App,
    private readonly indexer: VaultIndexer,
    private readonly getSettings: () => IndexStoreSettings
  ) {}

  async load(): Promise<void> {
    if ((await this.read()) === "failed") {
      new Notice(noticeI18n(this.getSettings().language).indexLoadFailed, IMPORTANT_NOTICE_MS);
    }
  }

  /** 바뀐 색인을 저장한다. 바뀐 것이 없거나 색인 파일을 읽지 못한 상태면 쓰지 않는다. */
  async save(): Promise<void> {
    try {
      await this.writeSerially();
      this.isSaveFailureShown = false;
    } catch (error) {
      console.error("인덱스 저장 실패:", error);
      // 로그만 남기면 사용자는 모른 채 닫고, 마지막 저장 뒤에 낸 임베딩 비용을 잃는다.
      if (this.isSaveFailureShown) return;
      this.isSaveFailureShown = true;
      new Notice(noticeI18n(this.getSettings().language).indexSaveFailed, IMPORTANT_NOTICE_MS);
    }
  }

  /**
   * 볼트를 색인하고 저장한다. 명령과 채팅 뷰 버튼이 함께 쓴다.
   *
   * 색인 파일을 읽지 못한 상태면 먼저 다시 읽어 본다(그사이 동기화가 끝났을 수 있다).
   * 그래도 못 읽으면 사용자가 새로 만들기를 고른 것이므로 저장을 다시 허용한다.
   */
  async indexVault(
    onProgress?: (current: number, total: number) => void,
    options: IndexStoreRunOptions = {}
  ): Promise<IndexResult> {
    if (this.isSaveBlocked) await this.read();
    // 거절했으면 새로 만들기를 고른 것이 아니다. 저장을 막은 채로 둔다.
    if (!(await this.isConfirmed(options.confirm))) return { processed: 0, skipped: 0, errors: [], isCancelled: true };
    this.isSaveBlocked = false;
    let nextCheckpoint = INDEX_CHECKPOINT_FILES;
    const result = await this.indexer.indexVault((current, total) => {
      onProgress?.(current, total);
      if (current < nextCheckpoint) return;
      nextCheckpoint = current + INDEX_CHECKPOINT_FILES;
      void this.save();
    }, options);
    // 종합 노트 출처 갱신은 색인을 바꾸지 않는다. 먼저 저장해 갱신이 실패해도 색인 결과는 남긴다.
    await this.save();
    const settings = this.getSettings();
    await refreshAllSynthesisProvenance(this.app, this.indexer, settings.secondBrain.wikiFolder, settings.language);
    return result;
  }

  /** 다시 색인할 노트가 많으면 작업량을 보여 주고 묻는다. 적거나 이미 색인 중이면 묻지 않는다. */
  private async isConfirmed(confirm?: (estimate: IndexEstimate) => Promise<boolean>): Promise<boolean> {
    if (!confirm || this.indexer.isIndexing) return true;
    const { toIndex } = this.indexer.planIndexVault();
    if (toIndex.length < INDEX_CONFIRM_MIN_NOTES) return true;
    return confirm(await this.indexer.estimateIndexWork(toIndex));
  }

  /**
   * 앱이 꺼져 있는 동안 바뀐 노트를 색인하고 사라진 노트를 지운다. 시작할 때 색인 파일을 읽은 뒤 부른다.
   *
   * 묻지 않고 비용을 쓰는 일이라 좁게 한다. 빈 색인(처음 쓰는 볼트)이나 임베딩 모델이 바뀐 색인은
   * 볼트 전체를 다시 임베딩해야 하므로 사용자가 직접 시작한다.
   */
  async catchUp(): Promise<void> {
    if (this.isSaveBlocked || this.indexer.size === 0 || this.indexer.hasStaleEmbeddings) return;
    const { toIndex, missing } = this.indexer.planIndexVault();
    const changes = toIndex.length + missing.length;
    if (changes === 0) return;
    const t = noticeI18n(this.getSettings().language);
    // 다른 기기의 동기화가 한꺼번에 들어왔거나 파일 목록이 아직 덜 올라온 경우다. 사라진 항목을 지우면
    // 노트가 다시 보일 때 모두 다시 임베딩해야 하므로, 지우는 것도 비용이다.
    if (changes > STARTUP_CATCH_UP_MAX_CHANGES) {
      new Notice(t.indexStartupTooMany(changes), IMPORTANT_NOTICE_MS);
      return;
    }
    const result = await this.indexVault(undefined, { isQuiet: true });
    if (result.processed > 0 || result.errors.length > 0) {
      new Notice(t.indexStartupDone(result.processed, result.errors.length));
    }
  }

  /** 색인 파일(없으면 백업)을 읽는다. 읽지 못하면 저장을 막는다. */
  private async read(): Promise<IndexLoadResult> {
    let result: IndexLoadResult;
    try {
      result = await loadIndexFile(this.app.vault.adapter, INDEX_FILE, INDEX_BACKUP_FILE, (data) =>
        this.indexer.deserialize(data)
      );
    } catch (error) {
      console.error("인덱스 로드 실패:", error);
      result = "failed";
    }
    this.isSaveBlocked = result === "failed";
    this.savedChanges = this.indexer.changeCount;
    return result;
  }

  private async writeIfChanged(): Promise<void> {
    if (this.isSaveBlocked) return;
    const changes = this.indexer.changeCount;
    if (changes === this.savedChanges) return;
    await saveIndexFile(this.app.vault.adapter, INDEX_FILE, INDEX_BACKUP_FILE, this.indexer.serialize());
    this.savedChanges = changes;
  }
}
