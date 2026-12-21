import {
  Notice,
  Plugin,
  addIcon,
  setIcon,
  Platform,
} from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { VaultIndexer } from "./vault-indexer";
import { ToolExecutor } from "./obsidian-tools";
import { ChatView, VIEW_TYPE } from "./chat-view";
import { GeminiSettingTab } from "./settings-tab";
import type { McpManager } from "./mcp-client";
import { DEFAULT_SETTINGS, filterStaleCredentials, normalizeSecondBrainSettings, UPDATE_NOTICE_VERSION, type GeminiAssistantSettings, type IAiClient, type ChatMessage, type ChatSession, type IndexResult } from "./types";
import { BRANDING, updateBranding, getBranding } from "./branding";
import {
  decryptSettings,
  stripSensitiveFields,
  loadCredentialsFromLocal,
  SENSITIVE_FIELDS,
  LEGACY_SENSITIVE_FIELDS,
  isEncrypted,
} from "./safe-storage";
import { importLegacySecrets, resolveSecrets } from "./secrets";
import { createAiClient } from "./ai-client-factory";
import {
  dropRemovedSettings,
  enableToolConfirmationOnce,
  isUpdateNoticeDue,
  replaceRetiredEmbeddingModel,
} from "./settings-migration";
import { WEB_SEARCH_ICON_ID, WEB_SEARCH_ICON_SVG } from "./web-search-icon";
import { UpdateNoticeModal } from "./modals/update-notice-modal";
import {
  activeChatModelId,
  clampEffort,
  embeddingSignature,
  legacyTemperatureToEffort,
} from "./provider-utils";
import { LEGACY_DEFAULT_SYSTEM_PROMPTS } from "./system-prompt";
import { SecondBrainScheduler, type SecondBrainContext } from "./second-brain/scheduler";
import { IMPORTANT_NOTICE_MS, noticeI18n } from "./notice-i18n";
import { KeyedTaskQueue } from "./keyed-task-queue";
import { AiChangeLedger } from "./ai-change-ledger";
import { registerSecondBrainCommands } from "./second-brain/commands";
import { registerCoreCommands } from "./core-commands";
import { VaultChangeTracker } from "./vault-change-tracker";
import { LegacyDataMigration } from "./legacy-migration";
import { ChatStorage } from "./chat-storage";
import { IndexStore } from "./index-store";
import { confirmIndexVault } from "./modals/index-confirm-modal";
import { createMetadataSource } from "./obsidian-metadata-source";
import { connectMcpServers, readMcpConfigText, writeMcpConfig, type McpConnectResult } from "./mcp-config-store";
import { chatReadLimits } from "./chat-request";

/** 서로 다른 파일의 증분 인덱싱 동시 실행 수. 같은 파일은 큐가 직렬화한다. */
const INDEX_CONCURRENCY = 2;

/**
 * Second Brain 자동 스케줄러의 주기 검사 간격(ms).
 *
 * 실제 실행 주기는 설정(schedulerIntervalHours, 기본 24시간)이 정한다. 이 값은 "그
 * 주기가 됐는지 얼마나 자주 확인하는가"이며, 확인 자체는 설정 비교 몇 번이라 싸다.
 * 30분이면 예정 시각에서 최대 30분 늦게 실행된다.
 */
const SCHEDULER_TICK_MS = 30 * 60 * 1000;

// 예전 키 저장소를 이 볼트의 비밀 저장소로 옮겼다는 표시. 볼트·기기별 로컬 저장소에 둔다.
const LEGACY_KEYS_IMPORTED = "agent-llms-legacy-keys-imported";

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

