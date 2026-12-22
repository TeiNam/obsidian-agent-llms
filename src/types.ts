import type { AgentLoopEnd } from "./agent-loop";

// 사용자 정의(커스텀) 스킬. 설정(data.json)에 저장되며 토글로 활성화한다.
export interface CustomSkill {
  /** 고유 ID (소문자/숫자/하이픈) */
  id: string;
  /** 표시 이름 */
  name: string;
  /** 짧은 설명 */
  description: string;
  /** 스킬 본문 (마크다운, 시스템 프롬프트에 주입됨) */
  content: string;
  /** 활성화 여부 */
  enabled: boolean;
}

// Second Brain Layer 설정 (옵트인). Graph RAG "읽기" 위에 능동 "쓰기" 레이어를 제어한다.
export interface SecondBrainSettings {
  /** 기능 활성화 (옵트인, 기본 false) (Req 1.1) */
  enabled: boolean;
  /** Wiki_Folder 루트 경로 (기본 "Second Brain") (Req 1.2) */
  wikiFolder: string;
  /** 스케줄러 자동 트리거 활성화 (기본 false) (Req 1.2) */
  schedulerEnabled: boolean;
  /** 스케줄러 주기 (시간 단위, 기본 24, 최소 1 정수) (Req 1.2, 1.5) */
  schedulerIntervalHours: number;
  /** 마지막 Cleanup_Pipeline 실행 시각 (epoch ms, 미실행 시 0) (Req 11.2, 11.6) */
  lastScheduledRun: number;
  /**
   * 노트 경로 → 마지막 열람 시각(epoch ms). 복습 큐의 재노출 점수에 쓴다.
   * 노트에 메타데이터를 심지 않기 위해 플러그인 설정에만 보관한다.
   */
  accessLog: Record<string, number>;
  /**
   * 노트 경로 → 마지막 복습 제시 시각(epoch ms). 같은 노트가 며칠 연속
   * 제시되지 않게 하는 쿨다운 판정에 쓴다.
   */
  reviewSurfaced: Record<string, number>;
}

// Second Brain Layer 기본값 (옵트인이므로 enabled/schedulerEnabled는 false)
export const DEFAULT_SECOND_BRAIN_SETTINGS: SecondBrainSettings = {
  enabled: false,
  wikiFolder: "Second Brain",
  schedulerEnabled: false,
  schedulerIntervalHours: 24,
  lastScheduledRun: 0,
  accessLog: {},
  reviewSurfaced: {},
};

/**
 * 부분/누락/이상 값을 가진 입력을 안전한 SecondBrainSettings로 정규화한다 (Req 1.3, 1.4, 1.5).
 * - 누락 필드는 DEFAULT로 채움
 * - wikiFolder 공백/빈 문자열 → "Second Brain"
 * - schedulerIntervalHours < 1 또는 비정수 → max(1, round(n))
 */
