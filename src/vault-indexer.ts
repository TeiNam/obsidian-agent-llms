import { App, TFile, Notice } from "obsidian";
import type { IAiClient, Locale, VaultIndexEntry, IndexResult, IndexEstimate, IndexFailure, SerializedIndex } from "./types";
import { noticeI18n } from "./notice-i18n";
import {
  splitIntoChunkSlices,
  normalizeChunkConfig,
  type ChunkConfig,
} from "./graph-rag/chunker";
import { extractMetadata, type MetadataSource } from "./graph-rag/graph-extractor";
import { normalizeTraversalDepth } from "./graph-rag/graph-traversal";
import type { SearchFilter } from "./graph-rag/entry-filter";
import { isIndexableTextExtension } from "./file-extension-utils";
import { ChangeCountingMap } from "./change-counting-map";
import { buildEntry, fileExtension, htmlToText, indexBody, type EntryBuildContext } from "./index-entry-builder";
import { hasEmbeddings, searchIndex } from "./index-search";
import { parseSerializedIndex, serializeIndex } from "./index-serialization";
import { sleep } from "./async-utils";
import { estimateTextTokens } from "./token-trimmer";
import { isDashboardItemPath } from "./dashboard-artifacts";
import { isGeneratedListFile } from "./second-brain/wiki-structure";

// === Graph_RAG_Search 결과 타입 (task 8.4) ===
// 기존 search()의 반환 타입 Array<{path,title,excerpt,score}>을 대체하는 신규 API 시그니처.
// 유일 호출처인 obsidian-tools.ts의 searchVault()는 task 9.1에서 함께 갱신된다.

/** Graph_RAG_Search 단일 결과 항목 (시드/이웃 구분 및 관계 정보 포함, Req 7.2~7.4). */
export interface GraphRagSearchItem {
  /** 노트의 볼트 루트 기준 경로 */
  path: string;
  /** 노트 제목 */
  title: string;
  /** 발췌(excerpt) */
  excerpt: string;
  /** 0.0~1.0 으로 정규화된 통합 점수 (Req 6.1) */
  combinedScore: number;
  /** 0.0~1.0 으로 정규화된 벡터 유사도 */
  vectorScore: number;
  /**
   * 질의와 가장 잘 맞은 청크의 본문. 어휘로만 잡힌 노트와 v1 인덱스는 없다.
   *
   * `excerpt`는 본문 **맨 앞 500자로 고정**된 값이다(buildEntry). 검색은 뒤쪽 청크가
   * 맞아서 노트를 반환할 수 있는데, 그때 excerpt만 LLM에 주면 정작 맞은 내용이 전달되지
   * 않는다 — 결정 추출·모순 점검·종합이 모두 "검색은 찾았는데 근거는 못 본" 상태로
   * 답하게 된다. 맞은 청크를 함께 실어 소비자가 그것을 우선 쓰게 한다.
   */
  matchedText?: string;
  /** 종합 노트의 출처 변경 감지에 쓰는 실제 적중 청크 해시. */
  chunkHash?: string;
  /** 시드로부터의 그래프 거리(hop). 0이면 시드 (Req 7.4) */
  hop: number;
  /** 시드 여부 (hop 0) (Req 7.3) */
  isSeed: boolean;
  /** 이 결과를 도달시킨 시드 경로. 시드 자신은 null (Req 7.4) */
  seedPath: string | null;
  /** 연결된 시드의 제목. 이웃 결과의 표현용으로 인덱스 조회로 채운다 (Req 7.4) */
  seedTitle?: string | null;
  /**
   * 질의와 가장 잘 맞은 청크가 속한 헤딩. 스키마 v1 인덱스나 도입부 청크는 null이다.
   *
   * 모델이 `[[노트#헤딩]]`으로 인용할 수 있게 하려고 싣는다. 노트 단위 인용은 긴
   * 노트에서 "어딘가에 있다"까지만 말해주므로 사용자가 근거를 다시 찾아야 한다.
   */
  heading?: string | null;
}

/** Graph_RAG_Search 반환 결과. */
export interface GraphRagResult {
  /** 통합 점수 내림차순으로 정렬된 결과 목록 (limit 적용 후) */
  items: GraphRagSearchItem[];
  /** 빈/공백 쿼리로 인해 검색을 수행하지 않은 경우 true (Req 4.7) */
  invalidQuery?: boolean;
  /** 인덱스에 임베딩이 0개여서 키워드 검색으로 폴백한 경우 true (Req 4.6) */
  usedKeywordFallback?: boolean;
  /**
   * 인덱스 임베딩이 현재 임베딩 모델과 차원이 달라(모델 변경) 벡터 검색을 신뢰할 수
   * 없는 경우 true. 호출부는 사용자에게 재인덱싱을 안내해야 한다.
   */
  staleEmbeddings?: boolean;
  /**
   * 필터가 제외한 노트 수. 필터 때문에 결과가 줄었다는 사실을 호출부가 알려면 필요하다.
   * 이 값이 크고 items가 비면 "인덱싱이 필요함"이 아니라 "조건이 좁음"이 원인이다.
   */
  filteredOutCount?: number;
  /** 어휘 검색 결과를 벡터 결과와 융합해 순위를 만든 경우 true. */
  usedHybrid?: boolean;
}

