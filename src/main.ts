import {
  Notice,
  Plugin,
  TFile,
  addIcon,
  setIcon,
  getAllTags,
  normalizePath,
  MarkdownView,
  TFolder,
  Platform,
} from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { VaultIndexer } from "./vault-indexer";
import type { App } from "obsidian";
import type { MetadataSource } from "./graph-rag/graph-extractor";
import { stripFrontmatterFromContent } from "./graph-rag/graph-extractor";
import { parseNoteLinks } from "./second-brain/wiki-link";
import { ToolExecutor } from "./obsidian-tools";
import { ChatView, VIEW_TYPE } from "./chat-view";
import { GeminiSettingTab } from "./settings-tab";
import type { McpManager } from "./mcp-client";
import { DEFAULT_SETTINGS, filterStaleCredentials, normalizeSecondBrainSettings, type GeminiAssistantSettings, type IAiClient, type ChatMessage, type ChatSession, type IndexResult } from "./types";
import { BRANDING, updateBranding, getBranding } from "./branding";
import {
  createSerialWriter,
  loadSessionsWithRecovery,
  saveSessionsWithBackup,
  type FileAdapter,
} from "./session-recovery";
import { loadIndexFile, saveIndexFile, type IndexLoadResult } from "./index-persistence";
import {
  decryptSettings,
  stripSensitiveFields,
  loadCredentialsFromLocal,
  SENSITIVE_FIELDS,
  LEGACY_SENSITIVE_FIELDS,
  migrateCredentialsFile,
  isEncrypted,
} from "./safe-storage";
import { importLegacySecrets, resolveSecrets } from "./secrets";
import { createAiClient } from "./ai-client-factory";
import { upsertSession } from "./chat-sessions";
import { dropRemovedSettings, enableToolConfirmationOnce } from "./settings-migration";
import { planMigrations, isPluginFolderTask } from "./migration";
import {
  activeChatModelId,
  clampEffort,
  embeddingSignature,
  legacyTemperatureToEffort,
} from "./provider-utils";
import { LEGACY_DEFAULT_SYSTEM_PROMPTS } from "./system-prompt";
import { SecondBrainScheduler, type SecondBrainContext } from "./second-brain/scheduler";
import {
  collectGaps,
  buildGapReport,
  writeGapReport,
  GAP_REPORT_FILE,
  findOrphanNotes,
  findStubNotes,
} from "./second-brain/knowledge-gaps";
import {
  selectReviewQueue,
  normalizeAccessLog,
  recordAccess,
  forgetPath,
  hasPath,
} from "./second-brain/review-queue";
import { ensureWikiFolders } from "./second-brain/wiki-structure";
import { processIfChanged } from "./second-brain/vault-write";
import { SecondBrainInputModal } from "./modals/second-brain-modals";
import { ReconcileReviewModal } from "./modals/reconcile-review-modal";
import { LinkSuggestionModal } from "./modals/link-suggestion-modal";
import { CanonicalizeModal } from "./modals/canonicalize-modal";
import { DecisionReviewModal } from "./modals/decision-review-modal";
import { TriageReviewModal } from "./modals/triage-review-modal";
import {
  buildTriagePrompt,
  parseTriageReport,
  sanitizeTag,
  resolveTargetPath,
  MAX_TRIAGE_NOTES,
} from "./second-brain/inbox-triage";
import {
  buildDecisionPrompt,
  parseDecisionReport,
  parseLedgerDetailed,
  mergeLedger,
  formatLedger,
  DECISION_BLOCK_KEY,
  DECISION_LEDGER_FILE,
} from "./second-brain/decisions";
import {
  findDuplicateClusters,
  buildCanonicalBlock,
  mergeAliases,
  normalizeAliases,
  CANONICAL_BLOCK_KEY,
} from "./second-brain/canonicalize";
import {
  suggestLinks,
  mergeRelatedLinksBlock,
  parseRelatedLinksBlock,
  groupBySource,
  RELATED_LINKS_BLOCK_KEY,
} from "./second-brain/link-suggestions";
import { upsertGeneratedBlock, getGeneratedBlock } from "./second-brain/sentinel-blocks";
import { ProgressNotice } from "./progress-notice";
import { isAbortError } from "./abort-utils";
import { VIEW_I18N } from "./chat-view-i18n";
import { noticeI18n } from "./notice-i18n";
import { toolI18n } from "./tool-result-i18n";
import { runReconcileDetailed, applyReconciliations } from "./second-brain/reconcile";
import { isIndexableTextExtension } from "./file-extension-utils";
import {
  refreshAllSynthesisProvenance,
  refreshSynthesisProvenanceForSource,
} from "./second-brain/synthesis-provenance";
import { refreshBasesDashboard } from "./second-brain/bases-dashboard";
import { buildDateStr } from "./date-utils";
import { ReviewQueueModal } from "./modals/review-queue-modal";
import { KeyedTaskQueue } from "./keyed-task-queue";
import { AiChangeLedger } from "./ai-change-ledger";
import {
  AiChangeLedgerModal,
  aiChangeLabels,
  askSkipConflict,
  undoLastAiChange,
} from "./modals/ai-change-ledger-modal";

/** 파일 변경 → 인덱스 갱신 디바운스 지연(ms). 연속 편집 중 중복 임베딩을 막는다. */
const INDEX_DEBOUNCE_MS = 2000;
/** 서로 다른 파일의 증분 인덱싱 동시 실행 수. 같은 파일은 큐가 직렬화한다. */
const INDEX_CONCURRENCY = 2;

/**
 * Second Brain 자동 스케줄러의 주기 검사 간격(ms).
 *
 * 실제 실행 주기는 설정(schedulerIntervalHours, 기본 24시간)이 정한다. 이 값은 "그
 * 주기가 됐는지 얼마나 자주 확인하는가"이며, 확인 자체는 설정 비교 몇 번이라 싸다.
 * 30분이면 예정 시각에서 최대 30분 늦게 실행된다.
 */
/**
 * Inbox 검토에 넘길 노트 발췌의 최대 길이.
 *
 * 인덱서의 발췌 길이와 같게 둔다 — LLM이 보는 양이 경로에 따라 달라질 이유가 없다.
 */
const TRIAGE_EXCERPT_CHARS = 500;

/**
 * 텍스트에 든 위키링크가 **실제로 가리키는** 노트 경로.
 *
 * 생성된 블록이 다른 노트로 링크하면 그 노트의 백링크가 바뀐다. mtime은 그대로이므로
 * 인덱서가 스스로 알아채지 못해 대상을 명시적으로 넘겨야 한다.
 *
 * 링크 텍스트에 `.md`를 붙여 경로로 쓰면 안 된다. `[[Note]]`가 실제로는
 * `Folder/Note.md`를 가리킬 수 있고, 그러면 존재하지 않는 `Note.md`만 갱신해 실제 대상의
 * 백링크가 영구히 낡는다. 옵시디언의 해석기(getFirstLinkpathDest)에 맡긴다.
 *
 * @param sourcePath 링크가 적힌 노트. 상대 해석의 기준이다.
 */
function wikiLinkTargets(app: App, text: string, sourcePath: string): string[] {
  const out: string[] = [];
  // 위키링크와 마크다운 링크를 모두 모은다. 파일명에 `#`·`|`가 있는 대상은 마크다운
  // 링크로 기록되므로, 한 형태만 모으면 그 노트의 백링크가 갱신 대상에서 빠진다.
  for (const link of parseNoteLinks(text)) {
    const dest = app.metadataCache.getFirstLinkpathDest(link.target, sourcePath);
    if (dest) out.push(dest.path);
  }
  return out;
}

const SCHEDULER_TICK_MS = 30 * 60 * 1000;

/** 접근 이력 저장 디바운스 지연(ms). 노트를 열 때마다 디스크에 쓰지 않기 위함이다. */
const ACCESS_LOG_SAVE_DEBOUNCE_MS = 5000;

const INDEX_FILE = BRANDING.files.index;
const INDEX_BACKUP_FILE = BRANDING.files.indexBackup;
/** 볼트 색인 중 이만큼 처리할 때마다 중간 저장한다. 끊겨도 그때까지 낸 임베딩 비용이 남는다. */
const INDEX_CHECKPOINT_FILES = 100;
/** 사용자가 꼭 읽어야 하는 알림(저장 중단, 안전 설정 변경)의 표시 시간. */
const IMPORTANT_NOTICE_MS = 15000;
const CHAT_HISTORY_FILE = BRANDING.files.chatHistory;
const CHAT_SESSIONS_FILE = BRANDING.files.sessions;
const CHAT_SESSIONS_BACKUP_FILE = BRANDING.files.sessionsBackup;
const MCP_CONFIG_FILE = "mcp.json";

/**
 * 구 플러그인 ID 목록. pluginId가 agent-llms로 바뀌기 전의 값들이다.
 * 배열 순서가 우선순위다 — 같은 대상 파일에 둘 이상 후보로 걸리면 앞선 것을 택한다.
 * 최근 계보가 가장 최신 데이터를 갖고 있으므로 시간 역순으로 둔다.
 *
 * ai-assistant는 0.4.0에서 폐기했다. 커뮤니티 플러그인 레지스트리에
 * 같은 ID(qgrail/obsidian-ai-assistant)가 이미 등록돼 있어, 옵시디언 업데이터가
 * 이 플러그인 폴더를 그쪽 릴리스로 덮어써버렸다.
 */
const LEGACY_PLUGIN_IDS = ["ai-assistant", "bedrock-assistant", "assistant-kiro"] as const;
// 예전 키 저장소를 이 볼트의 비밀 저장소로 옮겼다는 표시. 볼트·기기별 로컬 저장소에 둔다.
const LEGACY_KEYS_IMPORTED = "agent-llms-legacy-keys-imported";

// 신규 사용자를 위한 기본 MCP 설정 템플릿 (웹서치 fetch/brave/exa).
// 설정 파일이 없을 때 편집창에 미리 채워주는 용도이며, 저장 전까지는 자동 연결되지 않는다.
// API 키가 필요한 서버는 "your api key" 플레이스홀더를 실제 키로 교체해야 한다.
//
// time 서버는 빼두었다. buildSystemPrompt가 매 요청마다 로컬 날짜·시각을 프롬프트에
// 실어주므로, 같은 정보를 위해 컨테이너를 띄우고 도구 호출 왕복을 더할 이유가 없다.
const DEFAULT_MCP_CONFIG = {
  mcpServers: {
    fetch: {
      command: "docker",
      args: ["run", "-i", "--rm", "mcp/fetch"],
    },
    "brave-search": {
      command: "docker",
      args: ["run", "-i", "--rm", "-e", "BRAVE_API_KEY", "docker.io/mcp/brave-search"],
      env: { BRAVE_API_KEY: "your api key" },
    },
    exa: {
      command: "docker",
      args: ["run", "-i", "--rm", "-e", "EXA_API_KEY", "mcp/exa"],
      env: { EXA_API_KEY: "your api key" },
    },
  },
};

/**
 * 비밀값을 변경 감지용 요약 문자열로 환산한다.
 * 길이 + 문자 합 기반 체크섬이라 평문을 보관하지 않으면서도, 같은 접두사로
 * 시작하는 다른 키로 교체된 경우를 구분할 수 있다(암호학적 용도 아님).
 */
function digestSecret(value: string): string {
  const s = value ?? "";
  if (!s) return "0";
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    // 위치를 곱해 순서가 다른 같은 문자 집합도 구분한다.
    sum = (sum + s.charCodeAt(i) * (i + 1)) % 0xffffffff;
  }
  return `${s.length}-${sum.toString(36)}`;
}

export default class GeminiAssistantPlugin extends Plugin {
  declare settings: GeminiAssistantSettings;
  aiClient!: IAiClient;
  indexer!: VaultIndexer;
  toolExecutor!: ToolExecutor;
  mcpManager: McpManager | null = null;
  aiChangeLedger!: AiChangeLedger;
  // Second Brain Layer 스케줄러 (수동 명령 + onLayoutReady 자동 트리거)
  secondBrainScheduler!: SecondBrainScheduler;
  // 인덱싱 진행률 표시용 상태바 아이템
  private statusBarItem!: HTMLElement;
  // 리본 아이콘 엘리먼트 참조 (브랜딩 전환 시 갱신용)
  private ribbonIconEl!: HTMLElement;
  // modify 이벤트 파일별 디바운스 타이머
  private indexDebounceTimers = new Map<string, number>();
  // 서로 다른 파일은 2개까지 병렬 처리하고, 같은 경로는 오래된 작업이 뒤늦게 덮지 않게 직렬화한다.
  private indexQueue = new KeyedTaskQueue(INDEX_CONCURRENCY);
  // 접근 이력 저장 디바운스 타이머. 노트를 열 때마다 디스크에 쓰지 않기 위함이다.
  private accessLogSaveTimer: number | null = null;
  // 대화 히스토리 쓰기는 호출 순서를 보존한다. 늦게 끝난 과거 쓰기가 최신 상태를 덮지 못한다.
  private writeChatHistory = createSerialWriter((data: string) =>
    this.app.vault.adapter.write(CHAT_HISTORY_FILE, data)
  );
  private chatHistoryWritePending: Promise<void> = Promise.resolve();
  // 색인 파일을 읽기 전이거나 읽지 못했으면 저장하지 않는다. 남은 파일을 빈 색인으로 덮어쓰지 않게 한다.
  private isIndexSaveBlocked = true;
  // 마지막으로 읽거나 저장한 시점의 색인 변경 수. 같으면 다시 쓰지 않는다.
  private savedIndexChanges = 0;
  // 색인 쓰기는 한 번에 하나씩 한다. 겹치면 백업·원본 순서가 섞인다.
  private writeIndexSerially = createSerialWriter<void>(() => this.writeIndexIfChanged());
  // 마지막으로 관측한 계정 스코프(백엔드·인증·리전). 변경 시 모델 캐시를 비운다.
  private lastAccountScope = "";
  // 마이그레이션 복사 건수 누적 (두 단계 분리에 따라 집계용)
  private migratedFileCount = 0;