export function normalizeSecondBrainSettings(raw: unknown): SecondBrainSettings {
  // 객체가 아니면(undefined/null/원시값) 전체 기본값으로 시작 (Req 1.3)
  const source: Record<string, unknown> =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  // enabled: 불리언이 아니면 기본값 사용
  const enabled =
    typeof source.enabled === "boolean"
      ? source.enabled
      : DEFAULT_SECOND_BRAIN_SETTINGS.enabled;

  // wikiFolder: 문자열이고 공백 제거 후 비어 있지 않으면 trim 값, 아니면 기본값 (Req 1.4)
  let wikiFolder = DEFAULT_SECOND_BRAIN_SETTINGS.wikiFolder;
  if (typeof source.wikiFolder === "string") {
    const trimmed = source.wikiFolder.trim();
    if (trimmed.length > 0) {
      wikiFolder = trimmed;
    }
  }

  // schedulerEnabled: 불리언이 아니면 기본값 사용
  const schedulerEnabled =
    typeof source.schedulerEnabled === "boolean"
      ? source.schedulerEnabled
      : DEFAULT_SECOND_BRAIN_SETTINGS.schedulerEnabled;

  // schedulerIntervalHours: 유한 수치면 max(1, round(n))로 보정, 아니면 기본값 (Req 1.5)
  let schedulerIntervalHours = DEFAULT_SECOND_BRAIN_SETTINGS.schedulerIntervalHours;
  if (
    typeof source.schedulerIntervalHours === "number" &&
    Number.isFinite(source.schedulerIntervalHours)
  ) {
    schedulerIntervalHours = Math.max(1, Math.round(source.schedulerIntervalHours));
  }

  // lastScheduledRun: 유한 수치면 그대로, 아니면 기본값(0)
  const lastScheduledRun =
    typeof source.lastScheduledRun === "number" &&
    Number.isFinite(source.lastScheduledRun)
      ? source.lastScheduledRun
      : DEFAULT_SECOND_BRAIN_SETTINGS.lastScheduledRun;

  // 접근 이력·재노출 이력은 review-queue의 normalizeAccessLog가 값 검증을 담당한다.
  // 여기서는 객체 여부만 확인해 통과시킨다(순환 import 방지).
  const accessLog =
    source.accessLog && typeof source.accessLog === "object" && !Array.isArray(source.accessLog)
      ? (source.accessLog as Record<string, number>)
      : {};
  const reviewSurfaced =
    source.reviewSurfaced &&
    typeof source.reviewSurfaced === "object" &&
    !Array.isArray(source.reviewSurfaced)
      ? (source.reviewSurfaced as Record<string, number>)
      : {};

  return {
    enabled,
    wikiFolder,
    schedulerEnabled,
    schedulerIntervalHours,
    lastScheduledRun,
    accessLog,
    reviewSurfaced,
  };
}

/**
 * 추론 강도(effort). 최신 추론 모델에서 temperature를 대체하는 파라미터로,
 * 약함 → 강함 순서로 나열한다. 공급자·모델별 허용 값은 provider-utils의
 * effortLevels를 참고한다(예: Anthropic만 xhigh/max를 허용).
 */
export type EffortLevel = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** UI 표시 언어. 모든 i18n 딕셔너리(I18N, VIEW_I18N, NOTICE_I18N)가 이 키를 갖는다. */
export type Locale = "en" | "ko" | "ja";

/** Bedrock 인증 방식: AWS 프로필(SSO·Roles Anywhere, PC 전용) 또는 API 키(베어러 토큰). */
export type BedrockAuthMode = "profile" | "apiKey";


// 플러그인 설정 타입
export interface GeminiAssistantSettings {  language: Locale;
  // Gemini API Key. 값은 메모리에만 있고, 저장되는 것은 아래 비밀 이름이다.
  geminiApiKey: string;
  /** Gemini API 키를 담은 비밀의 이름 (Obsidian 비밀 저장소) */
  geminiApiKeySecret: string;
  chatModel: string;
  embeddingModel: string;
  /**
   * 추론 강도. 모든 공급자에서 temperature를 대체한다.
   * effort를 지원하지 않는 모델에는 요청 시 생략되며, 그 경우 공급자 기본
   * 샘플링 설정이 적용된다.
   */
  effort: EffortLevel;
  systemPrompt: string;
  welcomeGreeting: string;
  autoAttachActiveNote: boolean;
  enabledSkills: string[];
  // 사용자가 직접 추가한 커스텀 스킬 목록 (A안: 설정에 저장)
  customSkills: CustomSkill[];
  // 대화 히스토리 저장 여부
  persistChat: boolean;
  // 템플릿 저장 폴더 경로
  templateFolder: string;
  // 채팅 영역 폰트 크기 (px)
  chatFontSize: number;
  // 파괴적 도구 실행 전 확인 모달 표시 여부
  confirmToolExecution: boolean;
  // 저장된 설정의 버전 (settings-migration.ts SETTINGS_VERSION)
  settingsVersion: number;
  // 마지막으로 보여 준 업데이트 안내 창의 버전 (UPDATE_NOTICE_VERSION)
  lastUpdateNotice: string;
  // MCP 도구 요청 타임아웃 (초)
  mcpTimeout: number;
  // 웹 클리퍼 저장 폴더 경로
  webClipFolder: string;