/** 조각 임베딩이 실패한 노트를 다시 시도하기 전 기다리는 시간(속도 제한 회복용) */
const CHUNK_RETRY_DELAY_MS = 1000;

// 볼트 인덱싱 및 검색
export interface IndexVaultOptions {
  /** 시작·완료 알림을 띄우지 않는다. 호출자가 결과를 따로 알린다(시작 후 따라잡기). */
  isQuiet?: boolean;
}

/** 볼트 색인 계획. planIndexVault 가 만들고, 색인은 아직 바뀌지 않은 상태다. */
export interface IndexPlan {
  /** 새로 만들었거나 바뀌었거나 임베딩이 끝나지 않은 노트 */
  toIndex: TFile[];
  /** 색인이 최신인 노트 수 */
  upToDate: number;
  /** 색인에는 있는데 볼트에서 사라진 경로 */
  missing: string[];
}

export class VaultIndexer {
  private app: App;
  client: IAiClient;
  private index = new ChangeCountingMap<string, VaultIndexEntry>();
  private indexing = false;
  // 사용자가 볼트 색인을 멈췄는지. 노트 사이마다 보고, 색인이 끝나면 내린다.
  private isCancelRequested = false;
  private useEmbeddings = true;
  // 인덱싱 중 발생한 파일 변경을 큐잉하기 위한 대기열
  private pendingFiles: Set<string> = new Set();
  // 청크 분할 설정 (기본 maxSize 2000 / overlap 200, 유효 범위로 정규화)
  // setSearchOptions에서 사용자 설정으로 갱신된다
  private chunkConfig: ChunkConfig = normalizeChunkConfig(2000, 200);
  // 그래프 순회 탐색 깊이(hop). 기본 1 (Req 5.1, 9.1). 0이면 그래프 순회 비활성(시드만 사용, Req 5.2)
  // setSearchOptions에서 normalizeTraversalDepth로 보정되어 갱신된다
  private traversalDepth = 1;
  // 위키 폴더. 플러그인이 만든 목록·기록 파일(index.md 등)을 색인에서 빼는 데 쓴다.
  private wikiFolder = "";
  // 옵시디언 metadataCache 어댑터 (task 11.1에서 main.ts가 실제 어댑터를 주입)
  // 미주입 시 buildEntry는 메타데이터 없이(빈 값) 본문 전체를 청킹하여 우아하게 저하한다
  private metadataSource: MetadataSource | null = null;
  // 현재 임베딩 구성 시그니처(`{provider}:{modelId}`). main.ts가 설정에서 주입한다.
  private embeddingSignature: string | null = null;
  // 로드한 인덱스의 임베딩 구성이 현재 설정과 달라 벡터를 신뢰할 수 없는 상태
  private staleIndex = false;
  // buildEntry 진행 중에 삭제·이동된 경로. 완료 시 기록을 취소해 부활을 막는다.
  /**
   * 경로별 삭제 세대. `removeFile`마다 1 증가한다.
   *
   * 불린 표식으로는 "삭제 후 같은 경로로 복원"을 구분할 수 없었다. 복원 후 새로 시작한
   * indexFile의 결과까지 표식에 걸려 폐기되고, 그 노트는 다음 수정이 있을 때까지 검색에서
   * 사라졌다. 작업 시작 시점의 세대를 기억해 **그 이후 삭제가 있었을 때만** 폐기한다.
   */
  private removalGeneration: Map<string, number> = new Map();
  /**
   * Notice 문구에 쓸 표시 언어. main.ts가 `setLocale`로 주입한다.
   *
   * 인덱서는 설정 객체를 받지 않으므로(app + client만) 언어를 직접 알 수 없다. 미주입 시
   * `noticeI18n`이 en으로 폴백한다.
   */
  private locale: Locale | undefined;

  constructor(app: App, client: IAiClient) {
    this.app = app;
    this.client = client;
  }

  /** Notice 문구의 표시 언어를 지정한다. 설정에서 언어를 바꿀 때마다 다시 호출된다. */
  setLocale(locale: Locale): void {
    this.locale = locale;
  }