/** 플러그인 본체가 사용자에게 돌려주는 오류 문구. */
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
  // 서로 다른 파일은 2개까지 병렬 처리하고, 같은 경로는 오래된 작업이 뒤늦게 덮지 않게 직렬화한다.
  readonly indexQueue = new KeyedTaskQueue(INDEX_CONCURRENCY);
  // 볼트 변경을 따라 색인·접근 이력을 맞춘다.
  private readonly vaultChanges = new VaultChangeTracker(this);
  // 예전 플러그인 ID의 데이터 복사. 두 단계에서 복사한 수를 합쳐 한 번 알린다.
  private readonly legacyMigration = new LegacyDataMigration(this.app);
  private readonly chatStorage = new ChatStorage(this.app, () => this.settings);
  // 색인 파일. 인덱서를 만든 뒤에 만든다.
  private indexStore: IndexStore | null = null;
  // 마지막으로 관측한 계정 스코프(백엔드·인증·리전). 변경 시 모델 캐시를 비운다.
  private lastAccountScope = "";
  /** 이번 업데이트 안내를 아직 보지 않았다. 시작할 때 안내 창을 한 번 띄운다. */
  private isUpdateNoticePending = false;

  async onload(): Promise<void> {
    // 구 플러그인 ID의 설정·자격증명 파일을 새 경로로 복사한다. loadSettings보다
    // 먼저 실행해야 자격증명 파일이 제자리에 있는 상태로 설정을 읽을 수 있다.
    await this.legacyMigration.copySettingsFiles();

    await this.loadSettings();
    if (this.isUpdateNoticePending) {
      this.app.workspace.onLayoutReady(() => new UpdateNoticeModal(this.app, this.settings.language).open());
    }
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
    this.indexer.setMetadataSource(createMetadataSource(this.app));
    this.indexStore = new IndexStore(this.app, this.indexer, () => this.settings);
    // 저장된 Graph RAG 검색 설정을 인덱서에 반영 (탐색 깊이/청크 크기/겹침)
    this.applySearchOptions();

    // AI 변경 원장은 동기화 대상 data.json과 분리해 플러그인 폴더에 보관한다.
    this.aiChangeLedger = new AiChangeLedger(
      this.app,
      `${this.app.vault.configDir}/plugins/${BRANDING.pluginId}/ai-change-ledger.json`,
      () => this.settings.language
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
      () => chatReadLimits(this.settings),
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

    this.app.workspace.onLayoutReady(() => void this.startAfterLayoutReady());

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

    registerCoreCommands(this, this.statusBarItem);

    // ============================================
    // Second Brain Layer 명령 등록 (Req 12.3)
    // ============================================
    // 모든 능동 동작을 명령 팔레트에 등록한다. 각 명령은 입력이 필요하면 모달로 수집한 뒤,
    // 채팅 도구와 동일한 핸들러(ToolExecutor.execute / 스케줄러)를 호출한다(DRY).
    // 옵트인 격리: enabled=false면 핸들러(execute)·스케줄러가 내부에서 쓰기를 거부한다.
    registerSecondBrainCommands(this);

    this.vaultChanges.register();
  }

  /**
   * 볼트 데이터 마이그레이션(2단계) → 인덱스 로드 → 따라잡기 → Second Brain 스케줄러 (Req 11.1).
   *
   * 인덱스 파일 복사가 loadIndex보다 먼저 완료돼야 복사본을 읽을 수 있다.
   * 두 작업을 각각 별도 onLayoutReady 콜백으로 등록하면, 인덱스 로드가 첫 await에서
   * 중단된 사이 스케줄러가 시작되어 "빈 인덱스"로 카탈로그를 덮어쓴다. 반드시
   * 로드 완료를 기다린 뒤 실행해야 한다.
   *
   * maybeRun 내부에서 enabled·schedulerEnabled·트리거 주기를 모두 검사하므로
   * 여기서는 무조건 호출해도 옵트인 격리가 보장된다(비활성 시 아무 동작 없음).
   */
  private async startAfterLayoutReady(): Promise<void> {
    try {
      await this.legacyMigration.copyVaultDataFiles(this.settings.language);
    } catch (e) {
      console.error("볼트 데이터 마이그레이션 실패:", e);
    }
    try {
      await this.loadIndex();
    } catch (e) {
      console.error("인덱스 로드 실패:", e);
    }
    // 색인 파일을 읽은 뒤에야 볼트 변경을 색인에 반영한다. 그 전의 변경(시작할 때 모든 파일에 오는
    // create 포함)은 따라잡기가 저장된 색인과 볼트를 비교해 맡는다. 따라잡기보다 먼저 켜야 그사이 변경을 놓치지 않는다.
    this.vaultChanges.startIndexing();
    try {
      await this.indexStore?.catchUp();
    } catch (e) {
      console.error("시작 후 색인 따라잡기 실패:", e);
    }
    try {
      await this.secondBrainScheduler.maybeRun(
        this.buildSecondBrainContext(),
        Date.now()
      );
    } catch (e) {
      console.error("Second Brain 스케줄러 시작 실패:", e);
    }
  }

  onunload(): void {
    // 접근 이력 저장이 예약돼 있으면 예약을 취소하고 아래에서 지금 확정한다
    // (마지막 열람 기록 유실 방지).
    const settingsSavePending = this.vaultChanges.stop();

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
      await this.chatStorage.whenWritten();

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

  // 설정 로드/저장
  async loadSettings(): Promise<void> {
    // 저장된 원본 데이터를 먼저 로드한다 (DEFAULT_SETTINGS 병합 전)
    const loaded = (await this.loadData()) as Record<string, unknown> | null;
    // 없앤 기능의 설정 키는 병합 전에 버린다(data.json 에 계속 남지 않게).
    // 예전 기본값으로 저장된 "도구 실행 확인 끔"도 병합 전에 한 번 켠다 — 병합 뒤에는
    // 기본값의 settingsVersion 이 섞여 예전 설정인지 알 수 없다.
    const toolConfirmation = enableToolConfirmationOnce(dropRemovedSettings(loaded ?? {}));
    // 종료된 임베딩 모델은 병합 전에 후속 모델로 바꾼다(재색인 안내는 임베딩 시그니처가 띄운다).
    const embeddingMigration = replaceRetiredEmbeddingModel(toolConfirmation.settings);
    // 공지를 띄울 사용자는 버전 표시를 저장해야 다음 실행에서 다시 띄우지 않는다(아래 needsSave).
    const isUpgrade = isUpdateNoticeDue(loaded);
    if (isUpgrade) this.isUpdateNoticePending = true;
    const raw = Object.assign({}, DEFAULT_SETTINGS, embeddingMigration.settings);
    // 이전 안내 버전이 저장돼 있으면 기본값을 덮으므로 직접 남긴다.
    if (isUpgrade) raw.lastUpdateNotice = UPDATE_NOTICE_VERSION;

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
    let needsSave = isUpgrade || toolConfirmation.hasEnabledToolConfirmation || embeddingMigration.hasChanged || LEGACY_SENSITIVE_FIELDS.some((field) => {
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
    let isLegacyImportDone = false;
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
      isLegacyImportDone = !hasLockedLocalKeys;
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
    // 옮긴 비밀의 이름은 data.json 에만 남는다. 저장이 끝난 뒤에 표시해야, 저장이 실패한 다음
    // 실행이 예전 저장소를 다시 읽는다(다시 옮겨도 이미 있는 비밀은 덮어쓰지 않는다).
    if (isLegacyImportDone) this.app.saveLocalStorage(LEGACY_KEYS_IMPORTED, "1");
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
        return `bedrock:${s.bedrockAuthMode ?? ""}:${s.bedrockRolesAnywhereProfile}:${s.bedrockSsoProfile}:${digestSecret(s.bedrockApiKey)}:${s.awsRegion}`;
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
      wikiFolder: this.settings.secondBrain.wikiFolder,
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
    addIcon(WEB_SEARCH_ICON_ID, WEB_SEARCH_ICON_SVG);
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

  loadIndex(): Promise<void> {
    return this.indexStore?.load() ?? Promise.resolve();
  }

  /** 바뀐 색인을 저장한다. 바뀐 것이 없거나 색인 파일을 읽지 못한 상태면 쓰지 않는다. */
  saveIndex(): Promise<void> {
    return this.indexStore?.save() ?? Promise.resolve();
  }

  /** 볼트를 색인하고 저장한다. 명령과 채팅 뷰 버튼이 함께 쓴다. */
  runVaultIndex(onProgress?: (current: number, total: number) => void): Promise<IndexResult> {
    if (!this.indexStore) return Promise.reject(new Error(noticeI18n(this.settings.language).indexerNotReady));
    // 노트가 많으면 시작 전에 작업량을 보여 주고 묻는다(IndexStore.indexVault).
    return this.indexStore.indexVault(onProgress, {
      confirm: (estimate) => confirmIndexVault(this.app, this.settings.language, estimate),
    });
  }

  // 대화 기록·세션 (채팅 뷰와 설정 탭이 부른다)
  loadChatHistory(): Promise<ChatMessage[]> {
    return this.chatStorage.loadHistory();
  }

  saveChatHistory(messages: ChatMessage[]): Promise<void> {
    return this.chatStorage.saveHistory(messages);
  }

  loadSessions(): Promise<ChatSession[]> {
    return this.chatStorage.loadSessions();
  }

  saveSessions(sessions: ChatSession[]): Promise<void> {
    return this.chatStorage.saveSessions(sessions);
  }

  /** 현재 대화를 세션으로 저장한다. 다시 연 대화는 새로 만들지 않고 그 세션을 덮어쓴다. */
  saveCurrentAsSession(messages: ChatMessage[]): Promise<void> {
    return this.chatStorage.saveCurrentAsSession(messages);
  }

  clearAllSessions(): Promise<void> {
    return this.chatStorage.clearAll();
  }

  // MCP 설정 파일 (설정 탭이 부른다)
  loadMcpConfig(): Promise<McpConnectResult> {
    return connectMcpServers(this.app, this.mcpManager, this.settings.language);
  }

  saveMcpConfig(configJson: string): Promise<void> {
    return writeMcpConfig(this.app, configJson);
  }

  readMcpConfig(): Promise<string> {
    return readMcpConfigText(this.app);
  }

}
