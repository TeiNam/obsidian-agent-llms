// Second Brain 도구 처리 — 위키 노트·카탈로그·종합·모순 점검·아키텍처·사고 도구 호출을 실행한다
//
// ToolExecutor(obsidian-tools.ts)가 인자와 볼트 경로를 검증하고 변경 원장으로 감싼 뒤 여기로 보낸다.
// 이 도구들이 쓰는 의존성(app·indexer·Second Brain 설정·AI 클라이언트·언어)만 받는다.

import { Notice, normalizePath, type App } from "obsidian";
import type { VaultIndexer } from "../vault-indexer";
import type { SecondBrainSettings, IAiClient, Locale } from "../types";
import { noticeI18n, type NoticeLabels } from "../notice-i18n";
import { toolI18n, type ToolLabels } from "../tool-result-i18n";
import { formatToolError } from "../tool-failure-tracker";
// Second Brain Layer — 위키 노트 생성/카탈로그 갱신에 사용하는 순수 함수 + I/O 래퍼
import { buildAiFirstNote, type AiFirstMeta, type Recency, type Confidence } from "./ai-first-format";
import {
  buildIndexCatalog,
  ensureWikiFolders,
  writeIndexCatalog,
  WIKI_CATEGORIES,
  collectCatalogEntries,
} from "./wiki-structure";
// Second Brain Layer — 종합(synthesize) 실행 래퍼
import { runSynthesize } from "./synthesize";
// Second Brain Layer — 모순해결(reconcile) 실행 래퍼 (비파괴)
import { runReconcile } from "./reconcile";
// Second Brain Layer — 코드베이스 아키텍트(architect) 실행 래퍼
import { runArchitect } from "./architect";
// Second Brain Layer — 사고 도구(challenge/connect/emerge) 실행 래퍼 (읽기 전용)
import { runChallenge, runConnect, runEmerge } from "./thinking-tools";
// 볼트 경로 탈출 방지 가드 (normalizePath는 ".." 를 해석하지 않는다)
import { ensureWithinFolder } from "./vault-path-guard";
import type { SecondBrainContext } from "./scheduler";

export class SecondBrainToolHandlers {
  constructor(
    private readonly app: App,
    private readonly indexer: VaultIndexer,
    // Second Brain Layer 의존성 (옵트인). ToolExecutor 에 주입되지 않았으면 없다.
    private readonly getSecondBrain?: () => SecondBrainSettings,
    private readonly getAiClient?: () => IAiClient,
    private readonly getLocale?: () => Locale,
  ) {}

  /** 사용자에게 보이는 Notice 문구. */
  private get n(): NoticeLabels {
    return noticeI18n(this.getLocale?.());
  }

  /** 도구 반환 문자열. 화면과 LLM 에 그대로 가므로 사용자 언어를 따른다(ToolExecutor.tt 참고). */
  private get tt(): ToolLabels {
    return toolI18n(this.getLocale?.());
  }

  /** 현재 언어의 접두어를 붙인 도구 실패 문자열. */
  private toolError(message: string): string {
    return formatToolError(message, this.getLocale?.());
  }

  // ============================================
  // Second Brain Layer 핸들러 (옵트인)
  // ============================================
  // 모든 핸들러는 진입 시 secondBrain.enabled를 확인하고(false면 안내 메시지 반환, Req 6.4),
  // 경로는 normalizePath로 정규화한 뒤 Wiki_Folder 밖 쓰기를 거부한다(Req 6.3).
  // 비활성/미주입 상태에서는 어떤 노트도 생성·수정하지 않는다(옵트인 격리).

  /**
   * Second Brain 설정을 반환한다. 기능이 비활성이거나 의존성이 주입되지 않았으면 null.
   * null인 경우 호출 측은 안내 메시지를 반환하고 쓰기를 수행하지 않는다(Req 6.4).
   */
  private getEnabledSecondBrain(): SecondBrainSettings | null {
    const sb = this.getSecondBrain?.();
    if (!sb || !sb.enabled) {
      return null;
    }
    return sb;
  }