  // === AI 백엔드 통합 필드 ===
  /** AI 백엔드 선택 ("bedrock" | "gemini" | "openai" | "ollama" 4값 union) */
  aiBackend: "bedrock" | "gemini" | "openai" | "ollama";
  /** Bedrock API 키 (장기 베어러 토큰). 값은 메모리에만 있다 */
  bedrockApiKey: string;
  /** Bedrock API 키를 담은 비밀의 이름 */
  bedrockApiKeySecret: string;
  /**
   * 설정 탭에서 고른 Bedrock 인증 방식(PC). 고른 방식으로만 인증하고 다른 방식으로 넘어가지 않는다.
   * 1.0.0 이전 설정에는 없다 — resolveBedrockAuthMode 가 프로필 유무로 정한다.
   */
  bedrockAuthMode?: BedrockAuthMode;
  /** Roles Anywhere용 `~/.aws/config` 프로필 이름 (PC 전용, 1순위) */
  bedrockRolesAnywhereProfile: string;
  /** SSO용 `~/.aws/config` 프로필 이름 (PC 전용, 2순위) */
  bedrockSsoProfile: string;
  /** AWS 리전 (Bedrock) */
  awsRegion: string;
  /** Bedrock 채팅 모델 ID */
  bedrockChatModel: string;
  /** Bedrock 임베딩 모델 ID */
  bedrockEmbeddingModel: string;

  // === OpenAI 백엔드 필드 (Req 2.1) ===
  /** OpenAI API 키 (민감 정보, 기본 ""). 값은 메모리에만 있다 */
  openaiApiKey: string;
  /** OpenAI API 키를 담은 비밀의 이름 */
  openaiApiKeySecret: string;
  /** OpenAI 채팅 모델 ID (기본 "gpt-6-luna") */
  openaiChatModel: string;
  /** OpenAI 임베딩 모델 ID (기본 "text-embedding-3-large") */
  openaiEmbeddingModel: string;
  /** OpenAI 호환 base URL (선택, 기본 ""). 빈 값이면 공식 엔드포인트 사용 (Req 2.7) */
  openaiBaseUrl: string;

  // === Ollama 백엔드 필드 (Req 2.2) ===
  /** Ollama 서버 base URL (비민감, 기본 ""). 빈 값이면 http://localhost:11434 사용 (Req 2.9) */
  ollamaBaseUrl: string;
  /** Ollama 채팅 모델 ID (기본 "llama4") */
  ollamaChatModel: string;
  /** Ollama 임베딩 모델 ID (기본 "nomic-embed-text") */
  ollamaEmbeddingModel: string;

  // === Graph RAG 검색 설정 필드 ===
  /** 그래프 순회 탐색 깊이 (hop). 기본 1, 유효 범위 0~3 정수 (0이면 그래프 순회 비활성) */
  graphTraversalDepth: number;
  /** 단일 청크 최대 크기 (문자 수). 기본 2000, 최소 1 */
  chunkMaxSize: number;
  /** 인접 청크 겹침 크기 (문자 수). 기본 200, maxSize보다 작아야 함 */
  chunkOverlap: number;

  // === Second Brain Layer 설정 (옵트인) ===
  /** Second Brain Layer 설정 (기능 활성화·위키 폴더·스케줄러) (Req 1.7) */
  secondBrain: SecondBrainSettings;
}