  // metadataCache 어댑터 주입 (task 11.1에서 main.ts가 호출)
  // null을 전달하면 메타데이터 추출 없이 동작한다(하위 호환/테스트 편의)
  setMetadataSource(source: MetadataSource | null): void {
    this.metadataSource = source;
  }

  /**
   * Graph_RAG_Search 동작 설정을 갱신한다 (Req 9.1~9.7).
   * - depth: normalizeTraversalDepth로 0~3 정수로 보정 (비정수 반올림, Req 5.9, 9.2, 9.4, 9.5)
   * - chunkMaxSize/chunkOverlap: normalizeChunkConfig로 maxSize>=1, 0<=overlap<maxSize 보정 (Req 9.6, 9.7)
   *
   * 지정되지 않은 옵션은 기존 값을 유지한다.
   */
  setSearchOptions(opts: { depth?: number; chunkMaxSize?: number; chunkOverlap?: number; wikiFolder?: string }): void {
    if (opts.wikiFolder !== undefined && opts.wikiFolder !== this.wikiFolder) {
      this.wikiFolder = opts.wikiFolder;
      // 이미 색인된 목록 파일도 바로 뺀다. 남겨 두면 다시 색인할 때까지 근거로 인용된다.
      for (const path of [...this.index.keys()]) {
        if (this.isExcludedPath(path)) this.removeFile(path);
      }
    }
    if (opts.depth !== undefined) {
      this.traversalDepth = normalizeTraversalDepth(opts.depth);
    }
    if (opts.chunkMaxSize !== undefined || opts.chunkOverlap !== undefined) {
      const maxSize = opts.chunkMaxSize ?? this.chunkConfig.maxSize;
      const overlap = opts.chunkOverlap ?? this.chunkConfig.overlap;
      this.chunkConfig = normalizeChunkConfig(maxSize, overlap);
    }
  }

  // 전체 볼트 인덱싱
  // 인크리멘털 볼트 인덱싱 (변경/신규 파일만 처리, 삭제된 파일 정리)
    async indexVault(
      onProgress?: (current: number, total: number) => void,
      options: IndexVaultOptions = {}
    ): Promise<IndexResult> {
      const isQuiet = options.isQuiet ?? false;
      if (this.indexing) {
        if (!isQuiet) new Notice(noticeI18n(this.locale).indexBusy);
        return { processed: 0, skipped: 0, errors: [] };
      }

      this.indexing = true;
      // 아래 본문은 try/finally로 감싸 어떤 예외에서도 indexing 플래그를 반드시 해제한다.
      // 플래그가 켜진 채로 남으면 이후 모든 증분 인덱싱(indexFile)이 대기열로만 흘러가
      // 세션 전체의 인덱스 갱신이 멈춘다.
      try {
        return await this.runIndexVault(onProgress, isQuiet);
      } finally {
        this.indexing = false;
        this.isCancelRequested = false;
      }
    }

    /**
     * 진행 중인 볼트 색인을 다음 노트 앞에서 멈춘다. 다시 돌리면 증분 색인이라 멈춘 곳부터 이어진다.
     * @returns 색인 중이라 받아들였으면 true
     */
    cancelIndexVault(): boolean {
      if (!this.indexing) return false;
      this.isCancelRequested = true;
      return true;
    }

    /**
     * 저장된 색인과 볼트를 비교해 다시 색인할 노트와 사라진 노트를 고른다. 색인은 바꾸지 않는다.
     * 볼트 색인과 시작 후 따라잡기가 같은 기준을 쓰도록 한곳에 둔다.
     */
    planIndexVault(): IndexPlan {
      const vault = this.app.vault as typeof this.app.vault & {
        getFiles?: () => TFile[];
      };
      // 구형 테스트 더블은 getFiles가 없으므로 기존 getMarkdownFiles로 폴백한다.
      const files = (vault.getFiles?.() ?? vault.getMarkdownFiles())
        .filter(
          (file) =>
            isIndexableTextExtension(fileExtension(file)) &&
            !this.isExcludedPath(file.path)
        );
      const currentPaths = new Set(files.map((f) => f.path));
      const missing = Array.from(this.index.keys()).filter((path) => !currentPaths.has(path));
      // needsReindex 엔트리는 mtime과 무관하게 항상 갱신 대상이다(임베딩 미완료/무효).
      const toIndex = files.filter((file) => {
        const existing = this.index.get(file.path);
        return !existing || existing.needsReindex || existing.lastModified < file.stat.mtime;
      });
      return { toIndex, upToDate: files.length - toIndex.length, missing };
    }