  async onload(): Promise<void> {
    // 구 플러그인 ID의 설정·자격증명 파일을 새 경로로 복사한다. loadSettings보다
    // 먼저 실행해야 자격증명 파일이 제자리에 있는 상태로 설정을 읽을 수 있다.
    await this.migrateSettingsFiles();

    await this.loadSettings();
    // 로드 시점 스코프를 기준선으로 기록한다(첫 저장에서 불필요한 캐시 무효화 방지).
    this.lastAccountScope = this.accountScopeKey();
    // 키체인에서 비밀을 고치거나 지우면 다시 읽는다. "changed"는 타입 선언에 없지만
    // Obsidian의 키체인 설정 탭이 쓰는 이벤트다. 오지 않아도 로드·비밀 선택 때는 다시 읽는다.
    this.registerEvent(
      this.app.secretStorage.on("changed", () => {
        this.refreshApiKeys();
        this.syncAccountScope();
      })
    );

    // 초기 브랜딩 설정 (로드된 설정의 aiBackend에 맞게 갱신)
    updateBranding(this.settings.aiBackend);

    // 커스텀 아이콘 등록 — 양쪽 백엔드 아이콘 모두 등록 (전환 시 즉시 사용 가능하도록)
    this.registerBrandingIcons();

    // AI 클라이언트 초기화 (팩토리 패턴으로 백엔드에 따라 적절한 클라이언트 생성)
    this.aiClient = createAiClient(this.settings);

    // 볼트 인덱서 초기화
    this.indexer = new VaultIndexer(this.app, this.aiClient);

    // 옵시디언 metadataCache를 감싸는 MetadataSource 어댑터를 주입 (그래프/태그/프론트매터 추출용)
    this.indexer.setMetadataSource(this.createMetadataSource());
    // 저장된 Graph RAG 검색 설정을 인덱서에 반영 (탐색 깊이/청크 크기/겹침)
    this.applySearchOptions();

    // AI 변경 원장은 동기화 대상 data.json과 분리해 플러그인 폴더에 보관한다.
    this.aiChangeLedger = new AiChangeLedger(
      this.app,
      `${this.app.vault.configDir}/plugins/${BRANDING.pluginId}/ai-change-ledger.json`
    );
    await this.aiChangeLedger.load();

    // 도구 실행기 초기화
    // Second Brain Layer 의존성 주입 (Req 11.6, 12.3):
    //  - getSecondBrain: this.settings.secondBrain 동일 참조를 반환(복사본 아님)하여
    //    스케줄러의 lastScheduledRun 갱신이 플러그인 설정에 반영되게 한다.
    //  - getAiClient: 백엔드 전환 시 recreateAiClient로 재할당되는 현재 클라이언트를 항상 반환.
    this.toolExecutor = new ToolExecutor(
      this.app,
      this.indexer,
      () => this.settings.templateFolder,
      () => this.settings.secondBrain,
      () => this.aiClient,
      () => this.settings.language,
      this.aiChangeLedger,
    );

    // Second Brain 스케줄러 초기화 (수동 명령 + onLayoutReady 자동 트리거)
    this.secondBrainScheduler = new SecondBrainScheduler();

    // MCP 매니저 초기화 및 타임아웃 설정 적용
    if (Platform.isDesktopApp) {
      // 모바일에는 Node.js가 없으므로 MCP 모듈의 평가 자체를 지연한다.
      const { McpManager } = await import("./mcp-client");
      this.mcpManager = new McpManager();
      this.mcpManager.setTimeout(this.settings.mcpTimeout);
      this.mcpManager.setLocale(this.settings.language);
    }

    // 사이드바 뷰 등록 (MCP 로드보다 먼저 등록해야 레이아웃 복원 시 뷰가 준비됨)
    this.registerView(VIEW_TYPE, (leaf) => new ChatView(leaf, this));

    // MCP 연결 및 인덱스 로드는 플러그인 로딩을 블로킹하지 않도록 백그라운드 처리
    this.loadMcpConfig().then(() => {
      // MCP 연결 완료 후 채팅 뷰의 인디케이터 갱신
      const refreshMcpIndicator = () => {
        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
        for (const leaf of leaves) {
          if (leaf.view instanceof ChatView) leaf.view.updateMcpIndicator();
        }
      };
      refreshMcpIndicator();
      // 레이아웃이 아직 준비 안 됐을 수 있으므로 준비 후에도 한 번 더 갱신
      this.app.workspace.onLayoutReady(() => refreshMcpIndicator());
    }).catch((e) => console.error("MCP 설정 로드 실패:", e));

    // 볼트 데이터 마이그레이션(2단계) → 인덱스 로드 → Second Brain 스케줄러 (Req 11.1).
    //
    // 인덱스 파일 복사가 loadIndex보다 먼저 완료돼야 복사본을 읽을 수 있다.
    // 두 작업을 각각 별도 onLayoutReady 콜백으로 등록하면, 인덱스 로드가 첫 await에서
    // 중단된 사이 스케줄러가 시작되어 "빈 인덱스"로 카탈로그를 덮어쓴다. 반드시
    // 로드 완료를 기다린 뒤 실행해야 한다.
    //
    // maybeRun 내부에서 enabled·schedulerEnabled·트리거 주기를 모두 검사하므로
    // 여기서는 무조건 호출해도 옵트인 격리가 보장된다(비활성 시 아무 동작 없음).
    this.app.workspace.onLayoutReady(() => {
      void (async () => {
        try {
          await this.migrateVaultDataFiles();
        } catch (e) {
          console.error("볼트 데이터 마이그레이션 실패:", e);
        }
        try {
          await this.loadIndex();
        } catch (e) {
          console.error("인덱스 로드 실패:", e);
        }
        try {
          await this.secondBrainScheduler.maybeRun(
            this.buildSecondBrainContext(),
            Date.now()
          );
        } catch (e) {
          console.error("Second Brain 스케줄러 시작 실패:", e);
        }
      })();
    });

    // 색인은 앱을 떠날 때와 종료 직전에 저장한다. onunload 는 옵시디언이 기다리지 않고,
    // 모바일은 백그라운드에서 타이머가 멈춘 채 종료 이벤트 없이 꺼질 수 있다.
    // 편집할 때마다 쓰지는 않는다 — 수십 MB 파일이라 동기화 트래픽이 커진다.
    this.registerEvent(this.app.workspace.on("quit", (tasks) => tasks.add(() => this.saveIndex())));
    const doc = activeDocument;
    this.registerDomEvent(doc, "visibilitychange", () => {
      if (doc.visibilityState === "hidden") void this.saveIndex();
    });

    // 주기 tick — 시작 시 한 번만 검사하면 옵시디언을 며칠 열어두는 사용 패턴에서
    // 자동 스케줄러가 거의 돌지 않는다. maybeRun이 활성 여부·주기·실패 냉각을 모두
    // 검사하므로 tick은 대부분 즉시 반환한다.
    //
    // registerInterval에 넘기면 플러그인 unload 시 옵시디언이 정리한다.
    this.registerInterval(
      window.setInterval(() => {
        void (async () => {
          try {
            await this.secondBrainScheduler.maybeRun(
              this.buildSecondBrainContext(),
              Date.now()
            );
          } catch (e) {
            console.error("Second Brain 스케줄러 주기 실행 실패:", e);
          }
        })();
      }, SCHEDULER_TICK_MS)
    );

    // 리본 아이콘 추가
    this.ribbonIconEl = this.addRibbonIcon(BRANDING.icon.id, BRANDING.displayName, () => {
      void this.activateView();
    });

    // 설정 탭 추가
    this.addSettingTab(new GeminiSettingTab(this.app, this));

    // 인덱싱 진행률 표시용 상태바 아이템 등록
    this.statusBarItem = this.addStatusBarItem();

    // 커맨드 등록
    // 명령 이름은 등록 시점에 한 번만 읽힌다(옵시디언이 팔레트를 캐시한다). 언어를 바꾼
    // 뒤에는 앱을 다시 열어야 바뀐 이름이 보인다 — 설정 탭 레이블과 달리 재렌더가 없다.
    const n = noticeI18n(this.settings.language);

    this.addCommand({
      id: "open-assistant",
      name: n.cmdOpenAssistant,
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: "index-vault",
      name: n.cmdIndexVault,
      callback: async () => {
        // 상태바에 인덱싱 진행률 표시
        const t = noticeI18n(this.settings.language);
        this.statusBarItem.setText(t.statusIndexing(0));
        await this.runVaultIndex((current, total) => {
          const percent = Math.round((current / total) * 100);
          this.statusBarItem.setText(t.statusIndexing(percent));
        });
        // 완료 표시 후 3초 뒤 텍스트 제거
        this.statusBarItem.setText(t.statusIndexDone);
        window.setTimeout(() => {
          this.statusBarItem.setText("");
        }, 3000);
      },
    });

    const changeLabels = aiChangeLabels(this.settings.language);
    this.addCommand({
      id: "open-ai-change-ledger",
      name: changeLabels.viewCommand,
      callback: () =>
        new AiChangeLedgerModal(
          this.app,
          this.settings.language,
          this.aiChangeLedger.list()
        ).open(),
    });

    this.addCommand({
      id: "undo-last-ai-change",
      name: changeLabels.undoCommand,
      callback: () =>
        undoLastAiChange(
          this.aiChangeLedger,
          aiChangeLabels(this.settings.language),
          (record) => askSkipConflict(this.app, this.settings.language, record),
          (message) => new Notice(message)
        ),
    });

    // ============================================
    // Second Brain Layer 명령 등록 (Req 12.3)
    // ============================================
    // 모든 능동 동작을 명령 팔레트에 등록한다. 각 명령은 입력이 필요하면 모달로 수집한 뒤,
    // 채팅 도구와 동일한 핸들러(ToolExecutor.execute / 스케줄러)를 호출한다(DRY).
    // 옵트인 격리: enabled=false면 핸들러(execute)·스케줄러가 내부에서 쓰기를 거부한다.
    this.registerSecondBrainCommands();

    // 파일 변경 감지 → 인덱스 자동 업데이트 (파일별 2초 디바운스)
    // indexVault 진행 중이면 indexer가 내부 대기열(pendingFiles)로 큐잉하므로
    // 여기서 걸러내지 않는다. 걸러내면 인덱싱 중 편집이 영구 유실된다.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && isIndexableTextExtension(file.extension)) {
          this.scheduleIndex(file);
        }
      })
    );

    // 신규 생성 노트도 인덱싱한다. create 이벤트가 없으면 플러그인이 만든 노트
    // (create_note/웹클리퍼)가 전체 재인덱싱까지 검색되지 않는다.
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && isIndexableTextExtension(file.extension)) {
          this.scheduleIndex(file);
        }
      })
    );

    // 이름 변경/이동: 색인 항목을 새 경로로 옮기고 다시 색인한다.
    // 구 경로를 남기면 존재하지 않는 노트가 검색 결과에 영구 잔존한다. 옮긴 항목의 벡터는
    // 다시 쓰므로 내용이 같으면 다시 임베딩하지 않는다.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile)) return;
        // 구 경로에 예약된 인덱싱 타이머는 무의미하므로 취소한다.
        const pending = this.indexDebounceTimers.get(oldPath);
        if (pending) {
          window.clearTimeout(pending);
          this.indexDebounceTimers.delete(oldPath);
        }
        if (isIndexableTextExtension(file.extension)) {
          this.indexer.moveEntry(oldPath, file.path);
          this.scheduleIndex(file);
        } else {
          this.indexer.removeFile(oldPath);
        }
        this.forgetNoteAccess(oldPath);
        void this.refreshSynthesisSource(oldPath);
      })
    );

    // 노트 열람 시각을 기록한다(복습 큐의 재노출 점수 입력).
    // 노트에 메타데이터를 심지 않고 플러그인 설정에만 보관한다.
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.trackNoteAccess(file.path);
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile) {
          this.indexer.removeFile(file.path);
          this.forgetNoteAccess(file.path);
          void this.refreshSynthesisSource(file.path);
        }
      })
    );
  }

  /**
   * 노트 열람 시각을 접근 이력에 기록한다(복습 큐 입력).
   *
   * 열 때마다 saveSettings를 호출하면 디스크 쓰기가 과도하므로, 메모리에만 반영하고
   * 저장은 디바운스한다. 저장 전에 종료돼도 잃는 것은 마지막 몇 초의 열람 기록뿐이다.
   */
  private trackNoteAccess(path: string): void {
    // 옵트인 격리: Second Brain이 꺼져 있으면 이력을 모으지 않는다.
    if (!this.settings.secondBrain?.enabled) return;

    this.settings.secondBrain.accessLog = recordAccess(
      normalizeAccessLog(this.settings.secondBrain.accessLog),
      path,
      Date.now(),
    );

    if (this.accessLogSaveTimer) window.clearTimeout(this.accessLogSaveTimer);
    this.accessLogSaveTimer = window.setTimeout(() => {
      this.accessLogSaveTimer = null;
      void this.saveSettings().catch((e) => console.error("접근 이력 저장 실패:", e));
    }, ACCESS_LOG_SAVE_DEBOUNCE_MS);
  }

  /**
   * 삭제·이동된 노트를 접근 이력에서 제거한다.
   * 정리하지 않으면 사라진 노트가 영구 잔존해 저장 용량과 이력 상한을 잠식한다.
   */
  private forgetNoteAccess(path: string): void {
    const sb = this.settings.secondBrain;
    if (!sb) return;

    // 정리할 항목이 없으면 아무것도 하지 않는다. normalizeAccessLog는 항상 새
    // 객체를 반환하므로 참조 비교로는 변경 여부를 판정할 수 없다 — 삭제되는 모든
    // 파일마다 설정 저장이 예약되어 대량 삭제 시 디스크 쓰기가 폭증한다.
    if (!hasPath(sb.accessLog, path) && !hasPath(sb.reviewSurfaced, path)) return;

    sb.accessLog = forgetPath(normalizeAccessLog(sb.accessLog), path);
    sb.reviewSurfaced = forgetPath(normalizeAccessLog(sb.reviewSurfaced), path);
    if (this.accessLogSaveTimer) window.clearTimeout(this.accessLogSaveTimer);
    this.accessLogSaveTimer = window.setTimeout(() => {
      this.accessLogSaveTimer = null;
      void this.saveSettings().catch((e) => console.error("접근 이력 저장 실패:", e));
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
      void this.indexQueue
        .add(path, async () => {
          const current = this.app.vault.getAbstractFileByPath(path);
          if (current instanceof TFile) {
            await this.indexer.indexFile(current);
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
        this.app,
        this.indexer,
        path,
        this.settings.secondBrain.wikiFolder,
        this.settings.language,
      );
    } catch (error) {
      console.error(`종합 노트 출처 상태 갱신 실패: ${path}`, error);
    }
  }

  onunload(): void {
    // 디바운스 타이머 정리
    for (const timer of this.indexDebounceTimers.values()) {
      window.clearTimeout(timer);
    }
    this.indexDebounceTimers.clear();

    // 접근 이력 저장이 예약돼 있으면 예약을 취소하고 아래에서 지금 확정한다
    // (마지막 열람 기록 유실 방지).
    const settingsSavePending = this.accessLogSaveTimer !== null;
    if (this.accessLogSaveTimer) {
      window.clearTimeout(this.accessLogSaveTimer);
      this.accessLogSaveTimer = null;
    }

    this.mcpManager?.disconnectAll();

    void this.flushBeforeUnload(settingsSavePending);
  }

  /**
   * 언로드 시 확정해야 하는 비동기 정리.
   *
   * `onunload`는 동기 API라 옵시디언이 반환값을 기다리지 않는다. 그래서 await 하지 않고
   * 분리해 진행시킨다 — async onunload 로 두던 이전 구현도 실제로는 기다려지지 않았다.
   */
  private async flushBeforeUnload(shouldSaveSettings: boolean): Promise<void> {
    try {
      if (shouldSaveSettings) await this.saveSettings();
      await this.chatHistoryWritePending;

      // 진행 중인 인덱싱을 먼저 끝낸다. 기다리지 않고 저장하면 대기 중 변경분이
      // 반영되지 않은 인덱스가 디스크에 남고, 다음 로드는 그 저장본을 그대로 믿는다
      // (자동 전체 인덱싱이 없으므로 해당 변경은 사용자가 수동 재인덱싱할 때까지 누락된다).
      await this.indexQueue.onIdle();
      await this.saveIndex();
    } catch (error) {
      console.error("플러그인 언로드 정리 실패:", error);
    }
  }

  // 사이드바 뷰 활성화
  async activateView(): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];

    if (!leaf) {
      const newLeaf = workspace.getRightLeaf(false);
      if (newLeaf) {
        await newLeaf.setViewState({ type: VIEW_TYPE, active: true });
        leaf = newLeaf;
      }
    }

    if (leaf) {
      void workspace.revealLeaf(leaf);
    }
  }

  // ============================================
  // Second Brain Layer 와이어링 헬퍼 (Req 12.3)
  // ============================================

  /**
   * Second Brain 실행 컨텍스트를 구성한다 (Req 11.6).
   *
   * - `settings`는 `this.settings.secondBrain`의 **동일 참조**를 넘긴다(복사본 아님).
   *   스케줄러가 `ctx.settings.lastScheduledRun = now`로 갱신한 값이 플러그인 설정에 반영된다.
   * - `aiClient`는 백엔드 전환 시 재할당되므로 호출 시점의 현재 클라이언트를 사용한다(지연 구성).
   * - `persist`는 기존 저장 경로(`saveSettings`)를 재사용한다.
   */
  buildSecondBrainContext(): SecondBrainContext {
    return {
      app: this.app,
      indexer: this.indexer,
      aiClient: this.aiClient,
      settings: this.settings.secondBrain,
      wikiFolder: this.settings.secondBrain.wikiFolder,
      locale: this.settings.language,
      persist: () => this.saveSettings(),
    };
  }

  /**
   * 지정 폴더의 노트에 제목·이동·태그 제안을 받아 승인 화면을 띄운다.
   *
   * 기존 P.A.R.A 정리와 달리 볼트 전체를 건드리지 않고 지정 폴더만 본다. 한 번에
   * MAX_TRIAGE_NOTES건만 처리한다 — LLM 비용과 승인 화면의 판단 가능성을 함께 제한한다.
   */
  private async openInboxTriage(folder: string): Promise<void> {
    const n = noticeI18n(this.settings.language);
    if (!this.settings.secondBrain.enabled) {
      new Notice(n.sbDisabled);
      return;
    }

    const t = VIEW_I18N[this.settings.language] || VIEW_I18N.en;
    const target = normalizePath(folder.trim());
    if (target === "") {
      new Notice(n.triageFolderRequired);
      return;
    }

    try {
      // 대상 폴더의 마크다운 노트를 최근 수정 순으로 모은다. 최근에 캡처한 것이
      // 정리 대기 중일 가능성이 높다.
      const inboxFiles = this.app.vault
        .getMarkdownFiles()
        .filter((f) => f.path === target || f.path.startsWith(`${target}/`))
        .sort((a, b) => b.stat.mtime - a.stat.mtime)
        .slice(0, MAX_TRIAGE_NOTES);

      if (inboxFiles.length === 0) {
        new Notice(t.triageEmptyFolder(target), 8000);
        return;
      }

      const entries = this.indexer.getEntries();
      const byPath = new Map(entries.map((e) => [e.path, e]));

      // 볼트의 기존 폴더와 자주 쓰는 태그를 프롬프트에 함께 준다. 주지 않으면 LLM이
      // 매번 새 폴더·태그 체계를 지어내고 볼트가 비슷한 뜻으로 갈라진다.
      // 실재하는 폴더를 직접 열거한다. 마크다운 파일의 부모만 모으면 비어 있는 폴더와
      // 중간 조상 폴더가 빠진다 — `Projects/Client/a.md`만 있으면 `Projects`가 목록에
      // 없고, 그러면 parseTriageReport가 실재하는 폴더로의 이동 제안을 거부한다.
      const folders = this.app.vault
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
            const content = await this.app.vault.cachedRead(f);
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

      const prompt = buildTriagePrompt(excerpts, folders, commonTags);

      const response = await this.aiClient.converseLight(
        prompt,
        "당신은 노트 정리를 제안하는 도구입니다. JSON 배열만 출력합니다.",
        2500
      );

      // 프롬프트에 보여준 Inbox 노트만 대상으로 인정한다. 볼트 전체를 허용하면 LLM이
      // 문맥에 없던 노트를 이름 변경·이동 대상으로 지어낼 수 있고, 그건 사용자가 검토를
      // 요청하지도 않은 노트를 건드리는 것이다.
      const candidatePaths = new Set(inboxFiles.map((f) => f.path));
      const parsed = parseTriageReport(response.text, new Set(folders), candidatePaths);

      if (!parsed.ok) {
        new Notice(
          "Inbox 검토 응답을 해석할 수 없었습니다(형식 오류 또는 응답 잘림). 제안이 없다는 뜻이 아닙니다.",
          10000
        );
        return;
      }
      if (parsed.items.length === 0) {
        // 제안은 있었지만 전부 무효(지어낸 경로·폴더)였던 경우와 정말로 제안이 없는
        // 경우를 구분한다. 전자를 "정리할 것 없음"으로 보고하면 오작동을 놓친다.
        new Notice(
          parsed.dropped > 0
            ? `제안 ${parsed.dropped}건이 모두 유효하지 않아 버렸습니다(문맥에 없는 경로·폴더). 다시 실행해 보세요.`
            : t.triageNone,
          8000
        );
        return;
      }

      new TriageReviewModal(this.app, this, parsed.items, async (approved) => {
        const snapshotTaken = new Set(this.app.vault.getMarkdownFiles().map((f) => f.path));
        const changePaths = approved.flatMap((plan) => {
          const destination = resolveTargetPath(plan, snapshotTaken);
          if (destination !== null) {
            snapshotTaken.add(destination);
            snapshotTaken.delete(plan.path);
          }
          return destination === null ? [plan.path] : [plan.path, destination];
        });
        return this.aiChangeLedger.run("inbox-triage", changePaths, async () => {
        let moved = 0;
        let tagged = 0;
        let skipped = 0;

        // 이번 배치에서 만들어질 경로도 충돌 검사에 포함한다. 두 노트에 같은 제목을
        // 제안하면 뒤엣것이 앞엣것을 덮어쓸 수 있다.
        const taken = new Set(this.app.vault.getMarkdownFiles().map((f) => f.path));
        /** 반영이 끝난 뒤의 최종 경로. 이름이 바뀌었으면 새 경로다. */
        const finalPaths = new Set<string>();

        for (const plan of approved) {
          const file = this.app.vault.getAbstractFileByPath(plan.path);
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
            await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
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
            await this.app.fileManager.renameFile(file, destination);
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
        await this.syncIndexAfterApply(finalPaths);

        return { moved, tagged, skipped };
        });
      }).open();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      new Notice(n.triageFailed(reason), 10000);
    }
  }

  /**
   * 주제 관련 노트에서 결정을 추출해 승인 화면을 띄우고, 승인분을 원장에 병합한다.
   *
   * 해석 실패("결정 없음"이 아니라 응답을 못 읽음)를 구분해 알린다 — 잘린 응답을
   * "결정 없음"으로 보고하면 사용자가 문제를 놓친다.
   */
  private async openDecisionReview(topic: string): Promise<void> {
    const n = noticeI18n(this.settings.language);
    if (!this.settings.secondBrain.enabled) {
      new Notice(n.sbDisabled);
      return;
    }

    const t = VIEW_I18N[this.settings.language] || VIEW_I18N.en;
    const trimmed = topic.trim();
    if (trimmed === "") {
      new Notice(n.decisionTopicRequired);
      return;
    }

    try {
      const search = await this.indexer.search(trimmed);
      if (search.items.length === 0) {
        new Notice(t.decisionNone, 8000);
        return;
      }

      const prompt = buildDecisionPrompt(
        trimmed,
        // 적중 청크를 우선 준다. excerpt는 노트 앞 500자로 고정이라 결정이 뒤쪽에 있으면
        // 검색은 성공해도 LLM에 결정 문장이 전달되지 않는다.
        search.items.map((i) => ({ path: i.path, excerpt: i.matchedText || i.excerpt }))
      );
      const response = await this.aiClient.converseLight(
        prompt,
        "당신은 노트에서 결정을 정확히 추출하는 도구입니다. JSON 배열만 출력합니다.",
        2000
      );

      // 근거는 이번 검색에 걸린 노트로 제한한다. 원장에 실재하지 않는 근거가 쌓이면
      // "왜 이렇게 결정했나"를 되짚을 수 없고, 원장 전체를 믿을 수 없게 된다.
      const parsed = parseDecisionReport(
        response.text,
        new Set(search.items.map((i) => i.path))
      );
      if (!parsed.ok) {
        new Notice(
          "결정 추출 응답을 해석할 수 없었습니다(형식 오류 또는 응답 잘림). 결정이 없다는 뜻이 아닙니다.",
          10000
        );
        return;
      }
      if (parsed.items.length === 0) {
        new Notice(
          parsed.dropped > 0
            ? `결정 ${parsed.dropped}건이 모두 근거를 확인할 수 없어 버렸습니다(문맥에 없는 경로). 다시 실행해 보세요.`
            : t.decisionNone,
          8000
        );
        return;
      }

      new DecisionReviewModal(this.app, this, parsed.items, async (rawApproved) => {
        // 검색 이후 근거 노트가 지워지거나 이름이 바뀔 수 있다. allowedPaths 검사는 검색
        // 시점의 스냅샷만 봤으므로, 병합 직전에 다시 확인하지 않으면 원장에 확인할 수 없는
        // 깨진 근거 링크가 남는다 — 원장의 가치는 근거를 되짚을 수 있다는 것뿐이다.
        const approved = rawApproved
          .map((entry) => ({
            ...entry,
            sources: entry.sources.filter(
              (path) => this.app.vault.getAbstractFileByPath(path) instanceof TFile
            ),
          }))
          .filter((entry) => entry.sources.length > 0);

        if (approved.length === 0) {
          return { merged: 0, total: 0 };
        }

        const wikiFolder = this.settings.secondBrain.wikiFolder;
        const ledgerPath = normalizePath(`${wikiFolder}/${DECISION_LEDGER_FILE}`);
        return this.aiChangeLedger.run("decision-review", [ledgerPath], async () => {
        const existing = this.app.vault.getAbstractFileByPath(ledgerPath);

        // 콜백 안에서 채워지는 값을 non-null 단정으로 꺼내면, 콜백이 불리지 않는 경우
        // (파일이 그 사이 사라짐 등) 런타임에 터진다. 승인분만으로 계산한 값을 기본값으로
        // 두고 콜백이 성공하면 갱신한다.
        let merged = mergeLedger([], approved);

        if (existing instanceof TFile) {
          // 원장을 되읽어 병합한다. 사용자가 원장에서 직접 고친 값을 유지하려면
          // 그 값을 읽어와야 한다.
          await this.app.vault.process(existing, (content) => {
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
              formatLedger(merged, parsed.unparsed, this.settings.language)
            );
          });
        } else {
          // 위키 폴더가 아직 없으면 create가 실패한다 — 첫 실행에서 항상 그렇다.
          await ensureWikiFolders(this.app, wikiFolder);
          await this.app.vault.create(
            ledgerPath,
            upsertGeneratedBlock(
              toolI18n(this.settings.language).ledgerHeading,
              DECISION_BLOCK_KEY,
              formatLedger(merged, [], this.settings.language)
            )
          );
        }

        // 원장 표의 근거 칸은 각 노트로 향하는 위키링크다 — 그 노트들의 백링크도 바뀐다.
        await this.syncIndexAfterApply(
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

  /**
   * 같은 대상을 다루는 중복 노트 군집을 찾아 승인 화면을 띄운다.
   *
   * LLM 호출이 없다. 제목 버킷으로 후보를 좁히고 인덱스의 임베딩으로 확증한다.
   * 승인해도 노트를 지우거나 합치지 않는다 — 정본에 별칭과 후보 목록을 기록할 뿐이다.
   */
  private async openCanonicalize(): Promise<void> {
    if (!this.settings.secondBrain.enabled) {
      new Notice(noticeI18n(this.settings.language).sbDisabled);
      return;
    }

    const t = VIEW_I18N[this.settings.language] || VIEW_I18N.en;
    const wikiFolder = this.settings.secondBrain.wikiFolder;
    const clusters = findDuplicateClusters(this.indexer.getEntries(), { wikiFolder });

    if (clusters.length === 0) {
      new Notice(t.canonicalNone, 8000);
      return;
    }

    new CanonicalizeModal(this.app, this, clusters, async (approved) => {
      return this.aiChangeLedger.run(
        "canonicalize",
        approved.map((cluster) => cluster.canonical.path),
        async () => {
      let notes = 0;
      let aliases = 0;
      /** 실제로 쓰기가 일어난 노트. 안 바뀐 노트를 재인덱싱할 이유가 없다. */
      const touched = new Set<string>();
      /** 정본이 링크한 중복 노트. 백링크가 바뀌므로 갱신 대상이다. */
      const linkedDuplicates = new Set<string>();

      for (const rawCluster of approved) {
        const file = this.app.vault.getAbstractFileByPath(rawCluster.canonical.path);
        if (!(file instanceof TFile)) continue;

        // 승인 화면이 열려 있는 동안 중복 노트가 지워지거나 이름이 바뀔 수 있다. 군집은
        // 인덱스 스냅샷에서 왔으므로 낡은 목록을 그대로 쓰면 존재하지 않는 노트의 별칭과
        // 깨진 링크가 정본에 기록된다 — 살아 있는 후보만으로 다시 구성한다.
        const liveDuplicates = rawCluster.duplicates.filter(
          (d) => this.app.vault.getAbstractFileByPath(d.path) instanceof TFile
        );
        if (liveDuplicates.length === 0) continue;
        const cluster = { ...rawCluster, duplicates: liveDuplicates };

        // 별칭은 프론트매터 전용 API로 고친다. YAML을 직접 파싱·재직렬화하면 주석과
        // 형식이 뭉개진다.
        let addedAliases = 0;
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
          // 원시 배열 길이가 아니라 **정규화 후** 개수와 비교한다. `[1, null, "old"]`처럼
          // 잡음이 섞이면 정규화 후가 원시 길이보다 짧아, 별칭이 실제로 늘었는데도
          // 안 늘어난 것으로 보고 쓰기를 건너뛴다.
          const before = normalizeAliases(fm.aliases).length;
          const merged = mergeAliases(fm.aliases, cluster);
          if (merged.length > before) {
            fm.aliases = merged;
            // 전체 목록 길이가 아니라 실제로 늘어난 개수를 센다. 재실행 시 0개
            // 추가인데 "N개 추가"라고 보고하면 사용자가 무엇이 바뀌었는지 잘못 안다.
            addedAliases = merged.length - before;
          }
        });
        aliases += addedAliases;

        // 후보 목록은 Sentinel_Block으로 병합한다 — 사용자 텍스트 보존 + 재실행 멱등.
        // 내용이 그대로면 쓰지 않는다. 같은 군집을 다시 승인할 때 같은 바이트를 써서
        // mtime만 바뀌면 인덱서가 그 노트를 다시 임베딩한다(API 비용).
        // 이전 블록이 가리켰던 노트도 갱신 대상이다. 후보가 군집에서 빠지면 블록에서
        // 링크가 사라지는데, 그 노트의 파일은 바뀌지 않아 인덱스의 backlinks에 정본이
        // 계속 남는다 — 합집합으로 갱신해야 그래프가 맞는다.
        //
        // 대입은 transform이 두 번 불려도 같은 값이므로 안전하다.
        let previousTargets: string[] = [];
        const blockChanged = await processIfChanged(this.app, file, (content) => {
          previousTargets = wikiLinkTargets(
            this.app,
            getGeneratedBlock(content, CANONICAL_BLOCK_KEY) ?? "",
            cluster.canonical.path
          );
          return upsertGeneratedBlock(content, CANONICAL_BLOCK_KEY, buildCanonicalBlock(cluster));
        });
        // 실제로 바뀐 노트만 센다.
        if (blockChanged || addedAliases > 0) {
          notes++;
          touched.add(cluster.canonical.path);
          for (const d of liveDuplicates) linkedDuplicates.add(d.path);
          for (const path of previousTargets) linkedDuplicates.add(path);
        }
      }

      // 중복 후보 블록은 각 중복 노트로 향하는 위키링크를 담는다 — 그 노트들의 백링크도
      // 갱신 대상이다. 실제로 기록된(살아 있는) 대상만 넘긴다.
      await this.syncIndexAfterApply(touched, linkedDuplicates);

      return { notes, aliases };
        }
      );
    }).open();
  }

  /**
   * 고아·스텁 노트에 붙일 링크 후보를 계산해 승인 화면을 띄운다.
   *
   * LLM 호출이 없다 — 인덱스에 이미 있는 임베딩으로 답할 수 있는 질문이다.
   * 링크는 그래프를 영구히 바꾸므로 Second Brain 활성 여부를 먼저 확인하고,
   * 후보가 0건이면 화면을 띄우지 않는다.
   */
  private async openLinkSuggestions(): Promise<void> {
    if (!this.settings.secondBrain.enabled) {
      new Notice(noticeI18n(this.settings.language).sbDisabled);
      return;
    }

    const t = VIEW_I18N[this.settings.language] || VIEW_I18N.en;
    const entries = this.indexer.getEntries();
    const wikiFolder = this.settings.secondBrain.wikiFolder;

    // 연결이 필요한 노트 = 고아(연결 0) + 스텁(내용 부족). 둘 다 그래프 순회에서
    // 사실상 도달 불가라 RAG 이웃 확장 혜택을 못 받는다.
    const gapPaths = new Set([
      ...findOrphanNotes(entries, wikiFolder).map((g) => g.path),
      ...findStubNotes(entries, wikiFolder).map((g) => g.path),
    ]);
    const sources = entries.filter((e) => gapPaths.has(e.path));

    // 큰 볼트에서는 계산이 수십 초 걸린다. 길어지면 진행 알림을 띄우고, 알림을 누르면 멈춘다.
    const controller = new AbortController();
    const progress = new ProgressNotice(controller);
    const suggestions = await suggestLinks(sources, entries, {
      wikiFolder,
      signal: controller.signal,
      onProgress: (done, total) => progress.update(t.linkSuggestProgress(Math.round((done / total) * 100))),
    })
      .catch((error: unknown) => {
        if (isAbortError(error, controller.signal)) return null;
        throw error;
      })
      .finally(() => progress.hide());
    if (suggestions === null) {
      new Notice(t.linkSuggestCancelled);
      return;
    }
    if (suggestions.length === 0) {
      new Notice(t.linkSuggestNone, 8000);
      return;
    }

    new LinkSuggestionModal(this.app, this, suggestions, async (approved) => {
      return this.aiChangeLedger.run(
        "link-suggestions",
        approved.map((item) => item.sourcePath),
        async () => {
      const grouped = groupBySource(approved);
      let links = 0;
      /** 실제로 쓰기가 일어난 노트. 안 바뀐 노트를 재인덱싱할 이유가 없다. */
      const touched = new Set<string>();
      /** 링크가 새로 향한 노트. 본문은 그대로이므로 백링크만 갱신한다. */
      const linkTargets = new Set<string>();

      for (const [sourcePath, group] of grouped) {
        const file = this.app.vault.getAbstractFileByPath(sourcePath);
        if (!(file instanceof TFile)) continue;

        // 승인 화면이 열려 있는 동안 대상 노트가 지워지거나 이름이 바뀔 수 있다. 낡은
        // 목록을 그대로 쓰면 깨진 링크를 만드는데, 이름 변경 시점에는 그 링크가 존재하지
        // 않았으므로 옵시디언도 보정해주지 못한다 — 적용 직전에 다시 확인한다.
        const live = group.filter(
          (s) => this.app.vault.getAbstractFileByPath(s.targetPath) instanceof TFile
        );
        if (live.length === 0) continue;

        // 원자적으로 읽고 고친다. 사용자가 같은 노트를 편집 중일 수 있고, 기존 블록의
        // 링크를 읽어 합집합으로 써야 한다 — 새 승인분만으로 블록을 만들면 이전에
        // 승인한 링크가 사라진다. 내용이 그대로면 쓰지 않아 불필요한 재임베딩을 막는다.
        //
        // added 대입은 transform이 두 번 불려도 안전하다(같은 값을 두 번 넣는다).
        // 실제로 쓰인 것은 마지막 호출의 결과이므로 그 값이 남는 것이 맞다.
        let added = 0;
        const wrote = await processIfChanged(this.app, file, (content) => {
          const existing = getGeneratedBlock(content, RELATED_LINKS_BLOCK_KEY);
          const merged = mergeRelatedLinksBlock(existing, live);
          // 이미 붙어 있던 링크를 다시 세면 "N건 추가"가 사실과 달라진다.
          added =
            parseRelatedLinksBlock(merged).length - parseRelatedLinksBlock(existing).length;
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
      await this.syncIndexAfterApply(touched, linkTargets);

      // 모달이 열린 동안 소스가 사라졌거나 링크가 이미 붙어 있어 쓰기를 건너뛴 경우까지
      // grouped.size에 들어간다. 실제로 바뀐 노트 수를 보고한다.
      return { notes: touched.size, links };
        }
      );
    }).open();
  }

  /**
   * 주제로 모순을 점검하고, 발견되면 승인 화면을 띄운다.
   *
   * 점검(1단계)은 비파괴이므로 옵트인 검사 없이 실행할 수 있지만, 반영(2단계)은 노트를
   * 고치므로 Second Brain 기능 활성 여부를 먼저 확인한다. 모순이 0건이거나 점검이
   * 실패하면 리포트만 알리고 승인 화면을 띄우지 않는다 — 빈 목록을 보여줄 이유가 없다.
   */
  private async openReconcileReview(topic: string): Promise<void> {
    const n = noticeI18n(this.settings.language);
    if (!this.settings.secondBrain.enabled) {
      new Notice(n.sbDisabled);
      return;
    }

    let outcome: Awaited<ReturnType<typeof runReconcileDetailed>>;
    try {
      outcome = await runReconcileDetailed(this.buildSecondBrainContext(), topic);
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
      this.app,
      this,
      outcome.contradictions,
      async (approved) => {
        return this.aiChangeLedger.run(
          "reconcile-review",
          approved.flatMap((item) => item.notePaths),
          async () => {
        // 항목별로 따로 반영하면 두 항목이 같은 노트를 가리킬 때 뒤엣것이 앞엣것을
        // 덮어쓴다(둘 다 같은 Sentinel_Block 키를 쓴다). 노트 단위로 합쳐 한 번씩 쓴다.
        const summary = await applyReconciliations(
          this.buildSecondBrainContext(),
          approved,
          buildDateStr(new Date())
        );

        // 본문과 learned_at이 바뀌었으므로 인덱스를 맞춘다. 디바운스 재색인만 믿으면
        // 그 전에 앱이 닫히면 갱신이 사라지고, 정정안에 위키링크가 있으면 대상 노트의
        // mtime은 바뀌지 않아 백링크가 계속 낡는다.
        await this.syncIndexAfterApply(
          new Set(approved.flatMap((item) => item.notePaths)),
          approved.flatMap((item) =>
            item.notePaths.flatMap((notePath) =>
              wikiLinkTargets(this.app, item.suggestion, notePath)
            )
          )
        );

        return summary;
          }
        );
      }
    ).open();
  }

  /**
   * 승인 반영 후 인덱스를 볼트 상태에 맞춘다.
   *
   * 세 가지를 한다:
   *  1. 본문이 바뀐 노트를 다시 색인한다(청크·임베딩이 달라진다).
   *  2. 링크가 새로 향한 노트의 링크 정보만 갱신한다. 그 노트의 본문은 그대로이므로
   *     재임베딩은 순수한 낭비이고, mtime도 안 바뀌어 indexFile은 즉시 반환한다.
   *  3. metadataCache 해석이 끝난 뒤 링크 정보를 한 번 더 읽어 수렴시킨다. 쓰기 직후의
   *     `resolvedLinks`는 아직 이전 상태일 수 있고, 그 값이 최신 mtime과 함께 굳으면
   *     이후 증분 색인이 건너뛰어 그래프가 영구히 낡는다. 리스너는 (1)보다 먼저 등록한다 —
   *     임베딩을 기다리는 동안 이벤트가 지나가면 놓친다.
   *
   * @param changed 본문이 바뀐 노트 경로
   * @param linkedTo 링크가 새로 향한 노트 경로(생성된 블록의 위키링크 대상 등)
   */
  private async syncIndexAfterApply(
    changed: Iterable<string>,
    linkedTo: Iterable<string> = []
  ): Promise<void> {
    const changedPaths = [...changed];
    const linkedPaths = [...linkedTo];

    const refreshAll = (): void => {
      for (const path of changedPaths) this.indexer.refreshGraphMetadata(path);
      for (const path of linkedPaths) this.indexer.refreshGraphMetadata(path);
    };

    // 리스너는 재색인보다 **먼저 등록**하되 실행은 재색인이 끝난 **뒤**로 미룬다.
    //  - 먼저 등록해야 하는 이유: indexFile은 임베딩 호출까지 기다리므로 그 사이에
    //    resolved 이벤트가 지나가면 나중에 등록한 리스너는 그것을 놓친다.
    //  - 실행을 미뤄야 하는 이유: indexFile의 commitEntry는 **캡처된 낡은 메타데이터로
    //    엔트리를 통째로 교체**한다. 갱신이 먼저 일어나면 그 결과가 덮어써지고, 짧은 노트는
    //    이후 디바운스 색인도 mtime 검사로 건너뛰어 링크·태그가 영구히 누락된다.
    let reindexDone = false;
    let resolvedSeen = false;
    this.onceMetadataResolved(() => {
      resolvedSeen = true;
      if (reindexDone) refreshAll();
    });

    // 재색인을 **경로 키 큐**에 넣는다. 직접 실행하면 create/modify 이벤트로 예약된
    // 작업과 같은 파일에서 겹쳐 앞 작업이 나중에 끝나 낡은 내용으로 덮을 수 있다.
    const reindexTasks: Promise<void>[] = [];
    for (const path of changedPaths) {
      reindexTasks.push(this.indexQueue
        .add(path, async () => {
          const current = this.app.vault.getAbstractFileByPath(path);
          if (current instanceof TFile) await this.indexer.indexFile(current);
        })
        .catch((error) => {
          console.error(`인덱스 갱신 실패: ${path}`, error);
        }));
    }
    // 이 적용 작업들이 끝난 뒤에 수렴 갱신을 해야 커밋에 덮어써지지 않는다.
    await Promise.all(reindexTasks);
    reindexDone = true;

    const changedSet = new Set(changedPaths);
    for (const path of linkedPaths) {
      if (!changedSet.has(path)) this.indexer.refreshGraphMetadata(path);
    }

    // 이벤트가 재색인 도중에 지나갔으면 지금 실행한다.
    if (resolvedSeen) refreshAll();
  }

  /**
   * metadataCache의 링크 해석이 끝난 다음 시점에 콜백을 **한 번** 실행한다.
   *
   * 볼트에 쓴 직후 `resolvedLinks`는 아직 이전 상태일 수 있다. 그 상태로 그래프 정보를
   * 읽으면 낡은 링크가 인덱스에 굳는다. `resolved` 이벤트는 옵시디언이 해석을 마쳤을 때
   * 발생하므로 그 뒤에 다시 읽는다.
   */
  private onceMetadataResolved(fn: () => void): void {
    const ref = this.app.metadataCache.on("resolved", () => {
      this.app.metadataCache.offref(ref);
      try {
        fn();
      } catch (error) {
        // 인덱스 갱신 실패가 승인 결과 보고를 막아선 안 된다.
        console.error("메타데이터 해석 후 그래프 갱신 실패:", error);
      }
    });
    // 이벤트가 오기 전에 플러그인이 내려가도 리스너가 남지 않게 한다.
    this.registerEvent(ref);
  }

  /** 현재 활성 노트의 제목(basename)을 반환한다. 없으면 빈 문자열. */
  private getActiveNoteTitle(): string {
    return this.app.workspace.getActiveFile()?.basename ?? "";
  }

  /** 현재 에디터의 선택 텍스트를 반환한다. 선택이 없으면 빈 문자열. */
  private getEditorSelection(): string {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return "";
    return view.editor.getSelection() ?? "";
  }

  /**
   * 채팅 도구와 동일한 핸들러(ToolExecutor.execute)로 second-brain 도구를 실행하고
   * 결과를 Notice로 표시한다(명령 팔레트 경로 공용, DRY). 결과 문자열은 콘솔에도 남겨
   * 긴 LLM 응답(challenge/connect 등)을 확인할 수 있게 한다.
   */
  private async runSecondBrainTool(
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<void> {
    try {
      const result = await this.toolExecutor.execute(toolName, input);
      new Notice(result, 10000);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      new Notice(noticeI18n(this.settings.language).toolFailed(toolName, reason), 10000);
    }
  }

  /**
   * 모든 Second Brain 능동 동작을 명령 팔레트에 등록한다 (Req 12.3).
   *
   * 입력이 필요한 도구는 SecondBrainInputModal로 값을 수집한 뒤 runSecondBrainTool로
   * 채팅과 동일한 핸들러를 호출한다. update_index와 스케줄러 실행은 입력이 없으므로 즉시 실행한다.
   */
  private registerSecondBrainCommands(): void {
    // 명령 이름은 등록 시점에 확정된다(옵시디언이 팔레트를 캐시). 모달 레이블은 열 때마다
    // 다시 읽어야 언어 변경이 즉시 반영되므로 콜백 안에서 noticeI18n을 다시 호출한다.
    const n = noticeI18n(this.settings.language);

    // create_wiki_note — 위키 노트 생성 (제목 + 본문). 활성 노트 제목/선택 텍스트를 프리필.
    this.addCommand({
      id: "second-brain-create-wiki-note",
      name: n.cmdCreateWikiNote,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalCreateWikiNote,
          submitLabel: t.submitCreate,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "title",
              label: t.fieldTitle,
              type: "text",
              placeholder: t.fieldTitlePlaceholder,
              defaultValue: this.getActiveNoteTitle(),
            },
            {
              key: "body",
              label: t.fieldBody,
              type: "textarea",
              placeholder: t.fieldBodyPlaceholder,
              defaultValue: this.getEditorSelection(),
            },
          ],
          onSubmit: (values) =>
            this.runSecondBrainTool("create_wiki_note", {
              title: values.title,
              body: values.body,
            }),
        }).open();
      },
    });

    // update_index — 위키 인덱스 카탈로그 갱신 (입력 불필요, 즉시 실행).
    this.addCommand({
      id: "second-brain-update-index",
      name: n.cmdUpdateIndex,
      callback: () => this.runSecondBrainTool("update_index", {}),
    });

    // synthesize_topic — 주제 종합. 활성 노트 제목을 기본값으로.
    this.addCommand({
      id: "second-brain-synthesize",
      name: n.cmdSynthesize,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalSynthesize,
          submitLabel: t.submitSynthesize,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "topic",
              label: t.fieldTopic,
              type: "text",
              placeholder: t.fieldTopicSynthesizePlaceholder,
              defaultValue: this.getActiveNoteTitle(),
            },
          ],
          onSubmit: (values) =>
            this.runSecondBrainTool("synthesize_topic", { topic: values.topic }),
        }).open();
      },
    });

    // reconcile_topic — 모순 점검(비파괴). 활성 노트 제목을 기본값으로.
    this.addCommand({
      id: "second-brain-reconcile",
      name: n.cmdReconcile,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalReconcile,
          submitLabel: t.submitReconcile,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "topic",
              label: t.fieldTopic,
              type: "text",
              placeholder: t.fieldTopicReconcilePlaceholder,
              defaultValue: this.getActiveNoteTitle(),
            },
          ],
          onSubmit: (values) =>
            this.runSecondBrainTool("reconcile_topic", { topic: values.topic }),
        }).open();
      },
    });

    // 모순 검토·반영 — reconcile 2단계(applyReconciliations)의 유일한 진입점.
    //
    // 기존 "모순 점검"은 비파괴 리포트만 낸다(Req 8.2). 반영은 명시적 승인을 요구하도록
    // 처음부터 별 함수로 분리돼 있었지만(Req 8.4) 승인 화면이 없어 도달할 수 없었다.
    this.addCommand({
      id: "second-brain-reconcile-review",
      name: n.cmdReconcileReview,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalReconcileReview,
          submitLabel: t.submitReconcile,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "topic",
              label: t.fieldTopic,
              type: "text",
              placeholder: t.fieldTopicReconcilePlaceholder,
              defaultValue: this.getActiveNoteTitle(),
            },
          ],
          onSubmit: (values) => this.openReconcileReview(values.topic),
        }).open();
      },
    });

    // challenge — 주장 반박. 에디터 선택 텍스트를 기본값으로.
    this.addCommand({
      id: "second-brain-challenge",
      name: n.cmdChallenge,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalChallenge,
          submitLabel: t.submitChallenge,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "claim",
              label: t.fieldClaim,
              type: "textarea",
              placeholder: t.fieldClaimPlaceholder,
              defaultValue: this.getEditorSelection(),
            },
          ],
          onSubmit: (values) =>
            this.runSecondBrainTool("challenge", { claim: values.claim }),
        }).open();
      },
    });

    // connect — 두 주제 연결 (topicA, topicB).
    this.addCommand({
      id: "second-brain-connect",
      name: n.cmdConnect,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalConnect,
          submitLabel: t.submitConnect,
          cancelLabel: t.submitCancel,
          fields: [
            { key: "topicA", label: t.fieldTopicA, type: "text", placeholder: t.fieldTopicAPlaceholder },
            { key: "topicB", label: t.fieldTopicB, type: "text", placeholder: t.fieldTopicBPlaceholder },
          ],
          onSubmit: (values) =>
            this.runSecondBrainTool("connect", {
              topicA: values.topicA,
              topicB: values.topicB,
            }),
        }).open();
      },
    });

    // emerge — 최근 N일 패턴 발견 (days, 기본 7).
    this.addCommand({
      id: "second-brain-emerge",
      name: n.cmdEmerge,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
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
            return this.runSecondBrainTool("emerge", { days });
          },
        }).open();
      },
    });

    // architect — 코드베이스 아키텍트. 경로 입력(미입력 시 볼트 전체).
    this.addCommand({
      id: "second-brain-architect",
      name: n.cmdArchitect,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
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
            return this.runSecondBrainTool("architect", input);
          },
        }).open();
      },
    });

    // 지식 공백 리포트 수동 실행 — LLM 호출 없이 구조 지표만 계산해 리포트를 갱신한다.
    // 스케줄러 파이프라인에도 같은 단계가 있지만, 주기를 기다리지 않고 즉시 보고 싶을 때 쓴다.
    this.addCommand({
      id: "second-brain-knowledge-gaps",
      name: n.cmdKnowledgeGaps,
      callback: async () => {
        const t = noticeI18n(this.settings.language);
        if (!this.settings.secondBrain.enabled) {
          new Notice(t.sbDisabled);
          return;
        }
        try {
          const wikiFolder = this.settings.secondBrain.wikiFolder;
          // metadataCache가 아직 준비되지 않았을 수 있다. 없으면 깨진 링크 지표만 비고,
          // 인덱스 기반 세 지표는 그대로 계산된다.
          const unresolved =
            (this.app.metadataCache as
              | { unresolvedLinks?: Record<string, Record<string, number>> }
              | undefined)?.unresolvedLinks ?? {};
          const gaps = collectGaps(this.indexer.getEntries(), unresolved, wikiFolder);
          await ensureWikiFolders(this.app, wikiFolder);
          await writeGapReport(this.app, wikiFolder, buildGapReport(gaps, this.settings.language));
          new Notice(
            gaps.length === 0
              ? t.gapsNone
              : t.gapsWritten(gaps.length, `${wikiFolder}/${GAP_REPORT_FILE}`)
          );
        } catch (error) {
          new Notice(t.gapsFailed(error instanceof Error ? error.message : String(error)));
        }
      },
    });

    this.addCommand({
      id: "second-brain-bases-dashboard",
      name: n.cmdDashboard,
      callback: async () => {
        const t = noticeI18n(this.settings.language);
        if (!this.settings.secondBrain.enabled) {
          new Notice(t.sbDisabled);
          return;
        }
        try {
          const result = await refreshBasesDashboard(
            this.buildSecondBrainContext(),
            Date.now(),
          );
          new Notice(t.dashboardUpdated(result.itemCount, result.basePath), 10000);
          const file = this.app.vault.getAbstractFileByPath(result.basePath);
          if (file instanceof TFile) await this.app.workspace.getLeaf(false).openFile(file);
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
    this.addCommand({
      id: "second-brain-inbox-triage",
      name: n.cmdInboxTriage,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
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
          onSubmit: (values) => this.openInboxTriage(values.folder),
        }).open();
      },
    });

    this.addCommand({
      id: "second-brain-decisions",
      name: n.cmdDecisions,
      callback: () => {
        const t = noticeI18n(this.settings.language);
        new SecondBrainInputModal(this.app, {
          title: t.modalDecisions,
          submitLabel: t.submitExtract,
          cancelLabel: t.submitCancel,
          fields: [
            {
              key: "topic",
              label: t.fieldTopic,
              type: "text",
              placeholder: t.fieldTopicDecisionPlaceholder,
              defaultValue: this.getActiveNoteTitle(),
            },
          ],
          onSubmit: (values) => this.openDecisionReview(values.topic),
        }).open();
      },
    });

    this.addCommand({
      id: "second-brain-canonicalize",
      name: n.cmdCanonicalize,
      callback: () => void this.openCanonicalize(),
    });

    this.addCommand({
      id: "second-brain-link-suggestions",
      name: n.cmdLinkSuggestions,
      callback: () => void this.openLinkSuggestions(),
    });

    this.addCommand({
      id: "second-brain-review-queue",
      name: n.cmdReviewQueue,
      callback: async () => {
        const t = noticeI18n(this.settings.language);
        if (!this.settings.secondBrain.enabled) {
          new Notice(t.sbDisabled);
          return;
        }
        const now = Date.now();
        const sb = this.settings.secondBrain;
        const queue = selectReviewQueue(
          this.indexer.getEntries(),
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
        await this.saveSettings();

        new ReviewQueueModal(this.app, this, queue).open();
      },
    });

    // 스케줄러 수동 실행 — 비파괴 Cleanup_Pipeline을 즉시 실행 (Req 11.1).
    // 옵트인 격리: enabled=false면 runCleanupPipeline은 단계 내부에서 쓰기를 수행하지 않는다.
    // (자동 트리거와 달리 수동 실행은 schedulerEnabled와 무관하게 사용자 명시 요청으로 동작)
    this.addCommand({
      id: "second-brain-run-scheduler",
      name: n.cmdRunScheduler,
      callback: async () => {
        const t = noticeI18n(this.settings.language);
        if (!this.settings.secondBrain.enabled) {
          new Notice(t.sbDisabled);
          return;
        }
        try {
          // 실행 결과를 그대로 보고한다. 과거에는 모든 단계가 실패해도 성공 Notice를
          // 띄워 사용자가 실패를 알 수 없었다.
          const result = await this.secondBrainScheduler.runCleanupPipeline(
            this.buildSecondBrainContext(),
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

  // 설정 로드/저장
  async loadSettings(): Promise<void> {
    // 저장된 원본 데이터를 먼저 로드한다 (DEFAULT_SETTINGS 병합 전)
    const loaded = (await this.loadData()) as Record<string, unknown> | null;
    // 없앤 기능의 설정 키는 병합 전에 버린다(data.json 에 계속 남지 않게).
    // 예전 기본값으로 저장된 "도구 실행 확인 끔"도 병합 전에 한 번 켠다 — 병합 뒤에는
    // 기본값의 settingsVersion 이 섞여 예전 설정인지 알 수 없다.
    const toolConfirmation = enableToolConfirmationOnce(dropRemovedSettings(loaded ?? {}));
    const raw = Object.assign({}, DEFAULT_SETTINGS, toolConfirmation.settings);

    // 마이그레이션: 시스템 프롬프트는 이제 내장 기본 프롬프트(BASE_SYSTEM_PROMPT)를 항상 사용하고,
    // 설정의 systemPrompt는 "추가 지침"으로만 동작한다. 기존 사용자가 과거 기본 프롬프트를
    // 그대로 저장해 둔 경우(직접 커스터마이징한 적 없음) 빈 문자열로 초기화하여 중복을 방지한다.
    if (
      typeof raw.systemPrompt === "string" &&
      LEGACY_DEFAULT_SYSTEM_PROMPTS.includes(raw.systemPrompt.trim())
    ) {
      raw.systemPrompt = "";
    }

    // 폐기된 액세스 키가 구 data.json에 평문으로 남아 있으면 다시 저장해 지운다.
    // 플러그인 ID 마이그레이션이 data.json을 그대로 복사하므로 새 경로까지 따라온다.
    let needsSave = toolConfirmation.hasEnabledToolConfirmation || LEGACY_SENSITIVE_FIELDS.some((field) => {
      const value = (raw as Record<string, unknown>)[field];
      return typeof value === "string" && value.length > 0;
    });

    // 마이그레이션: temperature → effort. 구버전 설정에는 effort 키가 없고 대신
    // temperature(0.0~1.0)가 저장돼 있으므로, 그 값의 크기를 강도로 환산해 승계한다.
    // (temperature는 더 이상 어떤 공급자에도 전송하지 않는다.)
    // 아래에서 설정을 저장할 수 있으므로, 그 전에 raw에 반영해야
    // 변환 결과가 저장된다. 나중에 반영하면 기본값 "medium"이 저장돼 다음 실행에서
    // effort 키가 존재한다는 이유로 마이그레이션이 건너뛰어진다.
    if (typeof loaded?.effort !== "string") {
      const legacyTemp = loaded?.temperature;
      raw.effort =
        typeof legacyTemp === "number" && Number.isFinite(legacyTemp)
          ? legacyTemperatureToEffort(legacyTemp)
          : DEFAULT_SETTINGS.effort;
    }

    // --- API 키: 값은 Obsidian 비밀 저장소에 있고 data.json에는 비밀 이름만 있다 ---
    //
    // 예전 저장소(PC의 로컬 암호화 파일, 모바일의 단일 항목)는 볼트마다 한 번만 읽는다.
    // 매번 읽으면 사용자가 키체인에서 지운 키가 되살아난다.
    //
    // 구 설정이 프로필 인증이었으면 로컬에 남은 Bedrock API 키는 옮기지 않는다.
    // 옮기면 사용자가 마지막에 고른 것은 프로필인데도 과거 키의 계정으로 요청이 나가
    // 조용히 과금된다 (filterStaleCredentials 주석 참조).
    const localKeys = filterStaleCredentials(
      raw as { awsAuthMethod?: string },
      this.app.loadLocalStorage(LEGACY_KEYS_IMPORTED)
        ? {}
        : loadCredentialsFromLocal(Platform.isMobileApp ? this.app.secretStorage : undefined)
    );
    // OS 키체인이 잠겨 풀지 못한 값은 옮기지 않는다. 표시도 남기지 않아 다음 실행에서 다시 읽는다.
    const hasLockedLocalKeys = Object.values(localKeys).some(isEncrypted);
    const legacyKeys = Object.fromEntries(Object.entries(localKeys).filter(([, value]) => !isEncrypted(value)));
    // 아주 예전 버전은 키를 data.json에 두었다. 풀 수 있는 값은 옮기고 지운다.
    // 이 기기에서 풀 수 없는 암호문(다른 PC의 키체인)은 키로 쓰지 않고, 그 PC가 옮길 수 있게 남긴다.
    this.preservedKeys = {};
    const dataKeys: Record<string, string> = {};
    const decrypted = decryptSettings(raw) as Record<string, unknown>;
    for (const field of SENSITIVE_FIELDS) {
      const value = decrypted[field];
      if (typeof value !== "string" || !value) continue;
      if (isEncrypted(value)) this.preservedKeys[field] = value;
      else dataKeys[field] = value;
    }
    try {
      const assigned = importLegacySecrets(raw, { ...legacyKeys, ...dataKeys }, this.app.secretStorage);
      Object.assign(raw, assigned);
      needsSave ||= Object.keys(assigned).length > 0 || Object.keys(dataKeys).length > 0;
      if (!hasLockedLocalKeys) this.app.saveLocalStorage(LEGACY_KEYS_IMPORTED, "1");
    } catch (error) {
      // 옮기지 못한 키는 예전 자리에 그대로 두고, 다음 실행에서 다시 시도한다.
      console.error("API 키를 비밀 저장소로 옮기지 못했습니다:", error);
      new Notice(noticeI18n(raw.language).keychainImportFailed, 10000);
      for (const field of Object.keys(dataKeys)) {
        this.preservedKeys[field] = (raw as unknown as Record<string, string>)[field];
      }
    }
    this.settings = { ...raw, ...resolveSecrets(raw, this.app.secretStorage) };
    if (needsSave) await this.persistSettings();
    if (toolConfirmation.hasEnabledToolConfirmation) {
      new Notice(noticeI18n(raw.language).toolConfirmEnabled, IMPORTANT_NOTICE_MS);
    }

    // 마이그레이션: 임베딩 모델이 빈 문자열이면 기본값으로 복원
    // (이전 버전에서 빈 문자열로 저장된 경우 대응)
    if (!this.settings.embeddingModel) {
      this.settings.embeddingModel = DEFAULT_SETTINGS.embeddingModel;
    }
    if (!this.settings.bedrockEmbeddingModel) {
      this.settings.bedrockEmbeddingModel = DEFAULT_SETTINGS.bedrockEmbeddingModel;
    }

    // 저장된 effort가 현재 백엔드·모델의 허용 집합을 벗어나면 근접 값으로 보정한다.
    this.settings.effort = clampEffort(
      this.settings.aiBackend,
      activeChatModelId(this.settings),
      this.settings.effort
    );

    // Second Brain 설정 정규화 (Req 1.3): this.settings가 위의 키 로드에서
    // 확정된 뒤에 적용해야 한다(병합 직후에는 이후 분기에서 통째로 덮어써짐).
    // 정규화 입력은 사용자 저장 원본(loaded?.secondBrain)을 직접 사용한다.
    // 누락/부분/이상 값은 normalize가 기본값으로 채워 비파괴 마이그레이션을 보장한다.
    this.settings.secondBrain = normalizeSecondBrainSettings(loaded?.secondBrain);
  }

  /**
   * 동기화로 data.json 이 바뀌었다(다른 기기에서 설정을 바꿨다).
   * 다시 읽지 않으면 이 기기가 다음에 저장할 때 메모리의 옛 설정으로 덮어써,
   * 다른 기기의 변경이 이유 없이 되돌아간다.
   */
  async onExternalSettingsChange(): Promise<void> {
    const backend = this.settings.aiBackend;
    await this.loadSettings();
    const isBackendChanged = this.settings.aiBackend !== backend;
    if (isBackendChanged) this.recreateAiClient();
    this.applySettings();
    if (isBackendChanged) this.refreshBranding();
  }

  /** data.json에 그대로 남겨 둘 예전 키 값 (이 기기에서 풀 수 없는 암호문, 옮기지 못한 값). */
  private preservedKeys: Record<string, string> = {};

  private async persistSettings(): Promise<void> {
    // 키 값은 비밀 저장소에만 둔다. data.json에는 비밀 이름만 남는다.
    await this.saveData({ ...stripSensitiveFields(this.settings), ...this.preservedKeys });
  }

  /**
   * 비밀 저장소의 현재 값으로 API 키를 다시 채우고 클라이언트에 알린다.
   * Bedrock 클라이언트는 만들 때 받은 토큰을 계속 쓰므로, 알리지 않으면 플러그인을
   * 다시 켤 때까지 옛 키로 요청한다.
   */
  refreshApiKeys(): void {
    Object.assign(this.settings, resolveSecrets(this.settings, this.app.secretStorage));
    this.aiClient?.updateSettings(this.settings);
  }

  async saveSettings(): Promise<void> {
    await this.persistSettings();
    this.applySettings();
  }

  /** 메모리의 설정을 클라이언트·채팅 화면·색인기에 반영한다. */
  private applySettings(): void {
    this.aiClient?.updateSettings(this.settings);

    this.syncAccountScope();
    // 설정 탭에서 effort·모델을 바꿔도 채팅창 하단 표시가 바로 따라오게 한다.
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      (leaf.view as { updateModelLabel?: () => void }).updateModelLabel?.();
    }
    // 브랜딩을 현재 백엔드에 맞게 갱신
    updateBranding(this.settings.aiBackend);
    // 설정 변경이 Graph RAG 검색에도 즉시 반영되도록 인덱서 옵션을 재적용한다 (견고성 목적)
    this.applySearchOptions();
  }

  /**
   * 계정 범위(백엔드·자격증명·엔드포인트)가 바뀌었으면 채팅 뷰의 모델 목록을 다시 읽게 한다.
   *
   * 설정 UI는 this.settings를 먼저 바꾼 뒤 saveSettings를 호출하므로, 호출 시점에
   * 전/후를 비교하면 항상 같다. 마지막으로 관측한 스코프를 필드에 보관해 그것과 비교한다.
   */
  private syncAccountScope(): void {
    const scope = this.accountScopeKey();
    if (this.lastAccountScope === scope) return;
    this.lastAccountScope = scope;
    this.refreshChatModelLists();
  }

  /**
   * 접근 가능한 모델 집합을 좌우하는 설정들의 시그니처.
   * 백엔드·인증 방식·자격증명 주체·엔드포인트·리전이 바뀌면 이 값이 달라진다.
   * 비밀값은 원문 대신 길이와 간단한 체크섬으로 요약해, 같은 접두사를 가진 키로
   * 교체하는 경우까지 감지하면서도 평문을 메모리에 중복 보관하지 않는다.
   */
  private accountScopeKey(): string {
    const s = this.settings;
    switch (s.aiBackend) {
      case "bedrock":
        return `bedrock:${s.bedrockRolesAnywhereProfile}:${s.bedrockSsoProfile}:${digestSecret(s.bedrockApiKey)}:${s.awsRegion}`;
      case "openai":
        return `openai:${digestSecret(s.openaiApiKey)}:${s.openaiBaseUrl}`;
      case "ollama":
        return `ollama:${s.ollamaBaseUrl}`;
      case "gemini":
      default:
        return `gemini:${digestSecret(s.geminiApiKey)}`;
    }
  }

  /** 열려 있는 채팅 뷰의 모델 목록 캐시를 비워 다음 조회에서 재로드하게 한다 */
  private refreshChatModelLists(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      (leaf.view as { refreshModelList?: () => void }).refreshModelList?.();
    }
  }

  /** 현재 설정의 Graph RAG 검색 옵션을 인덱서에 적용한다 (로드/저장 시 공통 사용) */
  private applySearchOptions(): void {
    this.indexer?.setSearchOptions({
      depth: this.settings.graphTraversalDepth,
      chunkMaxSize: this.settings.chunkMaxSize,
      chunkOverlap: this.settings.chunkOverlap,
    });
    // 임베딩 구성 시그니처를 주입한다. 인덱스 저장 시 함께 기록되고, 로드 시
    // 비교되어 임베딩 모델 변경(벡터 공간 변경)을 감지한다.
    this.indexer?.setEmbeddingSignature(embeddingSignature(this.settings));
    // 인덱서는 설정 객체를 받지 않으므로 Notice 문구의 언어를 여기서 주입한다.
    this.indexer?.setLocale(this.settings.language);
  }

  /** 백엔드 전환 시 기존 클라이언트를 폐기하고 새 클라이언트를 생성한다 */
  recreateAiClient(): void {
    this.aiClient = createAiClient(this.settings);
    // 인덱서의 AI 클라이언트 참조도 갱신
    this.indexer.client = this.aiClient;
  }

  /** 4개 백엔드의 커스텀 아이콘을 모두 등록한다 (전환 시 즉시 사용 가능) */
  private registerBrandingIcons(): void {
    // 모든 백엔드 아이콘을 미리 addIcon으로 등록한다.
    // (하나라도 누락되면 해당 백엔드로 전환 시 아이콘이 표시되지 않는다)
    // 새 프로바이더 추가 시 아래 배열에 반드시 넣어야 한다.
    const backends: GeminiAssistantSettings["aiBackend"][] = [
      "bedrock",
      "gemini",
      "openai",
      "ollama",
    ];
    for (const backend of backends) {
      const { icon } = getBranding(backend);
      if (icon.svg) addIcon(icon.id, icon.svg);
    }
  }

  /**
   * 구 플러그인 ID의 설정 파일을 새 ID 경로로 복사한다(1단계: 블로킹 허용).
   *
   * loadSettings가 읽어야 하는 data.json·mcp.json과 자격증명 파일만 다룬다.
   * 볼트 루트 데이터(인덱스 등)는 migrateVaultDataFiles로 분리했다.
   *
   * 복사이지 이동이 아니다 — 사용자가 구 버전으로 되돌려도 계속 동작해야 한다.
   * 대상 파일이 이미 있으면 건너뛰므로 여러 번 실행해도 안전하다.
   *
   * 실패는 전부 삼킨다. 마이그레이션이 실패해도 최악의 결과는 "새 파일로 시작"
   * (인덱스 재생성, 자격증명 재입력)인데, 여기서 예외를 던지면 플러그인 전체가
   * 로드에 실패해 사용자가 아무것도 쓸 수 없게 된다.
   */
  private async migrateSettingsFiles(): Promise<void> {
    const adapter = this.app.vault.adapter;

    // planMigrations는 동기 exists를 요구하므로, 후보 경로의 존재 여부를 미리
    // 조회해 집합으로 만든 뒤 넘긴다. 후보 수가 적어(레거시 2개 × 6경로 + 신
    // 6경로) 일괄 조회 비용이 무시할 만하다.
    //
    // 반환된 태스크 중 플러그인 폴더(data.json, mcp.json)만 이 단계에서 실행하고,
    // 볼트 루트 데이터 파일(4종)은 onLayoutReady의 migrateVaultDataFiles로 미룬다.
    try {
      const configDir = this.app.vault.configDir;
      const candidates = new Set<string>();
      for (const id of [...LEGACY_PLUGIN_IDS, BRANDING.pluginId]) {
        candidates.add(`.${id}-index.json`);
        candidates.add(`.${id}-chat.json`);
        candidates.add(`.${id}-sessions.json`);
        candidates.add(`.${id}-sessions.json.bak`);
        // data.json은 설정 전체를 담고 있어 가장 중요하다. mcp.json과 같은 폴더에 있다.
        candidates.add(`${configDir}/plugins/${id}/data.json`);
        candidates.add(`${configDir}/plugins/${id}/mcp.json`);
      }

      const existing = new Set<string>();
      for (const path of candidates) {
        try {
          if (await adapter.exists(path)) existing.add(path);
        } catch {
          // 개별 경로 조회 실패는 "없음"으로 취급한다.
        }
      }

      const allTasks = planMigrations(
        LEGACY_PLUGIN_IDS,
        BRANDING.pluginId,
        (p) => existing.has(p),
        configDir
      );

      // 플러그인 폴더 태스크만 필터링한다(to 경로에 configDir이 포함됨).
      const settingsTasks = allTasks.filter((t) => isPluginFolderTask(t, configDir));

      for (const task of settingsTasks) {
        try {
          const data = await adapter.read(task.from);
          // 대상 디렉터리가 없을 수 있다(플러그인 폴더).
          const dir = task.to.substring(0, task.to.lastIndexOf("/"));
          if (dir && !(await adapter.exists(dir))) {
            await adapter.mkdir(dir);
          }
          await adapter.write(task.to, data);
          this.migratedFileCount++;
        } catch (e) {
          console.error(`설정 마이그레이션 실패 (${task.from} → ${task.to}):`, e);
        }
      }
    } catch (e) {
      console.error("설정 파일 마이그레이션 실패:", e);
    }

    // --- 로컬 자격증명 파일 (Electron userData, 볼트 밖) ---
    try {
      if (migrateCredentialsFile(LEGACY_PLUGIN_IDS, BRANDING.pluginId)) {
        this.migratedFileCount++;
      }
    } catch (e) {
      console.error("자격증명 마이그레이션 실패:", e);
    }
  }

  /**
   * 구 플러그인 ID의 볼트 루트 데이터 파일을 새 ID 경로로 복사한다(2단계: 지연 실행).
   *
   * 인덱스·채팅·세션 파일은 loadIndex와 채팅 뷰가 읽으므로, 각 소비자가 도는
   * onLayoutReady까지 미뤄도 안전하다. 인덱스 파일은 임베딩 때문에 수십 MB일 수
   * 있어 onload 첫 줄에서 블로킹하지 않아야 한다.
   *
   * 실패는 전부 삼킨다. 개별 catch로 한 파일이 실패해도 다른 파일은 진행한다.
   */
  private async migrateVaultDataFiles(): Promise<void> {
    const adapter = this.app.vault.adapter;

    try {
      const configDir = this.app.vault.configDir;
      const candidates = new Set<string>();
      for (const id of [...LEGACY_PLUGIN_IDS, BRANDING.pluginId]) {
        candidates.add(`.${id}-index.json`);
        candidates.add(`.${id}-chat.json`);
        candidates.add(`.${id}-sessions.json`);
        candidates.add(`.${id}-sessions.json.bak`);
        candidates.add(`${configDir}/plugins/${id}/data.json`);
        candidates.add(`${configDir}/plugins/${id}/mcp.json`);
      }

      const existing = new Set<string>();
      for (const path of candidates) {
        try {
          if (await adapter.exists(path)) existing.add(path);
        } catch {
          // 개별 경로 조회 실패는 "없음"으로 취급한다.
        }
      }

      const allTasks = planMigrations(
        LEGACY_PLUGIN_IDS,
        BRANDING.pluginId,
        (p) => existing.has(p),
        configDir
      );

      // 볼트 루트 태스크만 필터링한다.
      //
      // 1단계(migrateSettingsFiles)가 가져간 플러그인 폴더 태스크의 여집합으로
      // 정의한다. startsWith(".")로 판정하면 기본 configDir(".obsidian")이 점으로
      // 시작하므로 플러그인 폴더 경로가 양쪽 단계에 모두 걸리고, 1단계가 실패한
      // 뒤 사용자가 설정을 저장하면 2단계가 그 설정을 레거시 내용으로 덮어쓴다.
      const vaultTasks = allTasks.filter((t) => !isPluginFolderTask(t, configDir));

      for (const task of vaultTasks) {
        try {
          const data = await adapter.read(task.from);
          await adapter.write(task.to, data);
          this.migratedFileCount++;
        } catch (e) {
          console.error(`볼트 데이터 마이그레이션 실패 (${task.from} → ${task.to}):`, e);
        }
      }
    } catch (e) {
      console.error("볼트 데이터 마이그레이션 실패:", e);
    }

    // 두 단계 누적 합산이 1건 이상이면 구 파일이 남아 있음을 알린다.
    // 인덱스 파일은 임베딩 때문에 수십 MB일 수 있어 사용자가 정리하고 싶을 수 있다.
    if (this.migratedFileCount > 0) {
      new Notice(
        `기존 데이터 ${this.migratedFileCount}건을 새 플러그인 ID로 복사했습니다. ` +
          `구 파일(.bedrock-assistant-*, .assistant-kiro-*)은 남아 있으니 수동으로 지워도 됩니다.`,
        10000
      );
    }
  }

  /** 백엔드 전환 후 리본 아이콘, 뷰 탭/헤더 등 UI 브랜딩을 갱신한다 */
  refreshBranding(): void {
    // 리본 아이콘 갱신
    if (this.ribbonIconEl) {
      this.ribbonIconEl.empty();
      setIcon(this.ribbonIconEl, BRANDING.icon.id);
      this.ribbonIconEl.setAttribute("aria-label", BRANDING.displayName);
    }
    // 열려있는 뷰의 헤더(타이틀 아이콘/이름)를 다시 렌더하고 탭 아이콘을 갱신한다.
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    for (const leaf of leaves) {
      // 뷰 내부 헤더(ba-title-icon 등)는 rebuildUI(=onOpen 재실행)로 새 BRANDING을 반영한다.
      if (leaf.view instanceof ChatView) void leaf.view.rebuildUI();
      // 탭 헤더 아이콘/타이틀(getIcon/getDisplayText)을 즉시 갱신한다.
      // `updateHeader`는 공개 타입 정의에 없으므로 존재할 때만 부른다 —
      // 없으면 다음 리렌더에 반영되므로 no-op으로 둬도 안전하다.
      const leafHeader = leaf as WorkspaceLeaf & { updateHeader?: () => void };
      leafHeader.updateHeader?.();
    }
  }

  // 인덱스 로드/저장
  async loadIndex(): Promise<void> {
    if ((await this.readIndexFile()) === "failed") {
      new Notice(noticeI18n(this.settings.language).indexLoadFailed, IMPORTANT_NOTICE_MS);
    }
  }

  /** 색인 파일(없으면 백업)을 읽는다. 읽지 못하면 저장을 막는다. */
  private async readIndexFile(): Promise<IndexLoadResult> {
    let result: IndexLoadResult;
    try {
      // 숨김 파일(.으로 시작)은 Vault API 캐시에 포함되지 않으므로 adapter를 직접 사용
      result = await loadIndexFile(this.app.vault.adapter, INDEX_FILE, INDEX_BACKUP_FILE, (data) =>
        this.indexer.deserialize(data)
      );
    } catch (error) {
      console.error("인덱스 로드 실패:", error);
      result = "failed";
    }
    this.isIndexSaveBlocked = result === "failed";
    this.savedIndexChanges = this.indexer.changeCount;
    return result;
  }

  /** 바뀐 색인을 저장한다. 바뀐 것이 없거나 색인 파일을 읽지 못한 상태면 쓰지 않는다. */
  async saveIndex(): Promise<void> {
    try {
      await this.writeIndexSerially();
    } catch (error) {
      console.error("인덱스 저장 실패:", error);
    }
  }

  private async writeIndexIfChanged(): Promise<void> {
    if (this.isIndexSaveBlocked) return;
    const changes = this.indexer.changeCount;
    if (changes === this.savedIndexChanges) return;
    await saveIndexFile(this.app.vault.adapter, INDEX_FILE, INDEX_BACKUP_FILE, this.indexer.serialize());
    this.savedIndexChanges = changes;
  }

  /**
   * 볼트를 색인하고 저장한다. 명령과 채팅 뷰 버튼이 함께 쓴다.
   *
   * 색인 파일을 읽지 못한 상태면 먼저 다시 읽어 본다(그사이 동기화가 끝났을 수 있다).
   * 그래도 못 읽으면 사용자가 새로 만들기를 고른 것이므로 저장을 다시 허용한다.
   */
  async runVaultIndex(onProgress?: (current: number, total: number) => void): Promise<IndexResult> {
    if (this.isIndexSaveBlocked) {
      await this.readIndexFile();
      this.isIndexSaveBlocked = false;
    }
    let nextCheckpoint = INDEX_CHECKPOINT_FILES;
    const result = await this.indexer.indexVault((current, total) => {
      onProgress?.(current, total);
      if (current < nextCheckpoint) return;
      nextCheckpoint = current + INDEX_CHECKPOINT_FILES;
      void this.saveIndex();
    });
    // 종합 노트 출처 갱신은 색인을 바꾸지 않는다. 먼저 저장해 갱신이 실패해도 색인 결과는 남긴다.
    await this.saveIndex();
    await refreshAllSynthesisProvenance(
      this.app,
      this.indexer,
      this.settings.secondBrain.wikiFolder,
      this.settings.language,
    );
    return result;
  }

  // 대화 히스토리 로드/저장 (현재 세션 — 하위 호환)
  async loadChatHistory(): Promise<ChatMessage[]> {
    if (!this.settings.persistChat) return [];
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(CHAT_HISTORY_FILE))) return [];
      const parsed: unknown = JSON.parse(await adapter.read(CHAT_HISTORY_FILE));
      return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
    } catch {
      // 히스토리 파일 없거나 파싱 실패 시 빈 배열
    }
    return [];
  }

  async saveChatHistory(messages: ChatMessage[]): Promise<void> {
    if (!this.settings.persistChat) return;
    const data = JSON.stringify(messages);
    const pending = this.writeChatHistory(data);
    this.chatHistoryWritePending = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      console.error("대화 히스토리 저장 실패:", error);
    }
  }

  // 옵시디언 app.metadataCache를 감싸는 MetadataSource 어댑터를 생성한다.
  // GraphExtractor가 옵시디언 API에 직접 의존하지 않도록 추상화 계층을 제공한다.
  private createMetadataSource(): MetadataSource {
    const app = this.app;
    return {
      // 해석된 아웃링크 맵: app.metadataCache.resolvedLinks를 그대로 노출
      get resolvedLinks(): Record<string, Record<string, number>> {
        return app.metadataCache.resolvedLinks;
      },
      // 백링크: 비공식 getBacklinksForFile() 대신 resolvedLinks 역산으로 구현 (타입 안정성 우선)
      // 다른 노트(source)의 아웃링크 맵에 path가 키로 존재하면 그 source를 백링크로 간주
      getBacklinks: (path: string): string[] => {
        const resolved = app.metadataCache.resolvedLinks;
        const seen = new Set<string>();
        for (const sourcePath of Object.keys(resolved)) {
          // 자기 자신은 백링크에서 제외
          if (sourcePath === path) continue;
          const linkMap = resolved[sourcePath];
          if (linkMap && Object.prototype.hasOwnProperty.call(linkMap, path)) {
            seen.add(sourcePath);
          }
        }
        return Array.from(seen);
      },
      // 노트 캐시 조회: 인라인+프론트매터 태그 통합(getAllTags)과 frontmatter, frontmatterEndOffset 노출
      getFileCache: (path: string) => {
        const file = app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return null;
        const cache = app.metadataCache.getFileCache(file);
        if (!cache) return null;
        // getAllTags는 인라인 태그와 프론트매터 태그를 '#' 접두사 포함 형태로 통합 반환한다
        // ('#' 제거는 extractMetadata 내부 stripTagHash가 담당)
        const tags = getAllTags(cache) ?? undefined;
        return {
          tags: tags ?? undefined,
          frontmatter: cache.frontmatter,
          // frontmatter 끝 오프셋(본문 분리용). 캐시에 위치 정보가 없으면 undefined
          frontmatterEndOffset: cache.frontmatterPosition?.end?.offset,
        };
      },
      // dangling 판정: 해당 경로의 노트가 볼트에 실제 존재하는지 여부
      fileExists: (path: string): boolean => {
        return app.vault.getAbstractFileByPath(path) instanceof TFile;
      },
    };
  }

  // Obsidian Vault API를 FileAdapter 인터페이스로 감싸는 어댑터 생성
  private createVaultFileAdapter(): FileAdapter {
    const vault = this.app.vault;
    return {
      exists: async (path: string): Promise<boolean> => {
        // 숨김 파일(.으로 시작)은 Vault API 캐시에 포함되지 않으므로 adapter를 직접 사용
        return await vault.adapter.exists(path);
      },
      read: async (path: string): Promise<string> => {
        // 숨김 파일(.으로 시작)은 Vault API 캐시에 포함되지 않으므로 adapter를 직접 사용
        return await vault.adapter.read(path);
      },
      write: async (path: string, data: string): Promise<void> => {
        const file = vault.getAbstractFileByPath(path);
        if (file && file instanceof TFile) {
          await vault.modify(file, data);
        } else {
          // 캐시에 없지만 파일은 존재할 수 있으므로 adapter로 직접 쓰기 (숨김 파일 대응)
          await vault.adapter.write(path, data);
        }
      },
      create: async (path: string, data: string): Promise<void> => {
        try {
          await vault.create(path, data);
        } catch {
          // race condition: 다른 호출이 먼저 파일을 생성한 경우
          // getAbstractFileByPath 캐시가 stale할 수 있으므로 adapter를 직접 사용
          const existing = vault.getAbstractFileByPath(path);
          if (existing && existing instanceof TFile) {
            await vault.modify(existing, data);
          } else {
            // 캐시에 없지만 파일은 존재하는 경우 adapter로 직접 쓰기 (숨김 파일 대응)
            await vault.adapter.write(path, data);
          }
        }
      },
    };
  }

  // 세션 목록 로드 (session-recovery.ts 모듈 활용)
  async loadSessions(): Promise<ChatSession[]> {
    try {
      const adapter = this.createVaultFileAdapter();
      const result = await loadSessionsWithRecovery(adapter, CHAT_SESSIONS_FILE, CHAT_SESSIONS_BACKUP_FILE);

      if (result.recovered) {
        new Notice(noticeI18n(this.settings.language).sessionRecovered);
      } else if (result.error) {
        new Notice(noticeI18n(this.settings.language).sessionRecoverFailed);
      }

      return result.sessions;
    } catch (error) {
      console.error("세션 로드 실패:", error);
      // fallback: 직접 Vault API로 로드 시도
      try {
        const file = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
        if (file && file instanceof TFile) {
          const data = await this.app.vault.read(file);
          return JSON.parse(data) as ChatSession[];
        }
      } catch (fallbackError) {
        console.error("세션 로드 fallback 실패:", fallbackError);
      }
      return [];
    }
  }

  // 세션 목록 저장 (session-recovery.ts 모듈 활용)
  async saveSessions(sessions: ChatSession[]): Promise<void> {
    try {
      const adapter = this.createVaultFileAdapter();
      await saveSessionsWithBackup(adapter, sessions, CHAT_SESSIONS_FILE, CHAT_SESSIONS_BACKUP_FILE);
    } catch (error) {
      console.error("세션 저장 실패:", error);
      // fallback: 직접 Vault API로 저장 시도
      try {
        const data = JSON.stringify(sessions);
        const file = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
        if (file && file instanceof TFile) {
          await this.app.vault.modify(file, data);
        } else {
          try {
            await this.app.vault.create(CHAT_SESSIONS_FILE, data);
          } catch {
            const retry = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
            if (retry && retry instanceof TFile) {
              await this.app.vault.modify(retry, data);
            }
          }
        }
      } catch (fallbackError) {
        console.error("세션 저장 fallback 실패:", fallbackError);
      }
    }
  }

  /** 현재 대화를 세션으로 저장한다. 다시 연 대화는 새로 만들지 않고 그 세션을 덮어쓴다. */
  async saveCurrentAsSession(messages: ChatMessage[]): Promise<void> {
    // 대화 저장을 끈 사용자의 대화는 세션 파일에도 남기지 않는다.
    if (!this.settings.persistChat || messages.length === 0) return;
    const sessions = await this.loadSessions();
    await this.saveSessions(upsertSession(sessions, messages, Date.now()));
  }

  // 모든 세션 삭제
  async clearAllSessions(): Promise<void> {
    await this.saveSessions([]);
    // 현재 히스토리 파일도 삭제
    try {
      // 파일 존재 확인보다 먼저 예약된 저장이 늦게 끝날 수 있으므로 항상 마지막 쓰기로 넣는다.
      const pending = this.writeChatHistory("[]");
      this.chatHistoryWritePending = pending.catch(() => {});
      await pending;
    } catch { /* 무시 */ }
  }

  // MCP 설정 파일 경로 (플러그인 폴더 내)
  getMcpConfigPath(): string {
    return `${this.app.vault.configDir}/plugins/${BRANDING.pluginId}/${MCP_CONFIG_FILE}`;
  }

  // MCP 설정 로드 및 서버 연결
  async loadMcpConfig(): Promise<{ connected: string[]; failed: string[] }> {
    if (!this.mcpManager) return { connected: [], failed: [] };
    const configPath = this.getMcpConfigPath();
    try {
      // MCP 설정 파일은 .obsidian 하위 플러그인 폴더에 위치하므로 adapter를 직접 사용
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(configPath)) {
        const data = await adapter.read(configPath);
        return await this.mcpManager.loadConfig(data, this.settings.language);
      }
    } catch (error) {
      console.error("MCP 설정 로드 실패:", error);
    }
    return { connected: [], failed: [] };
  }

  // MCP 설정 저장
  async saveMcpConfig(configJson: string): Promise<void> {
    const configPath = this.getMcpConfigPath();
    try {
      // MCP 설정 파일은 .obsidian 하위 플러그인 폴더에 위치하므로 adapter를 직접 사용
      await this.app.vault.adapter.write(configPath, configJson);
    } catch (error) {
      console.error("MCP 설정 저장 실패:", error);
      throw error;
    }
  }

  // MCP 설정 읽기
  async readMcpConfig(): Promise<string> {
    const configPath = this.getMcpConfigPath();
    try {
      // MCP 설정 파일은 .obsidian 하위 플러그인 폴더에 위치하므로 adapter를 직접 사용
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(configPath)) {
        return await adapter.read(configPath);
      }
    } catch {
      // 파일 없으면 기본값
    }
    return JSON.stringify(DEFAULT_MCP_CONFIG, null, 2);
  }


}