// AI 클라이언트 공통 인터페이스 (GeminiClient, BedrockClient가 구현)
export interface IAiClient {
  /** 설정 변경 시 클라이언트 내부 설정 업데이트 */
  updateSettings(settings: GeminiAssistantSettings): void;
  /** 사용 가능한 모델 목록 반환. kind로 채팅/임베딩 목록을 구분 (optional, 기본 "chat", 하위 호환) */
  listModels(kind?: "chat" | "embedding"): Promise<ModelInfo[]>;
  /** 스트리밍 채팅 호출 */
  converse(
    messages: ConverseMessage[],
    tools: ToolDefinition[],
    onTextDelta?: (delta: string) => void,
    abortSignal?: AbortSignal,
    webSearch?: boolean
  ): Promise<ConverseResult>;
  /** 텍스트 임베딩 생성 */
  getEmbedding(text: string): Promise<number[]>;
  /** 경량 converse 호출 (분류, 요약 등 간단한 작업용). maxTokens 가 null 이면 모델의 최대 출력까지 받는다 */
  converseLight(
    prompt: string,
    systemPrompt: string,
    maxTokens?: number | null
  ): Promise<{ text: string }>;
  /**
   * 답하기 전에 모델의 실제 문맥 길이를 서버에 묻는다(선택). 서버가 길이를 정하는 Ollama 만 쓴다.
   * 실패해도 던지지 않는다 — 한도는 모델 이름으로 어림한다.
   */
  refreshContextWindow?(signal?: AbortSignal): Promise<void>;
}

/**
 * 로컬 자격증명 파일에서 읽은 값 중 구 사용자에게 적용하면 안 되는 것을 걸러낸다.
 *
 * 0.3.0 이전에는 인증 방식을 고를 수 있었다(`accessKey`가 기본값, `apiKey`, `profile`).
 * API 키 A를 저장한 뒤 다른 방식으로 바꾼 사용자는 A가 로컬 자격증명 파일에 그대로
 * 남는다(제거 UI가 없었다). 업그레이드 후 `{ ...raw, ...credentials }`로 병합하면
 * 남아 있던 A가 적용되고, 사용자가 마지막에 선택한 것은 A가 아니었는데도 모든 요청이
 * A 계정으로 나가 과금된다. 사용자는 알아차릴 단서가 없다.
 *
 * **허용 목록 방식으로 판정한다.** 구 설정이 `apiKey`였거나 인증 방식 키가 아예 없는
 * 경우(신규 설치)에만 로컬 키를 적용한다. `profile`·`accessKey`·알 수 없는 값은 모두
 * 차단한다 — 차단 목록으로 짜면 `accessKey`(구 기본값!) 같은 값을 빠뜨리기 쉽다.
 *
 * **`awsAuthMethod`를 raw에서 지운다(일회성 보장).** 이 키는 더 이상 읽히지 않지만
 * `data.json`에 남아 매 실행마다 다시 판정에 걸린다. 지우지 않으면 사용자가 새 키를
 * 입력해도 다음 실행에서 또 차단되어 영구 루프에 빠진다. 설정 화면은 매번 빈 칸으로
 * 보이고 오류는 "키를 입력하세요"라고만 하므로 원인을 찾을 수 없다.
 *
 * @param raw 저장 설정. 판정 후 폐기된 인증 방식 키를 제거한다(제자리 변경).
 * @param credentials 로컬 자격증명 파일에서 복호화한 값
 */
export function filterStaleCredentials(
  raw: { awsAuthMethod?: string; awsProfile?: string },
  credentials: Record<string, string>
): Record<string, string> {
  const method = raw.awsAuthMethod;
  // 판정에 쓴 뒤 즉시 제거한다 — 남기면 매 실행마다 같은 판정이 반복된다.
  delete raw.awsAuthMethod;
  delete raw.awsProfile;

  // 인증 방식 키가 없으면 신규 설치이거나 이미 정리된 설정이다.
  if (method === undefined) return credentials;
  // 구 설정이 apiKey였다면 그 키가 사용자가 마지막에 고른 것이다.
  if (method === "apiKey") return credentials;

  // profile·accessKey·알 수 없는 값 — 로컬에 남은 API 키는 사용자의 마지막 선택이 아니다.
  const filtered = { ...credentials };
  delete filtered.bedrockApiKey;
  return filtered;
}

/**
 * 저장된 설정(data.json)의 버전. 값만으로는 구별할 수 없는 1회 마이그레이션을 표시한다.
 * 1: 1.0.0 — 노트를 바꾸는 도구와 MCP 도구의 실행 확인을 기본으로 켰다.
 */
export const SETTINGS_VERSION = 1;

