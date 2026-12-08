// 명령 팔레트 · 입력 모달 · Notice 다국어 레이블
//
// 설정 탭은 I18N(settings-tab.ts), 채팅 사이드바는 VIEW_I18N(chat-view-i18n.ts)이 담당한다.
// 이 파일은 그 둘에 속하지 않는 표면 — 명령 팔레트 이름, SecondBrainInputModal 필드,
// 상태바, 그리고 main.ts / vault-indexer.ts가 띄우는 Notice — 를 담는다.
//
// 이 문자열들은 한동안 한국어로 하드코딩돼 있었다. 언어를 en/ja로 두면 설정과 사이드바만
// 번역되고 명령 팔레트와 알림은 한국어로 남았다.

import type { Locale } from "./types";

/** 큰 수에 자릿점을 찍는다(1,234). 세 언어 모두 같은 표기를 쓴다. */
const formatCount = (value: number): string => value.toLocaleString("en-US");

/** 사용자가 꼭 읽어야 하는 알림(저장 중단, 안전 설정 변경)의 표시 시간. */
export const IMPORTANT_NOTICE_MS = 15000;

export const NOTICE_I18N = {
  en: {
    indexerNotReady: "The indexer is not ready yet",
    toolConfirmEnabled:
      "For safety, the assistant now asks before it creates, edits, deletes, or moves notes, or runs an MCP tool. You can turn this off in settings.",
    // ---- 업데이트 안내(1.0.0 이전에서 올라온 사용자에게 한 번). 항목은 쓴 순서대로 보인다 ----
    updateNotice: {
      title: "Agent LLMs 1.0.0 update",
      intro: "To focus on AI chat and the LLM wiki (knowledge base), this version removes some features and improves the rest.",
      removed: {
        heading: "Removed",
        items: {
          todo: "To-Do notes, daily retrospectives, and To-Do archive cleanup",
          plugins: "Recommended plugin suggestions (Code Styler, Tasks)",
        },
        note: "Your existing To-Do notes stay in your vault. Nothing was deleted.",
      },
      added: {
        heading: "New",
        items: {
          wikiLinks: "Suggest links across the wiki: connect wiki notes to the notes closest in meaning.",
          catchUp: "When the app starts, notes changed while it was closed are indexed automatically.",
          pauseIndex: "Vault indexing can be paused and resumed, and large vaults show the workload before starting.",
          diff: "The tool confirmation shows a preview of what will change.",
          cancelTools: "The stop button also cancels running tools and MCP calls.",
          history: "Chat history search covers whole conversations, and the model remembers tools it used in earlier turns.",
        },
      },
      changed: {
        heading: "Changed",
        items: {
          para: "P.A.R.A organization now proposes moves first and only applies the ones you approve. Moves can be undone.",
          confirm: "Tools that change notes, and MCP tools, ask before they run. You can turn this off in settings.",
          undo: "Undoing AI changes keeps links and open tabs intact.",
          index: "The index file is stored compressed, with a backup.",
          bedrockAuth: "Bedrock authentication is chosen with tabs (SSO / Roles Anywhere or API key) and uses only the chosen method. It no longer switches to the API key when a profile fails.",
        },
      },
      fixed: {
        heading: "Fixed",
        items: {
          tags: "Tag generation no longer erases the note body or text typed in the meantime.",
          indexFile: "An index file that fails to load is no longer overwritten with an empty index.",
          stop: "Stopping a reply no longer shows an error, and the partial answer is kept.",
          openai: "Models can be selected on OpenAI-compatible servers (vLLM, LM Studio, and others).",
          images: "External images in model replies are not loaded, so note content cannot leak through image URLs.",
        },
      },
      changelog: "Full changelog",
      ok: "Got it",
    },
    keychainImportFailed: "Saved API keys could not be moved into Obsidian's keychain. They remain where they were, and the move is retried on the next start. You can also select or create a secret for each key in settings.",
    // ---- 명령 팔레트 ----
    cmdOpenAssistant: "Open assistant",
    cmdIndexVault: "Index vault",
    cmdStopIndexVault: "Stop vault indexing",
    cmdCreateWikiNote: "Create wiki note",
    cmdUpdateIndex: "Update wiki index",
    cmdSynthesize: "Synthesize topic (synthesize)",
    cmdReconcile: "Check contradictions (reconcile)",
    cmdReconcileReview: "Review and apply contradictions (reconcile → apply)",
    cmdChallenge: "Challenge a claim (challenge)",
    cmdConnect: "Connect two topics (connect)",
    cmdEmerge: "Find recent patterns (emerge)",
    cmdArchitect: "Codebase architect (architect)",
    cmdKnowledgeGaps: "Refresh knowledge gap report",
    cmdDashboard: "Refresh and open Agent LLMs dashboard",
    cmdInboxTriage: "Inbox triage (title, move, tag suggestions)",
    cmdDecisions: "Extract decisions → ledger (decisions)",
    cmdCanonicalize: "Review duplicate candidates (canonical note and aliases)",
    cmdLinkSuggestions: "Suggest links (connect orphan and stub notes)",
    cmdWikiLinkSuggestions: "Suggest links across the wiki (connect wiki notes by meaning)",
    cmdReviewQueue: "Review queue (notes to revisit)",
    cmdRunScheduler: "Run Second Brain cleanup (scheduler)",

    // ---- 입력 모달 ----
    modalCreateWikiNote: "Create wiki note",
    modalSynthesize: "Synthesize topic (synthesize)",
    modalReconcile: "Check contradictions (reconcile)",
    modalReconcileReview: "Review and apply contradictions",
    modalChallenge: "Challenge a claim (challenge)",
    modalConnect: "Connect two topics (connect)",
    modalEmerge: "Find recent patterns (emerge)",
    modalArchitect: "Codebase architect (architect)",
    modalInboxTriage: "Inbox triage",
    modalDecisions: "Extract decisions",

    submitCreate: "Create",
    submitSynthesize: "Synthesize",
    submitReconcile: "Check",
    submitChallenge: "Challenge",
    submitConnect: "Connect",
    submitEmerge: "Find",
    submitArchitect: "Analyze",
    submitTriage: "Review",
    submitExtract: "Extract",
    submitCancel: "Cancel",

    fieldTitle: "Title",
    fieldTitlePlaceholder: "Note title",
    fieldBody: "Body",
    fieldBodyPlaceholder: "Note body",
    fieldTopic: "Topic",
    fieldTopicSynthesizePlaceholder: "Topic or tag to synthesize",
    fieldTopicReconcilePlaceholder: "Topic to check for contradictions",
    fieldTopicDecisionPlaceholder: "Topic to find decisions in",
    fieldClaim: "Claim",
    fieldClaimPlaceholder: "Claim to challenge",
    fieldTopicA: "Topic A",
    fieldTopicAPlaceholder: "First topic",
    fieldTopicB: "Topic B",
    fieldTopicBPlaceholder: "Second topic",
    fieldDays: "Recent days",
    fieldScanPath: "Scan path (leave empty for the whole vault)",
    fieldScanPathPlaceholder: "e.g. src",
    fieldFolder: "Folder",
    fieldFolderPlaceholder: "Folder to triage (e.g. Inbox)",

    // ---- 상태바 ----
    statusIndexing: (percent: number) => `Indexing... ${percent}%`,
    statusIndexDone: "Indexing complete ✓",
    statusIndexStopped: "Indexing stopped",

    // ---- Notice: Second Brain ----
    sbDisabled: "Second Brain is turned off. Enable it in settings and try again.",
    triageFolderRequired: "A folder path is required.",
    triageFailed: (reason: string) => `Inbox triage failed: ${reason}`,
    decisionTopicRequired: "A topic is required to find decisions.",
    decisionFailed: (reason: string) => `Decision extraction failed: ${reason}`,
    reconcileFailed: (reason: string) => `Contradiction check failed: ${reason}`,
    toolFailed: (tool: string, reason: string) => `Second Brain tool failed (${tool}): ${reason}`,
    gapsNone: "No structural gaps found.",
    gapsWritten: (count: number, path: string) => `Recorded ${count} knowledge gap(s) in the report: ${path}`,
    gapsFailed: (reason: string) => `Knowledge gap report failed: ${reason}`,
    dashboardUpdated: (count: number, path: string) =>
      `Bases dashboard updated (${count} item(s)): ${path}`,
    dashboardFailed: (reason: string) => `Bases dashboard failed: ${reason}`,
    reviewQueueEmpty: "Nothing to revisit right now.",
    schedulerBusy: "Second Brain cleanup is already running.",
    schedulerIndexNotReady: "Second Brain cleanup skipped: the vault index is empty or still being built. Index the vault, then run it again.",
    schedulerDone: "Second Brain cleanup ran (catalog, gap report, and Bases dashboard refreshed).",
    schedulerAllFailed: (steps: string) =>
      `Second Brain cleanup failed: every step failed (${steps}). Check the console log.`,
    schedulerPartial: (succeeded: number, failed: number, steps: string) =>
      `Second Brain cleanup partly failed: ${succeeded} succeeded, ${failed} failed (${steps}).`,
    schedulerFailed: (reason: string) => `Second Brain cleanup failed to run: ${reason}`,

    // ---- Notice: 세션 ----
    sessionRecovered: "The session file was corrupted and has been restored from the backup.",
    sessionRecoverFailed: "Could not restore the session file. Starting a new session.",

    // ---- Notice: 인덱싱 ----
    indexBusy: "Indexing is already running.",
    indexLoadFailed:
      "Could not read the index file, so it will not be saved over. Run \"Index vault\" to read it again, or rebuild it if it still fails.",
    legacyDataCopied: (count: number) =>
      `Copied ${count} data files to the new plugin ID. The old files (.bedrock-assistant-*, .assistant-kiro-*) are still there, and you can delete them yourself.`,
    indexSaveFailed:
      "Could not save the index file. If you close Obsidian now, indexing done since the last save is lost. Check free disk space, and for a very large vault try an embedding model with fewer dimensions.",
    indexCleaned: (removed: number) => `Index cleanup complete: ${removed} removed, no changed files`,
    indexUpToDate: "All files are up to date.",
    indexIncremental: (total: number, skipped: number) =>
      `Incremental indexing: ${total} file(s) (${skipped} skipped)`,
    indexEmbeddingUnavailable: "⚠️ Embedding model unavailable → indexing in keyword search mode",
    indexStartupDone: (indexed: number, failed: number) =>
      `Indexed ${indexed} notes that changed while Obsidian was closed${failed > 0 ? `, ${failed} failed` : ""}.`,
    indexStartupTooMany: (changes: number) =>
      `${changes} notes changed or disappeared since the last index. To avoid unexpected embedding costs they were not indexed automatically. Run "Index vault" when you are ready.`,
    indexDone: (summary: string) => `Indexing complete: ${summary}`,
    indexStopped: (summary: string) =>
      `Indexing stopped (${summary}). Run "Index vault" again to continue where it stopped.`,
    indexCountProcessed: (n: number) => `${n} processed`,
    indexCountUpToDate: (n: number) => `${n} up to date`,
    indexCountEmpty: (n: number) => `${n} empty`,
    indexCountRemoved: (n: number) => `${n} removed`,
    indexCountFailed: (n: number) => `${n} failed`,
    indexCountIncomplete: (n: number) => `${n} without embeddings (retried on the next indexing)`,
    indexConfirmTitle: "Index the vault?",
    indexConfirmBody: (notes: number, requests: number, tokens: number) =>
      `${formatCount(notes)} notes need indexing. This sends up to ${formatCount(requests)} embedding requests (about ${formatCount(tokens)} tokens) to your embedding provider.`,
    indexConfirmHint:
      "Unchanged parts reuse their saved vectors, so the real number is usually lower. You can stop at any time and continue later.",
    indexConfirmStart: "Start indexing",
    indexConfirmCancel: "Cancel",

    // ---- AI 백엔드 오류 ----
    // 채팅 뷰가 `error(e)`로 감싸 화면에 그대로 띄우므로 사용자에게 보이는 문구다.
    errNoApiKey: (backend: string) => `${backend} API key is not configured. Enter it in settings.`,
    errBedrockProfileAuth: (details: string) => `Bedrock AWS profile authentication failed: ${details}`,
    errBedrockNoProfile: "Bedrock AWS profile is empty. Enter a Roles Anywhere or SSO profile, or switch to the API key tab.",
    whatEmbedding: "embedding request",
    whatModelList: "model list lookup",
    whatRequest: "request",
    errNoEmbeddingModel: (backend: string) => `${backend} embedding model ID is not configured.`,
    errEmptyEmbeddingInput: "The text to embed is empty.",
    errNoEmbeddingVector: (backend: string) => `The ${backend} embedding response contains no valid vector.`,
    errNoResponseText: (backend: string) => `The ${backend} response contains no text.`,
    errNoResponseBody: (backend: string) => `The ${backend} response has no body to read.`,
    errTimeout: (backend: string, seconds: number) => `The ${backend} request timed out after ${seconds}s.`,
    errStreamFailed: (backend: string, reason: string) => `${backend} streaming failed: ${reason}`,
    errHttpStatus: (backend: string, what: string, status: number) =>
      `${backend} ${what} failed (HTTP ${status}).`,
    errEmbeddingUnparsable: (backend: string, model: string) =>
      `Could not parse the ${backend} embedding response (model=${model}).`,
    errTimeoutWhat: (backend: string, what: string, seconds: number) =>
      `The ${backend} ${what} timed out (${seconds}s).`,
    errServerUnreachable: (backend: string, url: string) =>
      `Cannot reach the ${backend} server (${url}). Check that ${backend} is running.`,
    errServerUnreachableDetail: (backend: string, url: string, reason: string) =>
      `Cannot reach the ${backend} server (${url}): ${reason}`,
    errApiHttp: (backend: string, status: number, detail: string) =>
      `${backend} API error (HTTP ${status}): ${detail}`,
    errStreamParseFailed: (backend: string, reason: string) =>
      `${backend} stream JSON parse failed: ${reason}`,
    // OpenAI HTTP 상태별 분류. `{backend} API {kind}{detail}` 형태로 조립된다.
    errKindUnauthorized: "authentication failed (401): check your API key",
    errKindForbidden: "forbidden (403)",
    errKindNotFound: "model or endpoint not found (404)",
    errKindBadRequest: "bad request (400)",
    errKindRateLimit: "rate limit exceeded (429)",
    errKindOther: (status: number) => `provider error (${status})`,

    // ---- MCP 설정 검증 오류 (설정 모달에 표시) ----
    mcpConfigNeedsServers: "An `mcpServers` object is required.",
    mcpConfigEmptyName: "An MCP server name cannot be empty.",
    mcpConfigNotObject: (name: string) => `The config for MCP server "${name}" must be an object.`,
    mcpConfigBadCommand: (name: string) => `"command" for MCP server "${name}" must be a non-empty string.`,
    mcpConfigBadArgs: (name: string) => `"args" for MCP server "${name}" must be an array of strings.`,
    mcpConfigBadEnv: (name: string) => `"env" for MCP server "${name}" must be an object of string values.`,
    mcpConfigBadDisabled: (name: string) => `"disabled" for MCP server "${name}" must be a boolean.`,

    // ---- Notice: 도구 실행 결과 ----
    // 도구의 반환 문자열은 LLM이 읽으므로 번역하지 않는다. 사용자에게 보이는 Notice만 번역한다.
    toolNoteCreated: (path: string) => `Note created: ${path}`,
    toolNotePatched: (path: string) => `Note partially updated: ${path}`,
    toolNoteEdited: (path: string) => `Note updated: ${path}`,
    toolNoteAppended: (path: string) => `Content appended: ${path}`,
    toolTemplateUpdated: (name: string) => `Template updated: ${name}`,
    toolTemplateCreated: (name: string) => `Template created: ${name}`,
    toolTemplateApplied: (path: string) => `Template applied: ${path}`,
    toolMoved: (kind: string, dest: string) => `${kind} moved: ${dest}`,
    toolDeleted: (kind: string, path: string) => `${kind} deleted: ${path}`,
    toolWikiNoteCreated: (path: string) => `Wiki note created: ${path}`,
    toolIndexUpdated: (count: number) => `Index catalog updated (${count} note(s))`,

    // ---- Notice: 웹 클리퍼 ----
  },

  ko: {
    indexerNotReady: "색인기가 아직 준비되지 않았습니다",
    toolConfirmEnabled:
      "안전을 위해 이제 AI 가 노트를 만들거나 고치거나 지우거나 옮기기 전, 그리고 MCP 도구를 실행하기 전에 묻습니다. 설정에서 끌 수 있습니다.",
    // ---- 업데이트 안내(1.0.0 이전에서 올라온 사용자에게 한 번). 항목은 쓴 순서대로 보인다 ----
    updateNotice: {
      title: "Agent LLMs 1.0.0 업데이트",
      intro: "AI 채팅과 LLM 위키(지식 베이스)에 집중하려고 일부 기능을 빼고, 나머지를 고치고 다듬었습니다.",
      removed: {
        heading: "뺀 기능",
        items: {
          todo: "To-Do 노트, 일일 회고, To-Do 아카이브 정리",
          plugins: "추천 플러그인 안내(Code Styler, Tasks)",
        },
        note: "볼트에 있던 To-Do 노트는 그대로 남아 있습니다. 지운 것은 없습니다.",
      },
      added: {
        heading: "새 기능",
        items: {
          wikiLinks: "위키 전체 링크 제안: 위키 노트를 의미가 가까운 노트와 잇습니다.",
          catchUp: "앱을 켜면 꺼져 있는 동안 바뀐 노트만 찾아 색인합니다.",
          pauseIndex: "볼트 색인을 멈췄다가 이어서 할 수 있고, 큰 볼트는 시작 전에 작업량을 보여 줍니다.",
          diff: "도구 실행 확인 창에서 바뀔 내용을 미리 봅니다.",
          cancelTools: "중지 버튼이 실행 중인 도구와 MCP 호출도 멈춥니다.",
          history: "대화 기록 검색이 대화 전체를 찾고, 모델이 지난 턴에 쓴 도구를 기억합니다.",
        },
      },
      changed: {
        heading: "바뀐 점",
        items: {
          para: "P.A.R.A 정리는 이동할 곳을 먼저 보여 주고, 승인한 것만 옮깁니다. 옮긴 것은 되돌릴 수 있습니다.",
          confirm: "노트를 바꾸는 도구와 MCP 도구는 실행 전에 묻습니다. 설정에서 끌 수 있습니다.",
          undo: "AI 변경 되돌리기가 링크와 열린 탭을 지킵니다.",
          index: "색인 파일을 압축해 저장하고 백업을 둡니다.",
          bedrockAuth: "Bedrock 인증은 탭(SSO / Roles Anywhere 또는 API 키)으로 고르고, 고른 방식으로만 인증합니다. 프로필이 실패해도 더는 API 키로 넘어가지 않습니다.",
        },
      },
      fixed: {
        heading: "고친 점",
        items: {
          tags: "태그 생성이 본문이나 그사이 입력한 글을 덮어쓰지 않습니다.",
          indexFile: "색인 파일을 읽지 못해도 빈 색인으로 덮어쓰지 않습니다.",
          stop: "답을 멈춰도 오류가 뜨지 않고, 받던 답이 남습니다.",
          openai: "OpenAI 호환 서버(vLLM, LM Studio 등)에서 모델을 고를 수 있습니다.",
          images: "모델 답변의 외부 이미지를 불러오지 않아, 노트 내용이 이미지 주소로 새어 나가지 않습니다.",
        },
      },
      changelog: "전체 변경 내역",
      ok: "확인",
    },
    keychainImportFailed: "저장된 API 키를 Obsidian 키체인으로 옮기지 못했습니다. 키는 원래 자리에 그대로 있으며 다음 실행 때 다시 시도합니다. 설정에서 키마다 비밀을 직접 고르거나 만들 수도 있습니다.",
    // ---- 명령 팔레트 ----
    cmdOpenAssistant: "어시스턴트 열기",
    cmdIndexVault: "볼트 인덱싱",
    cmdStopIndexVault: "볼트 인덱싱 멈추기",
    cmdCreateWikiNote: "위키 노트 생성",
    cmdUpdateIndex: "위키 인덱스 갱신",
    cmdSynthesize: "주제 종합 (synthesize)",
    cmdReconcile: "모순 점검 (reconcile)",
    cmdReconcileReview: "모순 검토 및 반영 (reconcile → apply)",
    cmdChallenge: "주장 반박 (challenge)",
    cmdConnect: "두 주제 연결 (connect)",
    cmdEmerge: "최근 패턴 발견 (emerge)",
    cmdArchitect: "코드베이스 아키텍트 (architect)",
    cmdKnowledgeGaps: "지식 공백 리포트 갱신",
    cmdDashboard: "Agent LLMs 대시보드 갱신 및 열기",
    cmdInboxTriage: "Inbox 검토 (제목·이동·태그 제안)",
    cmdDecisions: "결정 추출 → 원장 (decisions)",
    cmdCanonicalize: "중복 후보 검토 (정본·별칭 정리)",
    cmdLinkSuggestions: "링크 제안 (고아·스텁 노트 연결)",
    cmdWikiLinkSuggestions: "위키 전체 링크 제안 (의미가 가까운 위키 노트 연결)",
    cmdReviewQueue: "복습 큐 (다시 볼 노트)",
    cmdRunScheduler: "Second Brain 정리 실행 (스케줄러)",

    // ---- 입력 모달 ----
    modalCreateWikiNote: "위키 노트 생성",
    modalSynthesize: "주제 종합 (synthesize)",
    modalReconcile: "모순 점검 (reconcile)",
    modalReconcileReview: "모순 검토 및 반영",
    modalChallenge: "주장 반박 (challenge)",
    modalConnect: "두 주제 연결 (connect)",
    modalEmerge: "최근 패턴 발견 (emerge)",
    modalArchitect: "코드베이스 아키텍트 (architect)",
    modalInboxTriage: "Inbox 검토",
    modalDecisions: "결정 추출",

    submitCreate: "생성",
    submitSynthesize: "종합",
    submitReconcile: "점검",
    submitChallenge: "반박",
    submitConnect: "연결",
    submitEmerge: "발견",
    submitArchitect: "분석",
    submitTriage: "검토",
    submitExtract: "추출",
    submitCancel: "취소",

    fieldTitle: "제목",
    fieldTitlePlaceholder: "노트 제목",
    fieldBody: "본문",
    fieldBodyPlaceholder: "노트 본문",
    fieldTopic: "주제",
    fieldTopicSynthesizePlaceholder: "종합할 주제/태그",
    fieldTopicReconcilePlaceholder: "모순을 점검할 주제",
    fieldTopicDecisionPlaceholder: "결정을 찾을 주제",
    fieldClaim: "주장",
    fieldClaimPlaceholder: "검토(반박)할 주장",
    fieldTopicA: "주제 A",
    fieldTopicAPlaceholder: "첫 번째 주제",
    fieldTopicB: "주제 B",
    fieldTopicBPlaceholder: "두 번째 주제",
    fieldDays: "최근 일수",
    fieldScanPath: "스캔 경로 (비우면 볼트 전체)",
    fieldScanPathPlaceholder: "예: src",
    fieldFolder: "폴더",
    fieldFolderPlaceholder: "정리할 폴더 (예: Inbox)",

    // ---- 상태바 ----
    statusIndexing: (percent: number) => `인덱싱 중... ${percent}%`,
    statusIndexDone: "인덱싱 완료 ✓",
    statusIndexStopped: "인덱싱 멈춤",

    // ---- Notice: Second Brain ----
    sbDisabled: "Second Brain 기능이 비활성 상태입니다. 설정에서 활성화한 뒤 다시 시도해 주세요.",
    triageFolderRequired: "정리할 폴더 경로가 필요합니다.",
    triageFailed: (reason: string) => `Inbox 검토 실패: ${reason}`,
    decisionTopicRequired: "결정을 찾을 주제가 필요합니다.",
    decisionFailed: (reason: string) => `결정 추출 실패: ${reason}`,
    reconcileFailed: (reason: string) => `모순 점검 실패: ${reason}`,
    toolFailed: (tool: string, reason: string) => `Second Brain 도구 실행 실패 (${tool}): ${reason}`,
    gapsNone: "구조적 공백이 발견되지 않았습니다.",
    gapsWritten: (count: number, path: string) => `지식 공백 ${count}건을 리포트에 기록했습니다: ${path}`,
    gapsFailed: (reason: string) => `지식 공백 리포트 실패: ${reason}`,
    dashboardUpdated: (count: number, path: string) =>
      `Bases 대시보드를 갱신했습니다 (${count}건): ${path}`,
    dashboardFailed: (reason: string) => `Bases 대시보드 갱신 실패: ${reason}`,
    reviewQueueEmpty: "지금 다시 볼 노트가 없습니다.",
    schedulerBusy: "Second Brain 정리가 이미 진행 중입니다.",
    schedulerIndexNotReady: "볼트 색인이 비어 있거나 색인하는 중이라 Second Brain 정리를 건너뛰었습니다. 볼트를 색인한 뒤 다시 실행하세요.",
    schedulerDone: "Second Brain 정리(catalog·공백 리포트·Bases 대시보드 갱신)를 실행했습니다.",
    schedulerAllFailed: (steps: string) =>
      `Second Brain 정리 실패: 모든 단계가 실패했습니다 (${steps}). 콘솔 로그를 확인해 주세요.`,
    schedulerPartial: (succeeded: number, failed: number, steps: string) =>
      `Second Brain 정리 일부 실패: ${succeeded}개 성공, ${failed}개 실패 (${steps}).`,
    schedulerFailed: (reason: string) => `Second Brain 정리 실행 실패: ${reason}`,

    // ---- Notice: 세션 ----
    sessionRecovered: "세션 파일이 손상되어 백업에서 복구했습니다.",
    sessionRecoverFailed: "세션 파일 복구에 실패했습니다. 새로운 세션으로 시작합니다.",

    // ---- Notice: 인덱싱 ----
    indexBusy: "인덱싱이 이미 진행 중입니다.",
    indexLoadFailed:
      "색인 파일을 읽지 못해, 덮어쓰지 않도록 저장을 멈췄습니다. \"볼트 인덱싱\"을 실행하면 다시 읽어 보고, 그래도 안 되면 새로 만듭니다.",
    legacyDataCopied: (count: number) =>
      `기존 데이터 ${count}건을 새 플러그인 ID로 복사했습니다. 구 파일(.bedrock-assistant-*, .assistant-kiro-*)은 남아 있으니 수동으로 지워도 됩니다.`,
    indexSaveFailed:
      "색인 파일을 저장하지 못했습니다. 지금 닫으면 마지막 저장 뒤의 색인 작업이 사라집니다. 저장 공간을 확인하고, 볼트가 아주 크면 차원이 작은 임베딩 모델을 써 보세요.",
    indexCleaned: (removed: number) => `인덱스 정리 완료: ${removed}개 삭제됨, 변경 파일 없음`,
    indexUpToDate: "모든 파일이 최신 상태입니다.",
    indexIncremental: (total: number, skipped: number) =>
      `인크리멘털 인덱싱: ${total}개 파일 (${skipped}개 스킵)`,
    indexEmbeddingUnavailable: "⚠️ 임베딩 모델 접근 불가 → 키워드 검색 모드로 인덱싱",
    indexStartupDone: (indexed: number, failed: number) =>
      `Obsidian 이 꺼져 있는 동안 바뀐 노트 ${indexed}개를 색인했습니다${failed > 0 ? ` (${failed}개 실패)` : ""}.`,
    indexStartupTooMany: (changes: number) =>
      `지난 색인 뒤 노트 ${changes}개가 바뀌거나 사라졌습니다. 예상하지 못한 임베딩 비용을 막으려고 저절로 색인하지 않았습니다. 준비되면 "볼트 인덱싱"을 실행하세요.`,
    indexDone: (summary: string) => `인덱싱 완료: ${summary}`,
    indexStopped: (summary: string) =>
      `인덱싱을 멈췄습니다 (${summary}). "볼트 인덱싱"을 다시 실행하면 멈춘 곳부터 이어서 합니다.`,
    indexCountProcessed: (n: number) => `${n}개 처리`,
    indexCountUpToDate: (n: number) => `${n}개 최신`,
    indexCountEmpty: (n: number) => `${n}개 빈 파일`,
    indexCountRemoved: (n: number) => `${n}개 삭제 정리`,
    indexCountFailed: (n: number) => `${n}개 실패`,
    indexCountIncomplete: (n: number) => `${n}개 임베딩 미완료(다음 인덱싱에서 재시도)`,
    indexConfirmTitle: "볼트를 인덱싱할까요?",
    indexConfirmBody: (notes: number, requests: number, tokens: number) =>
      `노트 ${formatCount(notes)}개를 인덱싱합니다. 임베딩 요청을 최대 ${formatCount(requests)}번(약 ${formatCount(tokens)}토큰) 보냅니다.`,
    indexConfirmHint:
      "바뀌지 않은 부분은 저장된 벡터를 다시 쓰므로 실제 요청은 보통 이보다 적습니다. 도중에 멈추고 나중에 이어서 할 수 있습니다.",
    indexConfirmStart: "인덱싱 시작",
    indexConfirmCancel: "취소",

    // ---- AI 백엔드 오류 ----
    errNoApiKey: (backend: string) => `${backend} API 키가 설정되지 않았습니다. 설정에서 API 키를 입력하세요.`,
    errBedrockProfileAuth: (details: string) => `Bedrock AWS 프로필 인증 실패: ${details}`,
    errBedrockNoProfile: "Bedrock AWS 프로필이 비어 있습니다. Roles Anywhere 또는 SSO 프로필을 입력하거나 API 키 탭으로 바꾸세요.",
    whatEmbedding: "임베딩 요청",
    whatModelList: "모델 목록 조회",
    whatRequest: "요청",
    errNoEmbeddingModel: (backend: string) => `${backend} 임베딩 모델 ID가 설정되지 않았습니다.`,
    errEmptyEmbeddingInput: "임베딩할 입력 텍스트가 비어 있습니다.",
    errNoEmbeddingVector: (backend: string) => `${backend} 임베딩 응답에 유효한 벡터가 없습니다.`,
    errNoResponseText: (backend: string) => `${backend} 응답에 텍스트가 없습니다.`,
    errNoResponseBody: (backend: string) => `${backend} 응답 본문을 읽을 수 없습니다.`,
    errTimeout: (backend: string, seconds: number) => `${backend} 요청이 시간 초과되었습니다(${seconds}초).`,
    errStreamFailed: (backend: string, reason: string) => `${backend} 스트리밍 처리 실패: ${reason}`,
    errHttpStatus: (backend: string, what: string, status: number) =>
      `${backend} ${what} 실패 (HTTP ${status}).`,
    errEmbeddingUnparsable: (backend: string, model: string) =>
      `${backend} 임베딩 응답을 해석할 수 없습니다 (model=${model}).`,
    errTimeoutWhat: (backend: string, what: string, seconds: number) =>
      `${backend} ${what} 시간 초과(${seconds}초).`,
    errServerUnreachable: (backend: string, url: string) =>
      `${backend} 서버에 접속할 수 없습니다 (${url}). ${backend}가 실행 중인지 확인하세요.`,
    errServerUnreachableDetail: (backend: string, url: string, reason: string) =>
      `${backend} 서버에 접속할 수 없습니다 (${url}): ${reason}`,
    errApiHttp: (backend: string, status: number, detail: string) =>
      `${backend} API 오류 (HTTP ${status}): ${detail}`,
    errStreamParseFailed: (backend: string, reason: string) =>
      `${backend} 스트림 JSON 파싱 실패: ${reason}`,
    errKindUnauthorized: "인증 실패(401): API 키를 확인하세요",
    errKindForbidden: "권한 없음(403)",
    errKindNotFound: "모델 또는 엔드포인트를 찾을 수 없습니다(404)",
    errKindBadRequest: "잘못된 요청(400)",
    errKindRateLimit: "요청 한도 초과(429)",
    errKindOther: (status: number) => `공급자 오류(${status})`,

    // ---- MCP 설정 검증 오류 (설정 모달에 표시) ----
    mcpConfigNeedsServers: "mcpServers 객체가 필요합니다.",
    mcpConfigEmptyName: "MCP 서버 이름은 비어 있을 수 없습니다.",
    mcpConfigNotObject: (name: string) => `MCP 서버 "${name}" 설정은 객체여야 합니다.`,
    mcpConfigBadCommand: (name: string) => `MCP 서버 "${name}"의 command는 비어 있지 않은 문자열이어야 합니다.`,
    mcpConfigBadArgs: (name: string) => `MCP 서버 "${name}"의 args는 문자열 배열이어야 합니다.`,
    mcpConfigBadEnv: (name: string) => `MCP 서버 "${name}"의 env는 문자열 값 객체여야 합니다.`,
    mcpConfigBadDisabled: (name: string) => `MCP 서버 "${name}"의 disabled는 boolean이어야 합니다.`,

    // ---- Notice: 도구 실행 결과 ----
    toolNoteCreated: (path: string) => `노트 생성됨: ${path}`,
    toolNotePatched: (path: string) => `노트 부분 수정됨: ${path}`,
    toolNoteEdited: (path: string) => `노트 수정됨: ${path}`,
    toolNoteAppended: (path: string) => `내용 추가됨: ${path}`,
    toolTemplateUpdated: (name: string) => `템플릿 수정됨: ${name}`,
    toolTemplateCreated: (name: string) => `템플릿 생성됨: ${name}`,
    toolTemplateApplied: (path: string) => `템플릿 적용됨: ${path}`,
    toolMoved: (kind: string, dest: string) => `${kind} 이동됨: ${dest}`,
    toolDeleted: (kind: string, path: string) => `${kind} 삭제됨: ${path}`,
    toolWikiNoteCreated: (path: string) => `위키 노트 생성됨: ${path}`,
    toolIndexUpdated: (count: number) => `인덱스 카탈로그 갱신됨 (${count}개 노트)`,

    // ---- Notice: 웹 클리퍼 ----
  },

  ja: {
    indexerNotReady: "インデクサーはまだ準備できていません",
    toolConfirmEnabled:
      "安全のため、AIがノートを作成・編集・削除・移動する前と、MCPツールを実行する前に確認するようにしました。設定でオフにできます。",
    // ---- アップデートのお知らせ(1.0.0 より前からの更新時に一度だけ)。項目は書いた順に表示される ----
    updateNotice: {
      title: "Agent LLMs 1.0.0 アップデート",
      intro: "AIチャットとLLM Wiki(ナレッジベース)に集中するため、一部の機能を削除し、ほかの機能を修正・改善しました。",
      removed: {
        heading: "削除した機能",
        items: {
          todo: "To-Doノート、日次の振り返り、To-Doアーカイブの整理",
          plugins: "おすすめプラグインの案内(Code Styler、Tasks)",
        },
        note: "ボルトにあるTo-Doノートはそのまま残っています。削除したものはありません。",
      },
      added: {
        heading: "新機能",
        items: {
          wikiLinks: "Wiki全体のリンク提案: Wikiノートを意味の近いノートとつなぎます。",
          catchUp: "アプリを起動すると、閉じている間に変わったノートだけをインデックスします。",
          pauseIndex: "ボルトのインデックスを一時停止して再開でき、大きなボルトでは開始前に作業量を表示します。",
          diff: "ツール実行の確認画面で、変更内容をプレビューできます。",
          cancelTools: "停止ボタンで実行中のツールとMCP呼び出しも止まります。",
          history: "会話履歴の検索が会話全体を対象にし、モデルが前のターンで使ったツールを覚えています。",
        },
      },
      changed: {
        heading: "変更点",
        items: {
          para: "P.A.R.A整理は移動先を先に提案し、承認したものだけを移動します。移動は元に戻せます。",
          confirm: "ノートを変更するツールとMCPツールは、実行前に確認します。設定でオフにできます。",
          undo: "AIの変更を元に戻すとき、リンクと開いているタブを保ちます。",
          index: "インデックスファイルを圧縮して保存し、バックアップを残します。",
          bedrockAuth: "Bedrock認証はタブ(SSO / Roles AnywhereまたはAPIキー)で選び、選んだ方式だけで認証します。プロファイルが失敗してもAPIキーに切り替えません。",
        },
      },
      fixed: {
        heading: "修正点",
        items: {
          tags: "タグ生成が本文や待っている間に入力した文章を上書きしなくなりました。",
          indexFile: "インデックスファイルを読み込めなくても、空のインデックスで上書きしません。",
          stop: "応答を止めてもエラーが出ず、受信中の回答が残ります。",
          openai: "OpenAI互換サーバー(vLLM、LM Studioなど)でモデルを選べます。",
          images: "モデルの回答にある外部画像を読み込まないため、ノートの内容が画像のURLから外に漏れません。",
        },
      },
      changelog: "すべての変更履歴",
      ok: "OK",
    },
    keychainImportFailed: "保存済みのAPIキーをObsidianのキーチェーンに移せませんでした。キーは元の場所に残っており、次回の起動時に再試行します。設定でキーごとにシークレットを選択または作成することもできます。",
    // ---- 명령 팔레트 ----
    cmdOpenAssistant: "アシスタントを開く",
    cmdIndexVault: "ボルトをインデックス",
    cmdStopIndexVault: "ボルトのインデックスを中止",
    cmdCreateWikiNote: "Wikiノートを作成",
    cmdUpdateIndex: "Wikiインデックスを更新",
    cmdSynthesize: "トピックを統合 (synthesize)",
    cmdReconcile: "矛盾をチェック (reconcile)",
    cmdReconcileReview: "矛盾をレビューして反映 (reconcile → apply)",
    cmdChallenge: "主張に反論 (challenge)",
    cmdConnect: "2つのトピックを接続 (connect)",
    cmdEmerge: "最近のパターンを発見 (emerge)",
    cmdArchitect: "コードベースアーキテクト (architect)",
    cmdKnowledgeGaps: "知識ギャップレポートを更新",
    cmdDashboard: "Agent LLMsダッシュボードを更新して開く",
    cmdInboxTriage: "Inbox整理 (タイトル・移動・タグの提案)",
    cmdDecisions: "決定を抽出 → 台帳 (decisions)",
    cmdCanonicalize: "重複候補をレビュー (正本・エイリアス整理)",
    cmdLinkSuggestions: "リンク提案 (孤立・スタブノートの接続)",
    cmdWikiLinkSuggestions: "Wiki全体のリンク提案 (意味の近いWikiノートを接続)",
    cmdReviewQueue: "復習キュー (見直すノート)",
    cmdRunScheduler: "Second Brain整理を実行 (スケジューラ)",

    // ---- 입력 모달 ----
    modalCreateWikiNote: "Wikiノートを作成",
    modalSynthesize: "トピックを統合 (synthesize)",
    modalReconcile: "矛盾をチェック (reconcile)",
    modalReconcileReview: "矛盾をレビューして反映",
    modalChallenge: "主張に反論 (challenge)",
    modalConnect: "2つのトピックを接続 (connect)",
    modalEmerge: "最近のパターンを発見 (emerge)",
    modalArchitect: "コードベースアーキテクト (architect)",
    modalInboxTriage: "Inbox整理",
    modalDecisions: "決定を抽出",

    submitCreate: "作成",
    submitSynthesize: "統合",
    submitReconcile: "チェック",
    submitChallenge: "反論",
    submitConnect: "接続",
    submitEmerge: "発見",
    submitArchitect: "分析",
    submitTriage: "整理",
    submitExtract: "抽出",
    submitCancel: "キャンセル",

    fieldTitle: "タイトル",
    fieldTitlePlaceholder: "ノートのタイトル",
    fieldBody: "本文",
    fieldBodyPlaceholder: "ノートの本文",
    fieldTopic: "トピック",
    fieldTopicSynthesizePlaceholder: "統合するトピック/タグ",
    fieldTopicReconcilePlaceholder: "矛盾をチェックするトピック",
    fieldTopicDecisionPlaceholder: "決定を探すトピック",
    fieldClaim: "主張",
    fieldClaimPlaceholder: "検討(反論)する主張",
    fieldTopicA: "トピック A",
    fieldTopicAPlaceholder: "1つ目のトピック",
    fieldTopicB: "トピック B",
    fieldTopicBPlaceholder: "2つ目のトピック",
    fieldDays: "直近の日数",
    fieldScanPath: "スキャンパス (空ならボルト全体)",
    fieldScanPathPlaceholder: "例: src",
    fieldFolder: "フォルダ",
    fieldFolderPlaceholder: "整理するフォルダ (例: Inbox)",

    // ---- 상태바 ----
    statusIndexing: (percent: number) => `インデックス中... ${percent}%`,
    statusIndexDone: "インデックス完了 ✓",
    statusIndexStopped: "インデックス中止",

    // ---- Notice: Second Brain ----
    sbDisabled: "Second Brain機能が無効です。設定で有効にしてから再度お試しください。",
    triageFolderRequired: "整理するフォルダのパスが必要です。",
    triageFailed: (reason: string) => `Inbox整理に失敗しました: ${reason}`,
    decisionTopicRequired: "決定を探すトピックが必要です。",
    decisionFailed: (reason: string) => `決定の抽出に失敗しました: ${reason}`,
    reconcileFailed: (reason: string) => `矛盾チェックに失敗しました: ${reason}`,
    toolFailed: (tool: string, reason: string) => `Second Brainツールの実行に失敗しました (${tool}): ${reason}`,
    gapsNone: "構造的なギャップは見つかりませんでした。",
    gapsWritten: (count: number, path: string) => `知識ギャップ${count}件をレポートに記録しました: ${path}`,
    gapsFailed: (reason: string) => `知識ギャップレポートに失敗しました: ${reason}`,
    dashboardUpdated: (count: number, path: string) =>
      `Basesダッシュボードを更新しました (${count}件): ${path}`,
    dashboardFailed: (reason: string) => `Basesダッシュボードの更新に失敗しました: ${reason}`,
    reviewQueueEmpty: "今見直すノートはありません。",
    schedulerBusy: "Second Brain整理はすでに実行中です。",
    schedulerIndexNotReady: "ボルトのインデックスが空か作成中のため、Second Brain整理をスキップしました。ボルトをインデックスしてから再実行してください。",
    schedulerDone: "Second Brain整理(カタログ・ギャップレポート・Basesダッシュボードの更新)を実行しました。",
    schedulerAllFailed: (steps: string) =>
      `Second Brain整理に失敗しました: すべてのステップが失敗しました (${steps})。コンソールログを確認してください。`,
    schedulerPartial: (succeeded: number, failed: number, steps: string) =>
      `Second Brain整理が一部失敗しました: ${succeeded}件成功、${failed}件失敗 (${steps})。`,
    schedulerFailed: (reason: string) => `Second Brain整理の実行に失敗しました: ${reason}`,

    // ---- Notice: 세션 ----
    sessionRecovered: "セッションファイルが破損していたためバックアップから復元しました。",
    sessionRecoverFailed: "セッションファイルの復元に失敗しました。新しいセッションを開始します。",

    // ---- Notice: 인덱싱 ----
    indexBusy: "インデックス処理はすでに実行中です。",
    indexLoadFailed:
      "インデックスファイルを読み込めなかったため、上書きしないよう保存を止めました。「ボルトをインデックス」を実行すると再度読み込み、それでも失敗した場合は作り直します。",
    legacyDataCopied: (count: number) =>
      `既存のデータ${count}件を新しいプラグイン ID にコピーしました。旧ファイル（.bedrock-assistant-*, .assistant-kiro-*）は残っているので、手動で削除してかまいません。`,
    indexSaveFailed:
      "インデックスファイルを保存できませんでした。このまま閉じると、最後の保存以降のインデックス作業は失われます。空き容量を確認し、ボールトが非常に大きい場合は次元数の少ない埋め込みモデルを試してください。",
    indexCleaned: (removed: number) => `インデックス整理完了: ${removed}件削除、変更ファイルなし`,
    indexUpToDate: "すべてのファイルが最新です。",
    indexIncremental: (total: number, skipped: number) =>
      `増分インデックス: ${total}件のファイル (${skipped}件スキップ)`,
    indexEmbeddingUnavailable: "⚠️ 埋め込みモデルにアクセスできません → キーワード検索モードでインデックス",
    indexStartupDone: (indexed: number, failed: number) =>
      `Obsidian を閉じている間に変更されたノート${indexed}件をインデックスしました${failed > 0 ? `（${failed}件失敗）` : ""}。`,
    indexStartupTooMany: (changes: number) =>
      `前回のインデックス以降に${changes}件のノートが変更または削除されました。予期しない埋め込みコストを避けるため自動ではインデックスしていません。準備ができたら「ボルトをインデックス」を実行してください。`,
    indexDone: (summary: string) => `インデックス完了: ${summary}`,
    indexStopped: (summary: string) =>
      `インデックスを中止しました（${summary}）。「ボルトをインデックス」を再実行すると中止したところから続けます。`,
    indexCountProcessed: (n: number) => `${n}件処理`,
    indexCountUpToDate: (n: number) => `${n}件最新`,
    indexCountEmpty: (n: number) => `${n}件空ファイル`,
    indexCountRemoved: (n: number) => `${n}件削除`,
    indexCountFailed: (n: number) => `${n}件失敗`,
    indexCountIncomplete: (n: number) => `${n}件埋め込み未完了（次回のインデックスで再試行）`,
    indexConfirmTitle: "ボルトをインデックスしますか？",
    indexConfirmBody: (notes: number, requests: number, tokens: number) =>
      `${formatCount(notes)}件のノートをインデックスします。埋め込みリクエストを最大${formatCount(requests)}回（約${formatCount(tokens)}トークン）送信します。`,
    indexConfirmHint:
      "変更されていない部分は保存済みのベクトルを再利用するため、実際のリクエストは通常これより少なくなります。途中で中止して、後で続きから再開できます。",
    indexConfirmStart: "インデックスを開始",
    indexConfirmCancel: "キャンセル",

    // ---- AI 백엔드 오류 ----
    errNoApiKey: (backend: string) => `${backend} APIキーが設定されていません。設定でAPIキーを入力してください。`,
    errBedrockProfileAuth: (details: string) => `Bedrock AWSプロファイル認証に失敗しました: ${details}`,
    errBedrockNoProfile: "Bedrock AWSプロファイルが空です。Roles AnywhereまたはSSOプロファイルを入力するか、APIキータブに切り替えてください。",
    whatEmbedding: "埋め込みリクエスト",
    whatModelList: "モデル一覧の取得",
    whatRequest: "リクエスト",
    errNoEmbeddingModel: (backend: string) => `${backend} 埋め込みモデルIDが設定されていません。`,
    errEmptyEmbeddingInput: "埋め込む入力テキストが空です。",
    errNoEmbeddingVector: (backend: string) => `${backend} 埋め込みレスポンスに有効なベクトルがありません。`,
    errNoResponseText: (backend: string) => `${backend} レスポンスにテキストがありません。`,
    errNoResponseBody: (backend: string) => `${backend} レスポンス本文を読み取れません。`,
    errTimeout: (backend: string, seconds: number) => `${backend} リクエストがタイムアウトしました(${seconds}秒)。`,
    errStreamFailed: (backend: string, reason: string) => `${backend} ストリーミング処理に失敗しました: ${reason}`,
    errHttpStatus: (backend: string, what: string, status: number) =>
      `${backend} ${what}に失敗しました (HTTP ${status})。`,
    errEmbeddingUnparsable: (backend: string, model: string) =>
      `${backend} 埋め込みレスポンスを解釈できません (model=${model})。`,
    errTimeoutWhat: (backend: string, what: string, seconds: number) =>
      `${backend} ${what}がタイムアウトしました(${seconds}秒)。`,
    errServerUnreachable: (backend: string, url: string) =>
      `${backend} サーバーに接続できません (${url})。${backend}が実行中か確認してください。`,
    errServerUnreachableDetail: (backend: string, url: string, reason: string) =>
      `${backend} サーバーに接続できません (${url}): ${reason}`,
    errApiHttp: (backend: string, status: number, detail: string) =>
      `${backend} APIエラー (HTTP ${status}): ${detail}`,
    errStreamParseFailed: (backend: string, reason: string) =>
      `${backend} ストリームのJSON解析に失敗しました: ${reason}`,
    errKindUnauthorized: "認証失敗(401): APIキーを確認してください",
    errKindForbidden: "権限がありません(403)",
    errKindNotFound: "モデルまたはエンドポイントが見つかりません(404)",
    errKindBadRequest: "不正なリクエスト(400)",
    errKindRateLimit: "リクエスト上限を超過(429)",
    errKindOther: (status: number) => `プロバイダーエラー(${status})`,

    // ---- MCP 설정 검증 오류 (설정 모달에 표시) ----
    mcpConfigNeedsServers: "mcpServers オブジェクトが必要です。",
    mcpConfigEmptyName: "MCPサーバー名は空にできません。",
    mcpConfigNotObject: (name: string) => `MCPサーバー "${name}" の設定はオブジェクトである必要があります。`,
    mcpConfigBadCommand: (name: string) => `MCPサーバー "${name}" の command は空でない文字列である必要があります。`,
    mcpConfigBadArgs: (name: string) => `MCPサーバー "${name}" の args は文字列の配列である必要があります。`,
    mcpConfigBadEnv: (name: string) => `MCPサーバー "${name}" の env は文字列値のオブジェクトである必要があります。`,
    mcpConfigBadDisabled: (name: string) => `MCPサーバー "${name}" の disabled は boolean である必要があります。`,

    // ---- Notice: 도구 실행 결과 ----
    toolNoteCreated: (path: string) => `ノートを作成しました: ${path}`,
    toolNotePatched: (path: string) => `ノートを部分更新しました: ${path}`,
    toolNoteEdited: (path: string) => `ノートを更新しました: ${path}`,
    toolNoteAppended: (path: string) => `内容を追記しました: ${path}`,
    toolTemplateUpdated: (name: string) => `テンプレートを更新しました: ${name}`,
    toolTemplateCreated: (name: string) => `テンプレートを作成しました: ${name}`,
    toolTemplateApplied: (path: string) => `テンプレートを適用しました: ${path}`,
    toolMoved: (kind: string, dest: string) => `${kind}を移動しました: ${dest}`,
    toolDeleted: (kind: string, path: string) => `${kind}を削除しました: ${path}`,
    toolWikiNoteCreated: (path: string) => `Wikiノートを作成しました: ${path}`,
    toolIndexUpdated: (count: number) => `インデックスカタログを更新しました (${count}件のノート)`,

    // ---- Notice: 웹 클리퍼 ----
  },
};

/**
 * 언어에 해당하는 레이블 묶음. 알 수 없는 언어는 en으로 폴백한다.
 *
 * 반환 타입을 en 블록으로 고정하므로, ko/ja에 키가 빠지면 이 함수에서 컴파일 오류가 난다
 * (`as const`를 쓰지 않는 이유 — 리터럴 타입이 되면 값까지 같아야 해서 번역을 막는다).
 */
export function noticeI18n(locale: Locale | undefined): NoticeLabels {
  return (locale && NOTICE_I18N[locale]) || NOTICE_I18N.en;
}

/** en 블록이 정의하는 레이블 집합. ko/ja는 이 구조를 그대로 만족해야 한다. */
export type NoticeLabels = typeof NOTICE_I18N.en;