  /**
   * create_wiki_note — AI_First_Note를 Wiki_Folder 하위에 생성한다 (Req 6.2, 6.3, 6.4, 6.6).
   * - enabled=false면 쓰기 없이 안내 메시지 반환 (Req 6.4)
   * - 경로는 normalizePath + Wiki_Folder 범위 검증, 밖이면 거부 (Req 6.3)
   * - 경로 충돌 시 덮어쓰지 않고 충돌 메시지 반환 (Req 6.6)
   * - 정상 생성 시 생성 경로 반환 (Req 6.2)
   */
  async createWikiNote(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }

    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (title === "") {
      return this.toolError(this.tt.titleRequired);
    }
    const body = typeof input.body === "string" ? input.body : "";
    const category = typeof input.category === "string" ? input.category : "";
    const metaInput = (input.meta && typeof input.meta === "object"
      ? input.meta
      : {}) as Partial<AiFirstMeta>;

    // 카테고리가 표준 카테고리면 하위 폴더, 아니면 위키 루트에 생성
    const wikiFolder = normalizePath(sb.wikiFolder);
    const resolvedCategory = (WIKI_CATEGORIES as readonly string[]).includes(category)
      ? category
      : "";
    const fileName = `${title}.md`;
    const rawPath = resolvedCategory
      ? `${wikiFolder}/${resolvedCategory}/${fileName}`
      : `${wikiFolder}/${fileName}`;
    const notePath = normalizePath(rawPath);

    // Wiki_Folder 범위 검증 (Req 6.3).
    // normalizePath는 ".." 를 해석하지 않으므로 문자열 prefix 검사만으로는 탈출을 막을 수
    // 없다. ensureWithinFolder가 세그먼트 단위로 ".."·절대경로를 먼저 거부한다.
    const guard = ensureWithinFolder(notePath, wikiFolder, this.getLocale?.());
    if (!guard.ok) {
      return this.toolError(guard.reason);
    }

    // 경로 충돌 확인 — 기존 노트를 덮어쓰지 않는다 (Req 6.6)
    const existing = this.app.vault.getAbstractFileByPath(notePath);
    if (existing) {
      return this.toolError(this.tt.wikiNoteExists(notePath));
    }

    // AI_First_Note 문자열 생성 (Req 6.2). 누락 메타는 안전한 기본값으로 보정한다.
    const recency: Recency = metaInput.recency === "dated" ? "dated" : "evergreen";
    const confidence: Confidence =
      metaInput.confidence !== undefined && metaInput.confidence !== null
        ? metaInput.confidence
        : "medium";
    const meta: AiFirstMeta = {
      title,
      recency,
      confidence,
      validFrom: metaInput.validFrom,
      learnedAt: metaInput.learnedAt,
      source: metaInput.source,
      tags: Array.isArray(metaInput.tags) ? metaInput.tags : undefined,
    };
    const noteContent = buildAiFirstNote({ meta, body, locale: this.getLocale?.() });