/** 업데이트 안내 창의 버전. 안내 내용을 바꿔 다시 보여 주려면 올린다(settings-migration.ts isUpdateNoticeDue). */
export const UPDATE_NOTICE_VERSION = "1.1.0";

export const DEFAULT_SETTINGS: GeminiAssistantSettings = {
  language: "en",
  geminiApiKey: "",
  geminiApiKeySecret: "",
  chatModel: "gemini-4-neon",
  embeddingModel: "gemini-embedding-2",
  // effort 기본값: 품질과 지연시간의 균형점
  effort: "medium",
  systemPrompt: "",
  welcomeGreeting: "",
  autoAttachActiveNote: true,
  // 내장 스킬은 항상 활성화되므로 기본 enabledSkills는 비워둔다(커스텀 스킬 id만 보관).
  enabledSkills: [],
  // 커스텀 스킬 기본값(비어 있음). 사용자가 설정에서 추가한다.
  customSkills: [],
  persistChat: true,
  templateFolder: "Templates",
  chatFontSize: 14,
  confirmToolExecution: true,
  settingsVersion: SETTINGS_VERSION,
  lastUpdateNotice: UPDATE_NOTICE_VERSION,
  mcpTimeout: 10,
  webClipFolder: "WebClips",
  // AI 백엔드 통합 기본값
  aiBackend: "bedrock",
  bedrockApiKey: "",
  bedrockApiKeySecret: "",
  bedrockRolesAnywhereProfile: "",
  bedrockSsoProfile: "",
  awsRegion: "us-east-1",
  bedrockChatModel: "global.openai.gpt-6-luna",
  bedrockEmbeddingModel: "",
  // OpenAI 백엔드 기본값 (2026-06 기준)
  openaiApiKey: "",
  openaiApiKeySecret: "",
  openaiChatModel: "gpt-6-luna",
  openaiEmbeddingModel: "text-embedding-3-large",
  openaiBaseUrl: "",
  // Ollama 백엔드 기본값 (2026-06 기준)
  ollamaBaseUrl: "",
  ollamaChatModel: "llama4",
  ollamaEmbeddingModel: "nomic-embed-text",
  // Graph RAG 검색 설정 기본값
  graphTraversalDepth: 1,
  chunkMaxSize: 2000,
  chunkOverlap: 200,
  // Second Brain Layer 기본값 (옵트인)
  secondBrain: DEFAULT_SECOND_BRAIN_SETTINGS,
};


/** 답 하나에서 쓴 도구 호출의 요약. 다음 턴과 다시 연 대화에서 모델이 이미 한 일을 알게 한다(chat-memory.ts). */
export interface ToolCallRecord {
  name: string;
  /** 입력 요약: 경로 또는 잘린 JSON */
  input: string;
  /** 실패한 호출이면 true. 성공이면 생략한다 */
  failed?: boolean;
  /** 결과가 문맥 한도로 잘려 모델이 앞부분만 받았으면 true */
  cut?: boolean;
  /** 문맥 한도로 실행하지 않은 호출이면 true. 쓴 도구로 세지 않는다 */
  skipped?: boolean;
  /** 결과 앞부분 */
  result: string;
}

// 채팅 메시지 타입
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  /** 어시스턴트 답에서 쓴 도구. 없으면 생략한다 — 예전 세션 파일도 그대로 읽힌다 */
  toolCalls?: ToolCallRecord[];
  /** 사용자 질문에 붙인 파일 경로. 내용은 남기지 않는다 */
  attachments?: string[];
  /** 답이 끝난 이유. 정상(done)이면 생략한다. 다시 열 때 한도 안내를 그린다 */
  end?: AgentLoopEnd;
  /** 답을 받다 실패한 오류 메시지. 다시 열 때 오류 안내를 그린다 */
  error?: string;
  /** Ollama 가 모델을 띄운 너무 작은 문맥 길이. 다시 열 때 문맥 한도 안내 대신 이 원인 경고를 그린다 */
  ollamaSmallContext?: number;
}

// 채팅 세션 타입 (다중 대화 관리)
export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