    /** indexVault 본문. 플래그 관리는 호출자(indexVault)가 담당한다. */
    private async runIndexVault(
      onProgress: ((current: number, total: number) => void) | undefined,
      isQuiet: boolean
    ): Promise<IndexResult> {
      const { toIndex: filesToIndex, upToDate, missing: removedPaths } = this.planIndexVault();
      // 시작·완료 알림만 끈다. 임베딩을 못 쓰게 된 것은 조용히 넘기지 않는다.
      const notify = (message: string) => {
        if (!isQuiet) new Notice(message);
      };
      // 삭제된 파일 인덱스에서 제거
      for (const p of removedPaths) {
        this.index.delete(p);
      }

      const totalFiles = filesToIndex.length;
      let processed = 0;
      let skippedEmpty = 0;
      const failures: IndexFailure[] = [];
      // 진행률 단조 증가 보장을 위한 최대 보고값 추적
      let maxReportedProgress = 0;

      const t = noticeI18n(this.locale);

      if (totalFiles === 0) {
        notify(removedPaths.length > 0 ? t.indexCleaned(removedPaths.length) : t.indexUpToDate);
        return { processed: 0, skipped: upToDate, errors: [] };
      }

      notify(t.indexIncremental(totalFiles, upToDate));

      // 첫 파일로 임베딩 가능 여부 테스트 (인덱스가 비어있을 때만)
      if (!hasEmbeddings(this.index.values()) || this.index.size === 0) {
        try {
          await this.client.getEmbedding("test");
          this.useEmbeddings = true;
        } catch (error) {
          console.error("임베딩 모델 사용 불가, 키워드 검색으로 전환:", error);
          this.useEmbeddings = false;
          new Notice(t.indexEmbeddingUnavailable);
        }
      }

      // 다시 해도 실패하면(할당량 소진 등) 이번 실행에서는 더 기다리지 않는다.
      // 남은 노트는 미완료로 표시되어 다음 색인이 이어 받는다.
      let shouldRetry = true;
      let isCancelled = false;
      for (const file of filesToIndex) {
        if (this.isCancelRequested) {
          isCancelled = true;
          break;
        }
        try {
          const content = await this.readIndexContent(file);
          if (!content.trim()) {
            // 비워진 노트의 기존 엔트리를 제거한다(이전 본문이 계속 검색되는 것을 방지).
            this.index.delete(file.path);
            skippedEmpty++;
            const currentProgress = processed + failures.length + skippedEmpty;
            maxReportedProgress = Math.max(maxReportedProgress, currentProgress);
            onProgress?.(maxReportedProgress, totalFiles);
            continue;
          }
          // indexFile 내부의 lastModified 체크를 우회하기 위해 직접 인덱싱
          await this.forceIndexFile(file);
          if (shouldRetry) shouldRetry = await this.retryFailedChunks(file);
          processed++;
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          failures.push({ path: file.path, reason });
          console.error(`인덱싱 실패: ${file.path}`, error);
        }
        const currentProgress = processed + failures.length + skippedEmpty;
        maxReportedProgress = Math.max(maxReportedProgress, currentProgress);
        onProgress?.(maxReportedProgress, totalFiles);

        // 임베딩 사용 시 API 속도 제한 방지
        if (this.useEmbeddings) await sleep(200);
      }

      // 임베딩이 하나도 생성되지 않은 엔트리 수를 집계해 사용자에게 알린다.
      // buildEntry가 needsReindex를 세우므로 다음 인덱싱에서 자동 재시도되지만,
      // 조용히 넘어가면 사용자는 검색 누락을 알 수 없다.
      let incompleteCount = 0;
      for (const entry of this.index.values()) {
        if (entry.needsReindex) incompleteCount++;
      }

      // 인덱싱 완료 후에는 대기열 처리를 위해 플래그를 먼저 내려야 한다
      // (processPendingFiles가 indexFile을 호출하며, 플래그가 켜져 있으면 다시 큐잉된다).
      this.indexing = false;

      // 인덱싱 중 큐잉된 파일들을 순차 처리
      await this.processPendingFiles();

      const counts = [t.indexCountProcessed(processed)];
      if (upToDate > 0) counts.push(t.indexCountUpToDate(upToDate));
      if (skippedEmpty > 0) counts.push(t.indexCountEmpty(skippedEmpty));
      if (removedPaths.length > 0) counts.push(t.indexCountRemoved(removedPaths.length));
      if (failures.length > 0) counts.push(t.indexCountFailed(failures.length));
      if (incompleteCount > 0) counts.push(t.indexCountIncomplete(incompleteCount));
      const summary = counts.join(", ");
      notify(isCancelled ? t.indexStopped(summary) : t.indexDone(summary));

      return { processed, skipped: upToDate + skippedEmpty, errors: failures, isCancelled };
    }