    // 위키 폴더 구조를 보장한 뒤 노트를 생성한다 (Req 4.1 폴더 보장 재사용).
    await ensureWikiFolders(this.app, sb.wikiFolder);
    await this.app.vault.create(notePath, noteContent);
    new Notice(this.n.toolWikiNoteCreated(notePath));
    return this.tt.wikiNoteCreated(notePath);
  }

  /**
   * update_index — Wiki_Folder 노트를 수집해 Index_Catalog를 갱신한다 (Req 6.5).
   * buildIndexCatalog로 카탈로그를 만들고 writeIndexCatalog(Block_Key 'catalog')로
   * index.md를 갱신하므로, 사용자가 직접 추가한 메모(User_Region)는 보존된다.
   */
  async updateIndex(): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }

    const wikiFolder = normalizePath(sb.wikiFolder);
    const entries = collectCatalogEntries(this.app, wikiFolder);
    const catalog = buildIndexCatalog(entries, this.getLocale?.());
    // 폴더가 없을 수도 있으므로 보장 후 카탈로그를 기록한다(User_Region 보존).
    await ensureWikiFolders(this.app, sb.wikiFolder);
    await writeIndexCatalog(this.app, sb.wikiFolder, catalog);
    new Notice(this.n.toolIndexUpdated(entries.length));
    return this.tt.catalogUpdated(entries.length);
  }

  /**
   * synthesize_topic — 주제로 검색한 관련 노트를 종합하여 AI_First_Note를 생성/갱신한다 (Req 7.1~7.6).
   * - enabled=false면 쓰기 없이 안내 메시지 반환 (Req 6.4 패턴)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - SecondBrainContext를 구성하여 runSynthesize 실행 래퍼에 위임한다(채팅·명령 팔레트 공용 로직).
   *   synthesize는 설정을 영속화하지 않으므로 persist는 no-op이다.
   */
  async synthesizeTopic(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }

    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatSynthesize));
    }

    const topic = typeof input.topic === "string" ? input.topic.trim() : "";
    if (topic === "") {
      return this.toolError(this.tt.topicRequired);
    }

    // 실행 컨텍스트 구성 — 기존 접근자(getSecondBrain/getAiClient)와 동일 의존성을 재사용한다.
    // synthesize는 settings를 영속화하지 않으므로 persist는 no-op으로 둔다.
    const ctx: SecondBrainContext = {
      app: this.app,
      indexer: this.indexer,
      aiClient,
      settings: sb,
      wikiFolder: normalizePath(sb.wikiFolder),
      locale: this.getLocale?.(),
      persist: async () => {},
    };

    return await runSynthesize(ctx, topic);
  }

  /**
   * reconcile_topic — 주제로 검색한 관련 노트 간 모순을 점검하여 리포트를 반환한다 (Req 8.1, 8.2, 8.3, 8.5).
   * - enabled=false면 점검 없이 안내 메시지 반환 (Req 6.4 패턴)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - SecondBrainContext를 구성하여 runReconcile 실행 래퍼에 위임한다(채팅·명령 팔레트 공용 로직).
   * - runReconcile은 비파괴이므로 어떤 노트도 수정하지 않으며, 설정도 영속화하지 않아 persist는 no-op이다.
   */
  async reconcileTopic(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }

    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatReconcile));
    }

    const topic = typeof input.topic === "string" ? input.topic.trim() : "";
    if (topic === "") {
      return this.toolError(this.tt.topicRequired);
    }

    // 실행 컨텍스트 구성 — synthesize와 동일 의존성을 재사용한다.
    // reconcile은 비파괴(노트 미변경)이고 settings를 영속화하지 않으므로 persist는 no-op으로 둔다.
    const ctx: SecondBrainContext = {
      app: this.app,
      indexer: this.indexer,
      aiClient,
      settings: sb,
      wikiFolder: normalizePath(sb.wikiFolder),
      locale: this.getLocale?.(),
      persist: async () => {},
    };

    return await runReconcile(ctx, topic);
  }

  /**
   * architect — 코드베이스 구조를 스캔하여 아키텍처 노트를 생성/갱신한다 (Req 10.1, 10.3, 10.4, 10.5).
   * - enabled=false면 분석 없이 안내 메시지 반환 (Req 6.4 패턴, 옵트인 격리)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - SecondBrainContext를 구성하여 runArchitect 실행 래퍼에 위임한다(채팅·명령 팔레트 공용 로직).
   * - 섹션별 sentinel 블록 갱신으로 재실행 시 사용자 메모(User_Region)를 보존하며, 볼트 밖 경로는
   *   runArchitect 내부 경로 검증으로 거부된다(Req 10.5). architect는 설정을 영속화하지 않으므로
   *   persist는 no-op이다.
   */
  async architect(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }

    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatArchitect));
    }

    // 스캔 경로는 선택 입력(미입력 시 볼트 전체). 경로 검증은 runArchitect 내부에서 수행한다.
    const scanPath = typeof input.path === "string" ? input.path : undefined;

    // 실행 컨텍스트 구성 — synthesize/reconcile와 동일 의존성을 재사용한다.
    // architect는 settings를 영속화하지 않으므로 persist는 no-op으로 둔다.
    const ctx: SecondBrainContext = {
      app: this.app,
      indexer: this.indexer,
      aiClient,
      settings: sb,
      wikiFolder: normalizePath(sb.wikiFolder),
      locale: this.getLocale?.(),
      persist: async () => {},
    };

    return await runArchitect(ctx, scanPath);
  }

  /**
   * 사고 도구(challenge/connect/emerge) 공용 SecondBrainContext를 구성한다.
   * synthesize/reconcile/architect 핸들러와 동일한 의존성을 재사용하며, 사고 도구는
   * 설정을 영속화하지 않으므로 persist는 no-op이다(읽기 전용).
   */
  private buildThinkingContext(sb: SecondBrainSettings, aiClient: IAiClient): SecondBrainContext {
    return {
      app: this.app,
      indexer: this.indexer,
      aiClient,
      settings: sb,
      wikiFolder: normalizePath(sb.wikiFolder),
      locale: this.getLocale?.(),
      persist: async () => {},
    };
  }

  /**
   * challenge — 과거 노트를 근거로 현재 주장을 반박한다 (Req 9.1, 9.2).
   * - enabled=false면 점검 없이 안내 메시지 반환 (Req 6.4 패턴, 옵트인 격리)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - runChallenge에 위임한다. 기본 읽기 전용으로 어떤 노트도 생성·수정하지 않는다.
   */
  async challenge(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }
    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatChallenge));
    }
    const claim = typeof input.claim === "string" ? input.claim.trim() : "";
    if (claim === "") {
      return this.toolError(this.tt.claimRequired);
    }
    const ctx = this.buildThinkingContext(sb, aiClient);
    return await runChallenge(ctx, claim);
  }

  /**
   * connect — 두 주제를 교차하여 연결 아이디어를 도출한다 (Req 9.1, 9.3).
   * - enabled=false면 점검 없이 안내 메시지 반환 (Req 6.4 패턴, 옵트인 격리)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - runConnect에 위임한다. 기본 읽기 전용으로 어떤 노트도 생성·수정하지 않는다.
   */
  async connect(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }
    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatConnect));
    }
    const topicA = typeof input.topicA === "string" ? input.topicA.trim() : "";
    const topicB = typeof input.topicB === "string" ? input.topicB.trim() : "";
    if (topicA === "" || topicB === "") {
      return this.toolError(this.tt.topicsRequired);
    }
    const ctx = this.buildThinkingContext(sb, aiClient);
    return await runConnect(ctx, topicA, topicB);
  }

  /**
   * emerge — 최근 N일 노트에서 미명명 패턴을 발견한다 (Req 9.1, 9.4, 9.5, 9.6).
   * - enabled=false면 점검 없이 안내 메시지 반환 (Req 6.4 패턴, 옵트인 격리)
   * - AI 클라이언트가 주입되지 않았으면 안내 메시지 반환(옵트인 격리)
   * - runEmerge에 위임한다(검색 대신 getEntries 사용, Req 9.6). 기본 읽기 전용.
   */
  async emerge(input: Record<string, unknown>): Promise<string> {
    const sb = this.getEnabledSecondBrain();
    if (!sb) {
      return this.toolError(this.tt.sbDisabled);
    }
    const aiClient = this.getAiClient?.();
    if (!aiClient) {
      return this.toolError(this.tt.noAiClient(this.tt.whatEmerge));
    }
    // days는 숫자 입력. 비숫자는 기본값 7로 두고, 0 이하/비정수 보정은 selectRecentNotes가 수행한다(Req 9.5).
    const days = typeof input.days === "number" ? input.days : 7;
    const ctx = this.buildThinkingContext(sb, aiClient);
    return await runEmerge(ctx, days);
  }
}
