// 볼트 파일 변경을 따라 색인·접근 이력·종합 노트 출처 상태를 맞춘다.

import { TFile, type App, type EventRef } from "obsidian";
import { isIndexableTextExtension } from "./file-extension-utils";
import type { KeyedTaskQueue } from "./keyed-task-queue";
import { forgetPath, hasPath, normalizeAccessLog, recordAccess } from "./second-brain/review-queue";
import { refreshSynthesisProvenanceForSource } from "./second-brain/synthesis-provenance";
import type { GeminiAssistantSettings } from "./types";
import type { VaultIndexer } from "./vault-indexer";

/** 파일 변경 → 인덱스 갱신 디바운스 지연(ms). 연속 편집 중 중복 임베딩을 막는다. */
const INDEX_DEBOUNCE_MS = 2000;
/** 접근 이력 저장 디바운스 지연(ms). 노트를 열 때마다 디스크에 쓰지 않기 위함이다. */
const ACCESS_LOG_SAVE_DEBOUNCE_MS = 5000;

export interface VaultChangeHost {
  readonly app: App;
  readonly settings: GeminiAssistantSettings;
  readonly indexer: VaultIndexer;
  /** 같은 파일의 색인 작업을 한 줄로 세우는 큐. */
  readonly indexQueue: KeyedTaskQueue;
  saveSettings(): Promise<void>;
  registerEvent(eventRef: EventRef): void;
}

export class VaultChangeTracker {
  // modify 이벤트 파일별 디바운스 타이머
  private readonly indexDebounceTimers = new Map<string, number>();
  // 접근 이력 저장 디바운스 타이머. 노트를 열 때마다 디스크에 쓰지 않기 위함이다.
  private accessLogSaveTimer: number | null = null;
  // 색인 파일을 읽었는지. 읽기 전에는 볼트 변경을 색인에 반영하지 않는다.
  private isIndexReady = false;

  constructor(private readonly host: VaultChangeHost) {}

  /**
   * 색인 파일을 읽은 뒤 부른다. 그 전의 변경은 시작 후 따라잡기(IndexStore.catchUp)가 맡는다.
   *
   * 시작할 때 옵시디언은 모든 파일에 create 를 보낸다. 읽기 전 색인과 비교하면 모든 노트가
   * 새 노트로 보여 다시 임베딩되고, 뒤이어 읽은 색인이 그 결과를 덮는다.
   */
  startIndexing(): void {
    this.isIndexReady = true;
  }