    /**
     * 조각 임베딩이 일부 실패한 노트(속도 제한 등)를 잠시 뒤 한 번 더 색인한다.
     * 조각 오류는 buildEntry 안에서 삼키므로 예외로는 알 수 없다. 다시 색인할 때 이미 받은
     * 조각의 벡터는 다시 쓰므로, 실패한 조각만 다시 보낸다.
     *
     * @returns 다시 시도했는데도 미완료로 남았으면 false
     */
    private async retryFailedChunks(file: TFile): Promise<boolean> {
      if (!this.useEmbeddings || !this.index.get(file.path)?.needsReindex) return true;
      await sleep(CHUNK_RETRY_DELAY_MS);
      await this.forceIndexFile(file);
      return !this.index.get(file.path)?.needsReindex;
    }

    // lastModified 체크 없이 강제 인덱싱
    private async forceIndexFile(file: TFile): Promise<void> {
      if (
        !isIndexableTextExtension(fileExtension(file)) ||
        this.isExcludedPath(file.path)
      ) {
        this.index.delete(file.path);
        return;
      }
      // 본문을 읽기 전에 mtime과 삭제 세대를 캡처한다(indexFile과 같은 이유 — 세대를
      // 첫 await 뒤에 잡으면 cachedRead 도중 삭제된 노트를 되살린다).
      const path = file.path;
      const readMtime = file.stat.mtime;
      const generation = this.currentGeneration(path);
      const content = await this.readIndexContent(file);
      // 내용이 비워진 노트는 인덱스에서 제거한다. 그냥 반환하면 이전 본문과 임베딩이
      // 계속 검색되어, 사용자가 지운 내용이 LLM에 노출된다.
      if (!content.trim()) {
        this.index.delete(path);
        return;
      }
      // 청크 + 메타데이터를 포함한 Index_Entry를 생성하여 교체(재인덱싱 시 전체 교체, Req 1.4)
      const entry = await buildEntry(this.entryContext(file), file, content, readMtime);
      // 임베딩 도중 삭제·이동됐으면 기록하지 않는다(삭제 노트 부활 방지).
      if (file.path !== path) return;
      this.commitEntry(path, entry, generation);
    }

  /** buildEntry 에 넘길 상태. 임베딩 여부·클라이언트는 조각마다 다시 읽도록 함수로 넘긴다. */
  private entryContext(file: TFile): EntryBuildContext {
    return {
      metadataSource: this.metadataSource,
      chunkConfig: this.chunkConfig,
      previous: this.index.get(file.path),
      shouldEmbed: () => this.useEmbeddings,
      getEmbedding: (text) => this.client.getEmbedding(text),
    };
  }

  /**
   * 볼트 색인을 시작하기 전에 보여 줄 작업량. 노트를 읽어 색인과 같은 규칙으로 조각을 나눠 센다.
   * 읽지 못한 노트는 어림에서만 뺀다 — 노트 하나 때문에 볼트 색인이 막히면 안 된다.
   */
  async estimateIndexWork(files: readonly TFile[]): Promise<IndexEstimate> {
    let requests = 0;
    let tokens = 0;
    for (const file of files) {
      let content: string;
      try {
        content = await this.readIndexContent(file);
      } catch (error) {
        console.error(`색인 작업량 어림: ${file.path} 를 읽지 못했습니다`, error);
        continue;
      }
      // 빈 노트는 색인하지 않는다(runIndexVault 와 같다).
      if (!content.trim()) continue;
      for (const { text } of splitIntoChunkSlices(indexBody(file, content, this.metadataSource), this.chunkConfig)) {
        requests++;
        // 한글·한자·가나는 글자마다 한 토큰이다. 글자 수를 2.5로 나누면 한글 볼트의 비용을 2.5배 적게 보인다.
        tokens += estimateTextTokens(text);
      }
    }
    return { notes: files.length, requests, tokens };
  }

  /** 파일 형식별로 영구 인덱스에 넣을 텍스트를 읽고 정규화한다. */
  private async readIndexContent(file: TFile): Promise<string> {
    const content = await this.app.vault.cachedRead(file);
    return fileExtension(file) === "html" ? htmlToText(content) : content;
  }