// 청크 단위 임베딩
// 긴 노트를 일정 크기로 분할한 텍스트 조각이며, 각 청크는 독립된 임베딩 벡터를 가진다.
export interface IndexChunk {
  /** 노트 내 청크 순번 (0부터 시작) */
  index: number;
  /** 청크 본문 (키워드 검색용) */
  text: string;
  /** 청크 임베딩 벡터 (빈 배열이면 임베딩 실패 또는 미생성) */
  embedding: number[];
  /** 임베딩 생성 실패 표시 (Req 3.6) */
  embedFailed?: boolean;

  // === 스키마 v2: 출처 정보 (모두 optional — v1 인덱스는 이 필드 없이 그대로 로드된다) ===
  /**
   * 이 청크를 덮는 가장 가까운 앞선 마크다운 헤딩. 없으면 생략된다.
   *
   * 검색 결과에 실어 보내면 모델이 `[[노트#헤딩]]`으로 인용할 수 있다. 노트 단위 인용은
   * "그 노트 어딘가"까지만 말해주므로 긴 노트에서는 사용자가 근거를 다시 찾아야 한다.
   */
  heading?: string;
  /** 본문(프론트매터 제외) 내 시작 오프셋. 출처 추적에 쓴다. */
  charStart?: number;
}

/**
 * 재인덱싱이 필요한 엔트리를 표시하는 lastModified 센티넬은 사용하지 않는다.
 * 대신 VaultIndexEntry.needsReindex 플래그를 쓴다 — lastModified를 0으로 덮으면
 * 그 값을 "수정 시각"으로 읽는 다른 기능(emerge의 최근 노트 선별 등)이 해당 노트를
 * 영구 과거로 취급해 결과에서 탈락시킨다.
 */

// 볼트 인덱스 항목
export interface VaultIndexEntry {
  // === 기존 필드 (하위 호환 유지) ===
  path: string;
  /** 레거시 노트 단위 임베딩 (마이그레이션/폴백용 유지) */
  embedding: number[];
  lastModified: number;
  title: string;
  excerpt: string;
  searchText?: string;

  // === 신규 필드 (모두 optional, 버전 없는 기존 직렬화 데이터와 타입 호환) ===
  /** 청크 집합 (Req 3) */
  chunks?: IndexChunk[];
  /** 아웃링크 경로 목록 — 볼트 내 존재하는 노트만, 중복 제거 (Req 1.1, 1.3) */
  outlinks?: string[];
  /** 백링크 경로 목록 — 중복 제거 (Req 1.2) */
  backlinks?: string[];
  /** 태그 목록 — 선행 # 제거, 중복 제거 (Req 2.1) */
  tags?: string[];
  /** 프론트매터 키-값 메타데이터 — tags와 분리된 별도 필드 (Req 2.2) */
  frontmatter?: Record<string, unknown>;
  /**
   * 재인덱싱이 필요한 엔트리 표시.
   * 임베딩을 하나도 확보하지 못했거나(API 실패) 임베딩 구성이 바뀌어 벡터를 폐기한
   * 경우 true가 되며, 인덱싱 최신성 판정에서 항상 "갱신 필요"로 취급된다.
   * lastModified는 실제 수정 시각을 유지하므로 최근 노트 선별 등 다른 기능이 영향받지 않는다.
   */
  needsReindex?: boolean;
}

/**
 * 인덱스 직렬화 스키마 버전 (Req 8.1).
 *
 * v2: IndexChunk에 heading/charStart를 추가했다. 두 필드 모두 optional이므로 v1 인덱스는
 * 재인덱싱 없이 그대로 로드되고, 출처 기능만 해당 청크에서 비활성된다. 임베딩을 다시
 * 만들 이유가 없는 변경에 전체 재임베딩(= 볼트 크기만큼의 API 비용)을 요구하지 않는다.
 *
 * v3: 벡터를 Float32 바이트의 base64 문자열로 적고, 첫 청크 벡터와 같은 노트 벡터는 적지 않는다.
 * 읽을 때는 숫자 배열(v2 이하)도 받으므로 다시 임베딩하지 않는다.
 */