  /** 볼트·작업공간 이벤트를 구독한다. 구독은 플러그인이 내려갈 때 옵시디언이 푼다. */
  register(): void {
    const { app } = this.host;

    // 파일 변경 감지 → 인덱스 자동 업데이트 (파일별 2초 디바운스)
    // indexVault 진행 중이면 indexer가 내부 대기열(pendingFiles)로 큐잉하므로
    // 여기서 걸러내지 않는다. 걸러내면 인덱싱 중 편집이 영구 유실된다.
    this.host.registerEvent(
      app.vault.on("modify", (file) => {
        if (this.isIndexReady && file instanceof TFile && isIndexableTextExtension(file.extension)) {
          this.scheduleIndex(file);
        }
      })
    );

    // 신규 생성 노트도 인덱싱한다. create 이벤트가 없으면 플러그인이 만든 노트
    // (create_note/웹클리퍼)가 전체 재인덱싱까지 검색되지 않는다.
    this.host.registerEvent(
      app.vault.on("create", (file) => {
        if (this.isIndexReady && file instanceof TFile && isIndexableTextExtension(file.extension)) {
          this.scheduleIndex(file);
        }
      })
    );

    // 이름 변경/이동: 색인 항목을 새 경로로 옮기고 다시 색인한다.
    // 구 경로를 남기면 존재하지 않는 노트가 검색 결과에 영구 잔존한다. 옮긴 항목의 벡터는
    // 다시 쓰므로 내용이 같으면 다시 임베딩하지 않는다.
    this.host.registerEvent(
      app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile)) return;
        // 구 경로에 예약된 인덱싱 타이머는 무의미하므로 취소한다.
        const pending = this.indexDebounceTimers.get(oldPath);
        if (pending) {
          window.clearTimeout(pending);
          this.indexDebounceTimers.delete(oldPath);
        }
        this.forgetNoteAccess(oldPath);
        if (!this.isIndexReady) return;
        if (isIndexableTextExtension(file.extension)) {
          this.host.indexer.moveEntry(oldPath, file.path);
          this.scheduleIndex(file);
        } else {
          this.host.indexer.removeFile(oldPath);
        }
        void this.refreshSynthesisSource(oldPath);
      })
    );

    // 노트 열람 시각을 기록한다(복습 큐의 재노출 점수 입력).
    // 노트에 메타데이터를 심지 않고 플러그인 설정에만 보관한다.
    this.host.registerEvent(
      app.workspace.on("file-open", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.trackNoteAccess(file.path);
      })
    );

    this.host.registerEvent(
      app.vault.on("delete", (file) => {
        if (!(file instanceof TFile)) return;
        this.forgetNoteAccess(file.path);
        if (!this.isIndexReady) return;
        this.host.indexer.removeFile(file.path);
        void this.refreshSynthesisSource(file.path);
      })
    );
  }

  /**
   * 예약된 타이머를 모두 멈춘다. 접근 이력 저장이 예약돼 있었으면 true —
   * 호출자가 지금 저장해야 마지막 열람 기록을 잃지 않는다.
   */
  stop(): boolean {
    for (const timer of this.indexDebounceTimers.values()) {
      window.clearTimeout(timer);
    }
    this.indexDebounceTimers.clear();

    const wasSavePending = this.accessLogSaveTimer !== null;
    if (this.accessLogSaveTimer) {
      window.clearTimeout(this.accessLogSaveTimer);
      this.accessLogSaveTimer = null;
    }
    return wasSavePending;
  }

  /**
   * 노트 열람 시각을 접근 이력에 기록한다(복습 큐 입력).
   *
   * 열 때마다 saveSettings를 호출하면 디스크 쓰기가 과도하므로, 메모리에만 반영하고
   * 저장은 디바운스한다. 저장 전에 종료돼도 잃는 것은 마지막 몇 초의 열람 기록뿐이다.
   */
  private trackNoteAccess(path: string): void {
    const { settings } = this.host;
    // 옵트인 격리: Second Brain이 꺼져 있으면 이력을 모으지 않는다.
    if (!settings.secondBrain?.enabled) return;

    settings.secondBrain.accessLog = recordAccess(
      normalizeAccessLog(settings.secondBrain.accessLog),
      path,
      Date.now(),
    );
    this.scheduleAccessLogSave();
  }

  /**
   * 삭제·이동된 노트를 접근 이력에서 제거한다.
   * 정리하지 않으면 사라진 노트가 영구 잔존해 저장 용량과 이력 상한을 잠식한다.
   */
  private forgetNoteAccess(path: string): void {
    const sb = this.host.settings.secondBrain;
    if (!sb) return;

    // 정리할 항목이 없으면 아무것도 하지 않는다. normalizeAccessLog는 항상 새
    // 객체를 반환하므로 참조 비교로는 변경 여부를 판정할 수 없다 — 삭제되는 모든
    // 파일마다 설정 저장이 예약되어 대량 삭제 시 디스크 쓰기가 폭증한다.
    if (!hasPath(sb.accessLog, path) && !hasPath(sb.reviewSurfaced, path)) return;

    sb.accessLog = forgetPath(normalizeAccessLog(sb.accessLog), path);
    sb.reviewSurfaced = forgetPath(normalizeAccessLog(sb.reviewSurfaced), path);
    this.scheduleAccessLogSave();
  }

  private scheduleAccessLogSave(): void {
    if (this.accessLogSaveTimer) window.clearTimeout(this.accessLogSaveTimer);
    this.accessLogSaveTimer = window.setTimeout(() => {
      this.accessLogSaveTimer = null;
      void this.host.saveSettings().catch((e) => console.error("접근 이력 저장 실패:", e));
    }, ACCESS_LOG_SAVE_DEBOUNCE_MS);
  }

  /**
   * 파일 인덱싱을 디바운스하여 예약한다(파일별 2초).
   * 연속 편집 중 매 키 입력마다 임베딩을 호출하지 않도록 마지막 변경만 처리한다.
   */
  private scheduleIndex(file: TFile): void {
    const path = file.path;
    const existing = this.indexDebounceTimers.get(path);
    if (existing) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      this.indexDebounceTimers.delete(path);
      void this.host.indexQueue
        .add(path, async () => {
          const current = this.host.app.vault.getAbstractFileByPath(path);
          if (current instanceof TFile) {
            await this.host.indexer.indexFile(current);
            await this.refreshSynthesisSource(path);
          }
        })
        .catch((error) => {
          console.error(`인덱스 갱신 실패: ${path}`, error);
        });
    }, INDEX_DEBOUNCE_MS);
    this.indexDebounceTimers.set(path, timer);
  }

  /** 한 출처의 청크 해시가 바뀌었는지 종합 노트에 반영한다. */
  private async refreshSynthesisSource(path: string): Promise<void> {
    try {
      await refreshSynthesisProvenanceForSource(
        this.host.app,
        this.host.indexer,
        path,
        this.host.settings.secondBrain.wikiFolder,
        this.host.settings.language,
      );
    } catch (error) {
      console.error(`종합 노트 출처 상태 갱신 실패: ${path}`, error);
    }
  }
}