  // 인덱싱 중 큐잉된 대기 파일들을 순차 처리
  private async processPendingFiles(): Promise<void> {
    if (this.pendingFiles.size === 0) return;

    const paths = Array.from(this.pendingFiles);
    this.pendingFiles.clear();

    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) {
        try {
          await this.indexFile(file);
        } catch (error) {
          console.error(`대기열 파일 인덱싱 실패: ${path}`, error);
        }
      }
    }
  }

  /**
   * 노트의 **그래프 메타데이터만** 갱신한다(아웃링크·백링크·태그·프론트매터).
   *
   * 왜 indexFile이 아닌가: `indexFile`은 `lastModified >= mtime`이면 즉시 반환한다.
   * A에 `[[B]]`를 추가하면 B의 mtime은 바뀌지 않으므로 B의 `backlinks`가 영구히 낡는다 —
   * B에서 시작한 그래프 순회와 고아·스텁 판정이 새 링크를 계속 못 본다.
   *
   * 그리고 B의 **본문은 바뀌지 않았다**. 재임베딩은 순수한 낭비(API 비용 + 시간)이므로
   * 청크와 임베딩은 그대로 두고 링크 정보만 다시 뽑는다.
   *
   * 인덱스에 없는 노트는 아무것도 하지 않는다 — 임베딩 없는 반쪽 엔트리를 만들면
   * 검색에서 비교 불가 후보로 섞인다. 그 경우는 호출부가 indexFile을 쓰면 된다.
   *
   * ponytail: 옵시디언의 링크 해석(resolvedLinks)은 파일 쓰기 직후 한 틱 늦을 수 있다.
   * 그러면 이번 갱신이 직전 상태를 읽고, 다음 증분 인덱싱에서 수렴한다. 이벤트를 기다리는
   * 장치는 값을 못 할 만큼 복잡하다.
   */
  refreshGraphMetadata(path: string): void {
    const existing = this.index.get(path);
    if (!existing || !this.metadataSource) return;

    const metadata = extractMetadata(path, this.metadataSource);

    // 태그가 바뀌었으면 searchText도 낡는다(태그가 그 안에 들어 있다). 여기서 다시 만들 수는
    // 없다 — searchText는 프론트매터를 포함한 **원문**으로 만들어지고 인덱스에는 그 원문이
    // 없다. 대신 재색인 대상으로 표시해 다음 인덱싱이 제대로 다시 만들게 한다. 그러지 않으면
    // 지운 태그로 키워드 검색이 계속 그 노트를 반환한다.
    const tagsChanged =
      metadata.tags.length !== (existing.tags?.length ?? 0) ||
      metadata.tags.some((tag, i) => tag !== existing.tags?.[i]);

    this.index.set(path, {
      ...existing,
      outlinks: metadata.outlinks,
      backlinks: metadata.backlinks,
      tags: metadata.tags,
      frontmatter: metadata.frontmatter,
      ...(tagsChanged ? { needsReindex: true } : {}),
    });
  }

  // 단일 파일 인덱싱
  // 전체 인덱싱 중이면 대기열에 추가 후 즉시 리턴
  async indexFile(file: TFile): Promise<void> {
    if (
      !isIndexableTextExtension(fileExtension(file)) ||
      this.isExcludedPath(file.path)
    ) {
      this.index.delete(file.path);
      return;
    }
    if (this.indexing) {
      this.pendingFiles.add(file.path);
      return;
    }

    const path = file.path;
    const existing = this.index.get(path);
    // needsReindex 엔트리는 mtime과 무관하게 항상 갱신 대상이다(임베딩 미완료/무효).
    if (existing && !existing.needsReindex && existing.lastModified >= file.stat.mtime) {
      return;
    }

    // 본문을 읽기 전에 mtime과 삭제 세대를 캡처한다.
    // - mtime: 임베딩 완료 후 읽으면 TOCTOU 발생
    // - 세대: **첫 await 전에** 잡아야 한다. cachedRead 도중 삭제되면 이미 증가한 값을
    //   잡게 되고, commitEntry가 정상 작업으로 판단해 삭제된 노트를 되살린다.
    const readMtime = file.stat.mtime;
    const generation = this.currentGeneration(path);
    const content = await this.readIndexContent(file);
    // 내용이 비워진 노트는 인덱스에서 제거한다(이전 본문이 계속 검색되는 것을 방지).
    if (!content.trim()) {
      this.index.delete(path);
      return;
    }

    // 청크 + 메타데이터를 포함한 Index_Entry를 생성하여 교체(재인덱싱 시 전체 교체, Req 1.4)
    const entry = await buildEntry(this.entryContext(file), file, content, readMtime);
    // 임베딩 도중 삭제·이동됐으면 기록하지 않는다(삭제 노트 부활 방지).
    if (file.path !== path) return;
    this.commitEntry(path, entry, generation);
  }

  /**
   * 이름 변경·이동: 항목을 새 경로로 옮기고 다시 색인할 대상으로 표시한다.
   * 구 경로를 남기면 존재하지 않는 노트가 검색에 나온다. 지우고 새로 색인하면 내용이 같아도
   * 모든 조각을 다시 임베딩한다(폴더 정리 한 번에 노트 수만큼 비용이 다시 나간다).
   * 옮겨 두면 다음 색인이 같은 텍스트의 벡터를 다시 쓰고 제목·링크·검색어만 새로 만든다.
   */
  moveEntry(oldPath: string, newPath: string): void {
    const entry = this.index.get(oldPath);
    this.removeFile(oldPath);
    if (entry) this.index.set(newPath, { ...entry, path: newPath, needsReindex: true });
  }

  /**
   * 색인하지 않는 경로: 대시보드 항목과 플러그인이 만든 목록·기록 파일.
   * 다른 노트를 투영·나열하기만 해서, 검색에 걸리면 실제 근거 대신 인용된다.
   */
  private isExcludedPath(path: string): boolean {
    return isDashboardItemPath(path) || isGeneratedListFile(path, this.wikiFolder);
  }

  removeFile(path: string): void {
    this.index.delete(path);
    // 진행 중인 인덱싱 작업이 완료 후 이 경로를 다시 써넣지 못하게 표시한다.
    // buildEntry(임베딩 호출 포함)는 수 초가 걸리므로, 그 사이 삭제·이동된 노트가
    // 완료 시점의 index.set으로 부활해 민감 내용이 검색에 남을 수 있다.
    this.removalGeneration.set(path, (this.removalGeneration.get(path) ?? 0) + 1);
    // 대기열에 남은 예약도 취소한다(삭제된 파일을 다시 인덱싱할 이유가 없다).
    this.pendingFiles.delete(path);
  }

  /**
   * buildEntry 완료 후 인덱스에 기록한다. 작업 중 해당 경로가 삭제·이동됐으면
   * 기록을 취소해 삭제된 노트가 부활하지 않게 한다.
   */
  private commitEntry(path: string, entry: VaultIndexEntry, generation: number): void {
    // 작업이 시작된 뒤 삭제가 있었으면 기록하지 않는다. 그 이전 삭제(같은 경로로 복원된
    // 경우)는 이 작업과 무관하므로 기록해야 한다.
    if ((this.removalGeneration.get(path) ?? 0) !== generation) return;
    this.index.set(path, entry);
  }

  /** 현재 삭제 세대. buildEntry를 시작하기 **전에** 읽어야 한다. */
  private currentGeneration(path: string): number {
    return this.removalGeneration.get(path) ?? 0;
  }

  /**
   * 인덱싱된 모든 항목을 읽기 전용 스냅샷 배열로 반환한다 (Req 9.6).
   *
   * `emerge` 등 전체 인덱스 항목 열거가 필요한 능동 기능이 `search` 대신 사용한다.
   * 내부 `Map`을 직접 노출하지 않도록 `Array.from(values())`로 얕은 복사한 스냅샷을
   * 돌려주며, 기존 `search`/직렬화/인덱싱 동작에는 영향을 주지 않는다(무회귀).
   */
  getEntries(): VaultIndexEntry[] {
    return Array.from(this.index.values());
  }

  /**
   * Graph_RAG_Search 진입점 (task 8.4). 파이프라인은 index-search.ts 의 searchIndex 에 있다.
   *
   * ⚠️ 반환 타입이 기존 search()에서 GraphRagResult로 변경됨(API 시그니처 변경).
   *    유일 호출처 obsidian-tools.ts는 task 9.1에서 동시 갱신된다.
   *
   * @param query 검색 쿼리
   * @param limit 결과 개수 상한 (기본 10, 1~100). 범위 밖이면 오류 throw (Req 6.7)
   */
  async search(query: string, limit = 10, filter: SearchFilter = {}): Promise<GraphRagResult> {
    return searchIndex(
      {
        index: this.index,
        client: this.client,
        locale: this.locale,
        useEmbeddings: this.useEmbeddings,
        staleIndex: this.staleIndex,
        traversalDepth: () => this.traversalDepth,
      },
      query,
      limit,
      filter
    );
  }

  /** 인덱스를 직렬화한다 (Req 8.1). 저장 형식은 index-serialization.ts 의 serializeIndex 에 있다. */
  serialize(): string {
    return serializeIndex(this.index, this.embeddingSignature);
  }

  /**
   * 현재 인덱스가 사용하는 임베딩 시그니처를 설정한다(main.ts가 설정에서 주입).
   * 저장 시 함께 기록되고, 로드 시 비교 대상이 된다.
   *
   * 런타임에 시그니처가 바뀌면(사용자가 설정에서 임베딩 모델·백엔드를 변경) 기존
   * 벡터는 즉시 무효가 된다. 차원이 같은 다른 모델이면 검색이 오류 없이 무의미한
   * 유사도를 계산하므로, 여기서 곧바로 벡터를 폐기해야 한다. 재시작을 기다리면
   * 그 사이 검색이 오염되고, 다음 저장이 새 시그니처로 기록되어 감지 기회도 사라진다.
   */
  setEmbeddingSignature(signature: string): void {
    const previous = this.embeddingSignature;
    this.embeddingSignature = signature;

    // 최초 주입(previous=null)이나 동일 값이면 아무것도 하지 않는다.
    if (previous === null || previous === signature) return;
    // 인덱스가 비어 있으면 폐기할 것이 없다.
    if (this.index.size === 0) return;

    this.invalidateEmbeddings(
      `임베딩 구성이 변경되었습니다 (이전=${previous}, 현재=${signature}). 재인덱싱이 필요합니다.`
    );
  }

  /**
   * 인덱스의 모든 임베딩 벡터를 폐기하고 재인덱싱 대상으로 표시한다.
   * 본문·메타데이터는 보존하므로 키워드 검색은 계속 동작한다.
   */
  private invalidateEmbeddings(reason: string): void {
    this.staleIndex = true;
    for (const entry of this.index.values()) {
      entry.embedding = [];
      for (const chunk of entry.chunks ?? []) {
        chunk.embedding = [];
        chunk.embedFailed = true;
      }
      // 재인덱싱 대상으로 표시한다. lastModified(실제 수정 시각)는 보존해야 하며,
      // 0으로 덮으면 최근 노트 선별(emerge) 등이 이 노트를 영구 과거로 취급한다.
      entry.needsReindex = true;
    }
    this.index.markChanged();
    // 임베딩이 0개가 되었으므로 검색은 키워드 폴백으로 흐른다.
    this.useEmbeddings = false;
    console.error(reason);
  }

  /**
   * 로드한 인덱스의 임베딩 구성이 현재 설정과 다른지 여부.
   * true면 기존 벡터를 신뢰할 수 없어 재인덱싱이 필요하다.
   */
  get hasStaleEmbeddings(): boolean {
    return this.staleIndex;
  }

  /**
   * 로드한 인덱스의 임베딩 구성을 현재 설정과 비교해 무효 여부를 판정한다.
   *
   * 시그니처가 다르면 임베딩 모델(또는 백엔드)이 바뀐 것이므로 기존 벡터는 새 쿼리와
   * 비교할 수 없다. 이 경우 벡터를 모두 폐기해 검색이 키워드 폴백으로 흐르게 한다.
   * 벡터를 남겨 두면 차원이 같은 다른 모델일 때 무의미한 유사도가 계산된다.
   */
  private reconcileEmbeddingSignature(loaded: SerializedIndex): void {
    const current = this.embeddingSignature;
    // 현재 시그니처를 모르면(주입 전) 판정을 보류한다.
    if (current === null) return;

    const stored = loaded.embeddingSignature;
    // 구버전 인덱스는 시그니처가 없다. 차원 정보도 없으므로 판정하지 않고 그대로 쓴다
    // (검색 시점의 차원 비교가 최종 안전망이다).
    if (stored === undefined) return;

    if (stored === current) {
      this.staleIndex = false;
      return;
    }

    // 시그니처 불일치: 벡터를 폐기해 키워드 검색으로 폴백시키고 재인덱싱을 유도한다.
    this.invalidateEmbeddings(
      `인덱스 임베딩 구성이 변경되었습니다 (저장=${stored}, 현재=${current}). 재인덱싱이 필요합니다.`
    );
  }

  /**
   * 직렬화된 인덱스를 역직렬화하여 인메모리 인덱스를 갱신한다. 형식별 처리 규칙은
   * index-serialization.ts 의 parseSerializedIndex 에 있다.
   *
   * 파싱 실패 시 비파괴를 보장하기 위해 먼저 파싱을 수행하고, 파싱이 성공한 뒤에만
   * 기존 인덱스를 비우고 새 항목으로 채운다.
   *
   * @returns 데이터를 적용했으면 true. false 면 호출자는 이 파일을 덮어쓰면 안 된다
   */
  deserialize(data: string): boolean {
    const parsed = parseSerializedIndex(data);
    if (parsed === null) return false;

    // 파싱 성공 이후에만 기존 인덱스를 교체한다 (Req 8.6)
    this.index.clear();
    for (const entry of parsed.entries) {
      if (!this.isExcludedPath(entry.path)) this.index.set(entry.path, entry);
    }

    // 임베딩 구성 변경 감지: 시그니처가 다르면 기존 벡터를 폐기해 무의미한 유사도가
    // 계산되지 않게 하고, 재인덱싱 필요 상태를 기록한다.
    if (parsed.loaded !== undefined) {
      this.reconcileEmbeddingSignature(parsed.loaded);
    }

    this.useEmbeddings = hasEmbeddings(this.index.values());
    return true;
  }

  get size(): number {
    return this.index.size;
  }

  /** 항목이 바뀐 횟수. 저장한 시점의 값과 같으면 저장할 것이 없다. */
  get changeCount(): number {
    return this.index.changes;
  }

  get isIndexing(): boolean {
    return this.indexing;
  }
}