export const CURRENT_INDEX_SCHEMA_VERSION = 3;

/** 저장 형식의 벡터. v3 부터 Float32 바이트의 base64 문자열이고, v2 이하 파일은 숫자 배열이다. */
export type StoredVector = string | number[];

/** 저장 형식의 청크. 벡터만 저장 형식이고 나머지는 IndexChunk 와 같다. */
export interface StoredChunk extends Omit<IndexChunk, "embedding"> {
  embedding?: StoredVector;
}

/** 저장 형식의 항목. 노트 벡터는 청크 벡터가 없을 때만 적는다. */
export interface StoredEntry extends Omit<VaultIndexEntry, "embedding" | "chunks"> {
  embedding?: StoredVector;
  chunks?: StoredChunk[];
}

// 인덱스 직렬화 스키마 (버전 포함)
export interface SerializedIndex {
  /** Index_Schema_Version (Req 8.1) */
  schemaVersion: number;
  /**
   * 인덱스를 생성한 임베딩 구성 시그니처(`{provider}:{modelId}`).
   * 로드 시 현재 설정과 비교해 임베딩 공간 변경을 감지한다. 시그니처가 다르면
   * 기존 벡터는 새 쿼리 벡터와 비교 불가하므로 인덱스를 무효로 취급한다.
   * (구버전 데이터에는 없으므로 optional)
   */
  embeddingSignature?: string;
  /**
   * 인덱스 벡터의 차원 수. 시그니처가 같아도 공급자가 차원을 바꾸는 경우를 잡는다.
   * (구버전 데이터에는 없으므로 optional)
   */
  embeddingDimension?: number;
  /** chunks/links/tags/frontmatter를 포함한 인덱스 항목 집합 */
  entries: StoredEntry[];
}

// Obsidian 제어 도구 정의
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  /** MCP 서버에서 온 도구일 때 그 서버 이름. 내장 도구에는 없다. */
  _mcpServer?: string;
  /** MCP 서버가 보고한 원래 도구 이름(접두어 없는 형태). */
  _mcpToolName?: string;
}

// Converse API 스트리밍 응답의 콘텐츠 블록
export interface ContentBlockText {
  type: "text";
  text: string;
  /** Gemini 3.x thought signature (텍스트 파트에서도 반환될 수 있음, 권장 보존) */
  thoughtSignature?: string;
}

export interface ContentBlockToolUse {
  type: "tool_use";
  toolUseId: string;
  name: string;
  input: Record<string, unknown>;
  /** Gemini 3.x thought signature (function calling 시 필수 보존) */
  thoughtSignature?: string;
}

export type ContentBlock = ContentBlockText | ContentBlockToolUse;

// converse() 호출 결과
export interface ConverseResult {
  contentBlocks: ContentBlock[];
  stopReason: string; // "end_turn" | "tool_use" 등
}

// Converse API 메시지 (도구 호출/결과 포함)
export interface ConverseMessage {
  role: "user" | "assistant";
  content: unknown[];
}

// 인덱싱 결과 (실패 상세 포함)
export interface IndexFailure {
  path: string;
  reason: string;
}

export interface IndexResult {
  processed: number;
  skipped: number;
  errors: IndexFailure[];
  /** 사용자가 멈췄으면 true. 남은 노트는 다음 색인이 이어 받는다. */
  isCancelled?: boolean;
}

/** 볼트 색인을 시작하기 전에 보여 줄 작업량 */
export interface IndexEstimate {
  /** 다시 색인할 노트 수 */
  notes: number;
  /** 임베딩 요청 수의 위쪽 어림. 내용이 같은 조각은 예전 벡터를 다시 써서 실제로는 더 적다 */
  requests: number;
  /** 보낼 글자 수로 어림한 토큰 수(CHARS_PER_TOKEN) */
  tokens: number;
}

// 모델 정보 (목록 조회 결과)
export interface ModelInfo {
  modelId: string;
  modelName: string;
  provider: string;
  isProfile: boolean; // 추론 프로파일 여부
}
