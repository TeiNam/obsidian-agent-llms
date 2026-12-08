// 채팅 뷰 다국어 레이블 (chat-view.ts에서 분리)

/** 글자 수를 천 단위로 끊어 표기한다. 세 언어 모두 쉼표를 쓴다. */
const formatCount = (value: number): string => value.toLocaleString("en-US");

export const VIEW_I18N = {
  en: {
    indexVault: "Index vault",
    newChat: "New chat",
    generateTags: "Generate tags",
    placeholder: "Type a message...",
    attachNote: "Attach current note",
    searchFile: "Search & attach file",
    attachFile: "Attach file",
    webSearch: "Web search",
    contextUsage: "Context usage",
    copy: "Copy",
    copyFailed: "Could not copy to the clipboard. Please try again.",
    thinking: "Thinking...",
    defaultGreeting: "How can I help you?",
    indexedNotes: (n: number) => `📊 Indexed notes: ${n}`,
    indexHint: "💡 Index your vault using the icon above",
    noOpenNote: "No open note found.",
    generatingTags: "Generating tags...",
    tagsFailed: "Tag generation failed",
    tagsExtractFail: "Could not extract tags.",
    tagsAdded: (t: string) => `Tags added: ${t}`,
    tagsAlreadyPresent: "The note already has all the suggested tags.",
    tagsError: (e: string) => `Tag generation failed: ${e}`,
    modelLoading: "Loading models...",
    modelFailed: "Model loading failed",
    effortChanged: (level: string) => `Effort: ${level}`,
    effortCurrent: (level: string, allowed: string) => `Effort: ${level} (available: ${allowed})`,
    effortInvalid: (input: string, allowed: string) => `This model does not accept effort "${input}". Available: ${allowed}`,
    effortUnsupported: "This model does not support reasoning effort.",
    error: (e: string) => `Error: ${e}`,
    checkingChanges: " Checking for changes...",
    indexing: (pct: number) => ` Indexing... ${pct}%`,
    filesProgress: (c: number, t: number) => `${c} / ${t} files`,
    allUpToDate: " All files are up to date",
    totalIndexed: (n: number) => `Total ${n} notes indexed`,
    indexDone: " Indexing complete",
    updated: (n: number) => `${n} updated`,
    failed: (n: number) => `${n} failed`,
    totalIndexedShort: (n: number) => `${n} total indexed`,
    failHeader: (n: number) => `⚠️ ${n} files failed to index`,
    reviewQueueTitle: "Notes to revisit",
    reviewQueueDesc: "Notes you haven't touched in a while but that are well connected. Click one to open it.",
    reviewQueueNotOpened: (days: number, links: number) =>
      `Not opened for ${days} days · ${links} links`,
    reviewQueueNotModified: (days: number, links: number) =>
      `Not modified for ${days} days · ${links} links`,
    chatHistory: "Chat history",
    noSessions: "No saved sessions.",
    deleteSession: "Delete",
    harvestSession: "Harvest conclusions",
    harvestRunning: "Extracting conclusions...",
    sessionDate: (d: string) => `${d}`,
    searchPlaceholder: "Search for a note to attach...",
    binaryUnsupported: (ext: string, backend: string, supported: string) =>
      supported === ""
        ? `.${ext} attachments are not supported by any backend. Paste the content as text instead.`
        : `The ${backend} backend cannot forward .${ext} attachments — it would be dropped silently. Backends that can: ${supported}.`,
    binaryDropped: (names: string) =>
      `Not sent: ${names}. The current backend cannot forward image or document attachments.`,
    attachmentTruncated: (shown: number, total: number) =>
      `[Truncated: only the first ${formatCount(shown)} of ${formatCount(total)} characters of this file were attached. If the answer may depend on the rest, say so.]`,
    attachmentTruncatedChip: (shown: number, total: number) =>
      `Only the first ${formatCount(shown)} of ${formatCount(total)} characters are sent`,
    citationsUnresolved: (targets: string) =>
      `Cited notes not found in your vault: ${targets}. Verify these before trusting the answer.`,
    reconcileReviewTitle: "Review contradictions",
    reconcileReviewIntro:
      "Approved items are written into the target notes. Only the generated region is replaced; your own text is preserved.",
    reconcileReviewNotes: "Target notes",
    reconcileReviewStatements: "Conflicting statements",
    reconcileReviewSuggestion: "Proposed correction",
    reconcileReviewApply: (n: number) => `Apply selected (${n})`,
    reconcileReviewCancel: "Cancel",
    reconcileReviewApplying: "Applying...",
    reconcileReviewFailed: (msg: string) => `Failed to apply: ${msg}`,
    linkSuggestTitle: "Suggested links",
    linkSuggestIntro:
      "Approved links are appended to each note as a generated block. Your own text is preserved and re-running replaces the block.",
    linkSuggestNone: "No link candidates found above the similarity threshold.",
    linkSuggestSimilarity: (pct: string) => `similarity ${pct}%`,
    linkSuggestApply: (n: number) => `Apply selected (${n})`,
    linkSuggestCancel: "Cancel",
    linkSuggestApplying: "Applying...",
    linkSuggestApplied: (notes: number, links: number) =>
      `Added ${links} link(s) across ${notes} note(s).`,
    linkSuggestFailed: (msg: string) => `Failed to apply: ${msg}`,
    linkSuggestProgress: (percent: number) => `Finding related notes… ${percent}% (click to cancel)`,
    linkSuggestCancelled: "Link suggestions cancelled.",
    canonicalTitle: "Duplicate candidates",
    canonicalIntro:
      "Nothing is deleted or merged. Approved clusters get aliases plus a candidate list written into the canonical note, so you can merge them yourself.",
    canonicalNone: "No duplicate candidates found above the similarity threshold.",
    canonicalCanonical: "Canonical",
    canonicalAbsorb: "Candidates",
    canonicalEvidence: (links: number, chars: number) => `${links} links · ${chars} chars`,
    canonicalApply: (n: number) => `Record selected (${n})`,
    canonicalCancel: "Cancel",
    canonicalApplying: "Recording...",
    canonicalApplied: (notes: number, aliases: number) =>
      `Recorded on ${notes} note(s), ${aliases} alias(es) added.`,
    canonicalFailed: (msg: string) => `Failed to record: ${msg}`,
    decisionTitle: "Decisions found",
    decisionIntro:
      "Approved decisions are merged into the ledger note. Values you edited there are kept and only empty fields are filled — except status, which only moves forward (open → done → superseded).",
    decisionNone: "No decisions were found for this topic.",
    decisionStatusOpen: "Open",
    decisionStatusDone: "Done",
    decisionStatusSuperseded: "Superseded",
    decisionRationale: "Why",
    decisionSources: "Sources",
    decisionApply: (n: number) => `Add to ledger (${n})`,
    decisionCancel: "Cancel",
    decisionApplying: "Merging...",
    decisionApplied: (n: number, total: number) =>
      `Merged ${n} decision(s). The ledger now holds ${total}.`,
    decisionFailed: (msg: string) => `Failed to merge: ${msg}`,
    triageTitle: "Inbox triage",
    triageIntro:
      "Approved notes are renamed, moved, and tagged. Links are updated automatically. If the target name already exists, the move is skipped but tags are still applied.",
    triageNone: "No triage suggestions for that folder.",
    triageEmptyFolder: (folder: string) => `No notes found in "${folder}".`,
    triageRename: (title: string) => `Rename → ${title}`,
    triageMove: (folder: string) => `Move → ${folder}/`,
    triageTags: (tags: string) => `Tags → ${tags}`,
    triageSplit: "Consider splitting",
    triageApply: (n: number) => `Apply selected (${n})`,
    triageCancel: "Cancel",
    triageApplying: "Applying...",
    triageApplied: (moved: number, tagged: number, skipped: number) =>
      `Moved/renamed ${moved}, tagged ${tagged}, skipped ${skipped}.`,
    triageFailed: (msg: string) => `Failed to apply: ${msg}`,
    unsupportedExt: (ext: string) => `Unsupported file format: .${ext}`,
    webSearchHint: "[Web search enabled: When current or external information is needed, search the web (via the available web search tool) and include source URLs in your answer.]",
    webSearchNoMcp: "Web search requires a search MCP (fetch, exa, or brave). Configure one in Settings → MCP first.",
    contextLabel: (used: string, total: string) => `Context: ~${used}K / ${total}K tokens`,
    toolError: (e: string) => `Tool execution error: ${e}`,
    toolConfirmTitle: "Confirm Tool Execution",
    toolConfirmMessage: (name: string) => `The AI wants to execute a destructive tool: "${name}"`,
    toolConfirmParams: "Parameters:",
    toolConfirmApprove: "Execute",
    toolConfirmDeny: "Deny",
    toolConfirmDontAsk: "Execute without asking from now on",
    toolRunning: "Running...",
    toolDenied: "Tool execution denied by user.",
    toolConsecutiveFailures: "Tool execution failed 3 times (in a row or on the same tool). Stopping the tool loop to prevent further errors.",
    toolRoundLimit: (max: number) =>
      `Reached the tool round limit (${max}) before finishing. Send another message to continue.`,
    attachedFileLabel: (path: string) => `[Attached file: ${path}]`,
    activeNoteLabel: (path: string) => `[Currently open note (user is viewing this page): ${path}]`,
    removeAllFiles: "Remove all files",
    webClip: "Summarize web page",
    exportChat: "Export chat",
    exportSuccess: (path: string) => `Chat exported: ${path}`,
    exportEmpty: "No messages to export.",
    regenerate: "Regenerate",
    sessionSearch: "Search conversations...",
    sessionSearchNoResults: "No matching conversations.",
    tagPrompt: (title: string, content: string) => `Analyze the following note and generate 3 to 5 appropriate tags.
Output only the tags separated by commas on a single line. No other explanation needed.
Tags can be in English or the note's language, matching the content.
Example: project-management, AI, meeting-notes

---
Title: ${title}

${content}`,
  },
  ko: {
    indexVault: "볼트 인덱싱",
    newChat: "새 대화",
    generateTags: "태그 생성",
    placeholder: "메시지를 입력하세요...",
    attachNote: "현재 노트 첨부",
    searchFile: "파일 검색 첨부",
    attachFile: "파일 첨부",
    webSearch: "웹 서치",
    contextUsage: "컨텍스트 사용량",
    copy: "복사",
    copyFailed: "클립보드에 복사하지 못했습니다. 다시 시도해 주세요.",
    thinking: "생각 중...",
    defaultGreeting: "무엇을 도와드릴까요?",
    indexedNotes: (n: number) => `📊 인덱싱된 노트: ${n}개`,
    indexHint: "💡 상단 DB 아이콘으로 볼트를 인덱싱하세요",
    noOpenNote: "열려있는 노트가 없습니다.",
    generatingTags: "태그 생성 중...",
    tagsFailed: "태그 생성 실패",
    tagsExtractFail: "태그를 추출할 수 없습니다.",
    tagsAdded: (t: string) => `태그 추가됨: ${t}`,
    tagsAlreadyPresent: "제안한 태그가 이미 모두 붙어 있습니다.",
    tagsError: (e: string) => `태그 생성 실패: ${e}`,
    modelLoading: "모델 목록 로딩 중...",
    modelFailed: "모델 조회 실패",
    effortChanged: (level: string) => `추론 강도: ${level}`,
    effortCurrent: (level: string, allowed: string) => `추론 강도: ${level} (사용 가능: ${allowed})`,
    effortInvalid: (input: string, allowed: string) => `이 모델에서 쓸 수 없는 추론 강도입니다: ${input}. 사용 가능: ${allowed}`,
    effortUnsupported: "이 모델은 추론 강도 설정을 지원하지 않습니다.",
    error: (e: string) => `오류: ${e}`,
    checkingChanges: " 변경 사항 확인 중...",
    indexing: (pct: number) => ` 인덱싱 중... ${pct}%`,
    filesProgress: (c: number, t: number) => `${c} / ${t} 파일`,
    allUpToDate: " 모든 파일이 최신 상태입니다",
    totalIndexed: (n: number) => `총 ${n}개 노트 인덱싱 완료`,
    indexDone: " 인덱싱 완료",
    updated: (n: number) => `${n}개 업데이트`,
    failed: (n: number) => `${n}개 실패`,
    totalIndexedShort: (n: number) => `총 ${n}개 인덱싱됨`,
    failHeader: (n: number) => `⚠️ ${n}개 파일 인덱싱 실패`,
    reviewQueueTitle: "다시 볼 노트",
    reviewQueueDesc: "오래 열지 않았지만 연결이 많은 노트입니다. 클릭하면 열립니다.",
    reviewQueueNotOpened: (days: number, links: number) =>
      `${days}일간 열지 않음 · 링크 ${links}개`,
    reviewQueueNotModified: (days: number, links: number) =>
      `${days}일간 수정 없음 · 링크 ${links}개`,
    chatHistory: "지난 대화",
    noSessions: "저장된 대화가 없습니다.",
    deleteSession: "삭제",
    harvestSession: "결론 수확",
    harvestRunning: "결론을 추출하는 중...",
    sessionDate: (d: string) => `${d}`,
    searchPlaceholder: "첨부할 노트를 검색하세요...",
    binaryUnsupported: (ext: string, backend: string, supported: string) =>
      supported === ""
        ? `.${ext} 첨부는 어떤 백엔드도 지원하지 않습니다. 내용을 텍스트로 붙여넣어 주세요.`
        : `${backend} 백엔드는 .${ext} 첨부를 전달할 수 없어 조용히 버려집니다. 전달 가능한 백엔드: ${supported}.`,
    binaryDropped: (names: string) =>
      `전송하지 않았습니다: ${names}. 현재 백엔드는 이미지·문서 첨부를 전달할 수 없습니다.`,
    attachmentTruncated: (shown: number, total: number) =>
      `[잘림: 이 파일은 전체 ${formatCount(total)}자 중 앞 ${formatCount(shown)}자만 첨부했습니다. 뒷부분에 따라 답이 달라질 수 있으면 그 점을 밝히세요.]`,
    attachmentTruncatedChip: (shown: number, total: number) =>
      `전체 ${formatCount(total)}자 중 앞 ${formatCount(shown)}자만 보냅니다`,
    citationsUnresolved: (targets: string) =>
      `볼트에서 찾을 수 없는 인용입니다: ${targets}. 답변을 신뢰하기 전에 확인하세요.`,
    reconcileReviewTitle: "모순 검토 및 반영",
    reconcileReviewIntro:
      "승인한 항목은 대상 노트에 기록됩니다. 생성 영역만 교체되므로 직접 쓴 내용은 보존됩니다.",
    reconcileReviewNotes: "대상 노트",
    reconcileReviewStatements: "상충 진술",
    reconcileReviewSuggestion: "제안 정정안",
    reconcileReviewApply: (n: number) => `선택 항목 반영 (${n})`,
    reconcileReviewCancel: "취소",
    reconcileReviewApplying: "반영 중...",
    reconcileReviewFailed: (msg: string) => `반영 실패: ${msg}`,
    linkSuggestTitle: "링크 제안",
    linkSuggestIntro:
      "승인한 링크는 각 노트에 생성 블록으로 덧붙습니다. 직접 쓴 내용은 보존되고, 다시 실행하면 블록이 교체됩니다.",
    linkSuggestNone: "유사도 기준을 넘는 링크 후보가 없습니다.",
    linkSuggestSimilarity: (pct: string) => `유사도 ${pct}%`,
    linkSuggestApply: (n: number) => `선택 항목 반영 (${n})`,
    linkSuggestCancel: "취소",
    linkSuggestApplying: "반영 중...",
    linkSuggestApplied: (notes: number, links: number) =>
      `노트 ${notes}개에 링크 ${links}개를 추가했습니다.`,
    linkSuggestFailed: (msg: string) => `반영 실패: ${msg}`,
    linkSuggestProgress: (percent: number) => `관련 노트를 찾는 중… ${percent}% (누르면 취소)`,
    linkSuggestCancelled: "링크 제안을 취소했습니다.",
    canonicalTitle: "중복 후보",
    canonicalIntro:
      "아무것도 지우거나 합치지 않습니다. 승인한 군집은 정본 노트에 별칭과 후보 목록으로 기록되며, 병합은 직접 판단해 진행하세요.",
    canonicalNone: "유사도 기준을 넘는 중복 후보가 없습니다.",
    canonicalCanonical: "정본",
    canonicalAbsorb: "후보",
    canonicalEvidence: (links: number, chars: number) => `링크 ${links}개 · ${chars}자`,
    canonicalApply: (n: number) => `선택 항목 기록 (${n})`,
    canonicalCancel: "취소",
    canonicalApplying: "기록 중...",
    canonicalApplied: (notes: number, aliases: number) =>
      `노트 ${notes}개에 기록했고 별칭 ${aliases}개를 추가했습니다.`,
    canonicalFailed: (msg: string) => `기록 실패: ${msg}`,
    decisionTitle: "발견된 결정",
    decisionIntro:
      "승인한 결정은 원장 노트에 병합됩니다. 원장에서 직접 고친 값은 유지되고 빈 칸만 채워집니다. 단 상태는 진행 방향으로만 바뀝니다(열림 → 완료 → 대체됨) — 완료를 열림으로 되돌린 편집은 다음 추출에서 다시 완료가 됩니다.",
    decisionNone: "이 주제에서 결정을 찾지 못했습니다.",
    decisionStatusOpen: "열림",
    decisionStatusDone: "완료",
    decisionStatusSuperseded: "대체됨",
    decisionRationale: "이유",
    decisionSources: "근거",
    decisionApply: (n: number) => `원장에 추가 (${n})`,
    decisionCancel: "취소",
    decisionApplying: "병합 중...",
    decisionApplied: (n: number, total: number) =>
      `결정 ${n}건을 병합했습니다. 원장에 총 ${total}건이 있습니다.`,
    decisionFailed: (msg: string) => `병합 실패: ${msg}`,
    triageTitle: "Inbox 검토",
    triageIntro:
      "승인한 노트는 이름이 바뀌고 이동되며 태그가 붙습니다. 링크는 자동으로 갱신됩니다. 대상 이름이 이미 있으면 이동만 건너뛰고 태그는 붙습니다.",
    triageNone: "해당 폴더에 정리할 제안이 없습니다.",
    triageEmptyFolder: (folder: string) => `"${folder}" 폴더에 노트가 없습니다.`,
    triageRename: (title: string) => `이름 → ${title}`,
    triageMove: (folder: string) => `이동 → ${folder}/`,
    triageTags: (tags: string) => `태그 → ${tags}`,
    triageSplit: "나누는 것을 검토",
    triageApply: (n: number) => `선택 항목 적용 (${n})`,
    triageCancel: "취소",
    triageApplying: "적용 중...",
    triageApplied: (moved: number, tagged: number, skipped: number) =>
      `이동·이름변경 ${moved}건, 태그 ${tagged}건, 건너뜀 ${skipped}건.`,
    triageFailed: (msg: string) => `적용 실패: ${msg}`,
    unsupportedExt: (ext: string) => `지원하지 않는 파일 형식입니다: .${ext}`,
    webSearchHint: "[웹 서치 활성화됨: 최신 정보나 외부 정보가 필요하면 웹을 검색(사용 가능한 웹 서치 도구 이용)하고, 출처 URL을 함께 제공하세요.]",
    webSearchNoMcp: "웹 서치를 사용하려면 검색 MCP(fetch, exa, brave 중 하나)가 필요합니다. 먼저 설정 → MCP에서 구성하세요.",
    contextLabel: (used: string, total: string) => `컨텍스트: ~${used}K / ${total}K 토큰`,
    toolError: (e: string) => `도구 실행 오류: ${e}`,
    toolConfirmTitle: "도구 실행 확인",
    toolConfirmMessage: (name: string) => `AI가 파괴적 도구를 실행하려 합니다: "${name}"`,
    toolConfirmParams: "파라미터:",
    toolConfirmApprove: "실행",
    toolConfirmDeny: "거부",
    toolConfirmDontAsk: "다음부터 묻지 않고 실행",
    toolRunning: "실행 중...",
    toolDenied: "사용자가 도구 실행을 거부했습니다.",
    toolConsecutiveFailures: "도구 실행이 3회 실패하여(연속 또는 같은 도구) 루프를 중단합니다. 추가 오류를 방지하기 위해 중단되었습니다.",
    toolRoundLimit: (max: number) =>
      `도구 호출 한도(${max}라운드)에 도달해 작업을 마치지 못하고 중단했습니다. 이어서 진행하려면 다시 요청하세요.`,
    attachedFileLabel: (path: string) => `[첨부 파일: ${path}]`,
    activeNoteLabel: (path: string) => `[현재 열린 노트 (사용자가 보고 있는 페이지): ${path}]`,
    removeAllFiles: "전체 문서 해제",
    webClip: "웹 페이지 요약",
    exportChat: "대화 내보내기",
    exportSuccess: (path: string) => `대화 내보내기 완료: ${path}`,
    exportEmpty: "내보낼 메시지가 없습니다.",
    regenerate: "재생성",
    sessionSearch: "대화 검색...",
    sessionSearchNoResults: "일치하는 대화가 없습니다.",
    tagPrompt: (title: string, content: string) => `다음 노트의 내용을 분석하여 적절한 태그 3~5개를 생성해주세요.
태그만 쉼표로 구분하여 한 줄로 출력하세요. 다른 설명은 불필요합니다.
태그는 한국어 또는 영어로, 노트 내용에 맞게 작성하세요.
예시: 프로젝트관리, AI, 회의록

---
제목: ${title}

${content}`,
  },
  ja: {
    indexVault: "ボルトインデックス",
    newChat: "新しいチャット",
    generateTags: "タグ生成",
    placeholder: "メッセージを入力...",
    attachNote: "現在のノートを添付",
    searchFile: "ファイル検索・添付",
    attachFile: "ファイル添付",
    webSearch: "Web検索",
    contextUsage: "コンテキスト使用量",
    copy: "コピー",
    copyFailed: "クリップボードにコピーできませんでした。もう一度お試しください。",
    thinking: "考え中...",
    defaultGreeting: "何かお手伝いできますか？",
    indexedNotes: (n: number) => `📊 インデックス済みノート: ${n}件`,
    indexHint: "💡 上部のDBアイコンでボルトをインデックスしてください",
    noOpenNote: "開いているノートがありません。",
    generatingTags: "タグ生成中...",
    tagsFailed: "タグ生成失敗",
    tagsExtractFail: "タグを抽出できません。",
    tagsAdded: (t: string) => `タグ追加: ${t}`,
    tagsAlreadyPresent: "提案されたタグはすべて付いています。",
    tagsError: (e: string) => `タグ生成失敗: ${e}`,
    modelLoading: "モデル一覧を読み込み中...",
    modelFailed: "モデル取得失敗",
    effortChanged: (level: string) => `推論強度: ${level}`,
    effortCurrent: (level: string, allowed: string) => `推論強度: ${level} (使用可能: ${allowed})`,
    effortInvalid: (input: string, allowed: string) => `このモデルでは使えない推論強度です: ${input}。使用可能: ${allowed}`,
    effortUnsupported: "このモデルは推論強度の設定に対応していません。",
    error: (e: string) => `エラー: ${e}`,
    checkingChanges: " 変更を確認中...",
    indexing: (pct: number) => ` インデックス中... ${pct}%`,
    filesProgress: (c: number, t: number) => `${c} / ${t} ファイル`,
    allUpToDate: " すべてのファイルが最新です",
    totalIndexed: (n: number) => `合計${n}件のノートをインデックス完了`,
    indexDone: " インデックス完了",
    updated: (n: number) => `${n}件更新`,
    failed: (n: number) => `${n}件失敗`,
    totalIndexedShort: (n: number) => `合計${n}件インデックス済み`,
    failHeader: (n: number) => `⚠️ ${n}件のファイルのインデックスに失敗`,
    reviewQueueTitle: "再訪するノート",
    reviewQueueDesc: "長く開いていないものの、リンクが多いノートです。クリックすると開きます。",
    reviewQueueNotOpened: (days: number, links: number) =>
      `${days}日間開いていません · リンク${links}件`,
    reviewQueueNotModified: (days: number, links: number) =>
      `${days}日間更新されていません · リンク${links}件`,
    chatHistory: "チャット履歴",
    noSessions: "保存されたセッションがありません。",
    deleteSession: "削除",
    harvestSession: "結論の収穫",
    harvestRunning: "結論を抽出中...",
    sessionDate: (d: string) => `${d}`,
    searchPlaceholder: "添付するノートを検索...",
    binaryUnsupported: (ext: string, backend: string, supported: string) =>
      supported === ""
        ? `.${ext}の添付はどのバックエンドもサポートしていません。内容をテキストとして貼り付けてください。`
        : `${backend}バックエンドは.${ext}の添付を転送できず、黙って破棄されます。転送可能なバックエンド: ${supported}。`,
    binaryDropped: (names: string) =>
      `送信しませんでした: ${names}。現在のバックエンドは画像・文書の添付を転送できません。`,
    attachmentTruncated: (shown: number, total: number) =>
      `[切り詰め: このファイルは全${formatCount(total)}文字のうち先頭${formatCount(shown)}文字のみ添付しました。残りの部分で回答が変わり得る場合は、その旨を明記してください。]`,
    attachmentTruncatedChip: (shown: number, total: number) =>
      `全${formatCount(total)}文字のうち先頭${formatCount(shown)}文字のみ送信します`,
    citationsUnresolved: (targets: string) =>
      `ボルト内に見つからない引用です: ${targets}。回答を信頼する前に確認してください。`,
    reconcileReviewTitle: "矛盾のレビューと反映",
    reconcileReviewIntro:
      "承認した項目は対象ノートに書き込まれます。生成領域のみ置き換わるため、自分で書いた内容は保持されます。",
    reconcileReviewNotes: "対象ノート",
    reconcileReviewStatements: "矛盾する記述",
    reconcileReviewSuggestion: "提案される修正",
    reconcileReviewApply: (n: number) => `選択項目を反映 (${n})`,
    reconcileReviewCancel: "キャンセル",
    reconcileReviewApplying: "反映中...",
    reconcileReviewFailed: (msg: string) => `反映に失敗しました: ${msg}`,
    linkSuggestTitle: "リンクの提案",
    linkSuggestIntro:
      "承認したリンクは各ノートに生成ブロックとして追加されます。自分で書いた内容は保持され、再実行するとブロックが置き換わります。",
    linkSuggestNone: "類似度のしきい値を超えるリンク候補がありません。",
    linkSuggestSimilarity: (pct: string) => `類似度 ${pct}%`,
    linkSuggestApply: (n: number) => `選択項目を反映 (${n})`,
    linkSuggestCancel: "キャンセル",
    linkSuggestApplying: "反映中...",
    linkSuggestApplied: (notes: number, links: number) =>
      `ノート${notes}件にリンク${links}件を追加しました。`,
    linkSuggestFailed: (msg: string) => `反映に失敗しました: ${msg}`,
    linkSuggestProgress: (percent: number) => `関連ノートを検索中… ${percent}%（クリックでキャンセル）`,
    linkSuggestCancelled: "リンク提案をキャンセルしました。",
    canonicalTitle: "重複候補",
    canonicalIntro:
      "何も削除・統合しません。承認したクラスタは正本ノートに別名と候補一覧として記録され、統合はご自身で判断してください。",
    canonicalNone: "類似度のしきい値を超える重複候補がありません。",
    canonicalCanonical: "正本",
    canonicalAbsorb: "候補",
    canonicalEvidence: (links: number, chars: number) => `リンク${links}件 · ${chars}文字`,
    canonicalApply: (n: number) => `選択項目を記録 (${n})`,
    canonicalCancel: "キャンセル",
    canonicalApplying: "記録中...",
    canonicalApplied: (notes: number, aliases: number) =>
      `ノート${notes}件に記録し、別名${aliases}件を追加しました。`,
    canonicalFailed: (msg: string) => `記録に失敗しました: ${msg}`,
    decisionTitle: "検出された決定",
    decisionIntro:
      "承認した決定は台帳ノートに統合されます。台帳で直接編集した値は保持され、空欄のみ埋められます。ただし状態は前進方向にのみ変化します(オープン → 完了 → 置き換え)。",
    decisionNone: "このトピックで決定が見つかりませんでした。",
    decisionStatusOpen: "オープン",
    decisionStatusDone: "完了",
    decisionStatusSuperseded: "置き換え",
    decisionRationale: "理由",
    decisionSources: "根拠",
    decisionApply: (n: number) => `台帳に追加 (${n})`,
    decisionCancel: "キャンセル",
    decisionApplying: "統合中...",
    decisionApplied: (n: number, total: number) =>
      `決定${n}件を統合しました。台帳には計${total}件あります。`,
    decisionFailed: (msg: string) => `統合に失敗しました: ${msg}`,
    triageTitle: "Inbox整理",
    triageIntro:
      "承認したノートは名前が変更・移動され、タグが付きます。リンクは自動更新されます。移動先の名前が既にある場合は移動のみスキップし、タグは付与します。",
    triageNone: "そのフォルダに整理の提案がありません。",
    triageEmptyFolder: (folder: string) => `"${folder}"フォルダにノートがありません。`,
    triageRename: (title: string) => `名前 → ${title}`,
    triageMove: (folder: string) => `移動 → ${folder}/`,
    triageTags: (tags: string) => `タグ → ${tags}`,
    triageSplit: "分割を検討",
    triageApply: (n: number) => `選択項目を適用 (${n})`,
    triageCancel: "キャンセル",
    triageApplying: "適用中...",
    triageApplied: (moved: number, tagged: number, skipped: number) =>
      `移動・改名${moved}件、タグ${tagged}件、スキップ${skipped}件。`,
    triageFailed: (msg: string) => `適用に失敗しました: ${msg}`,
    unsupportedExt: (ext: string) => `サポートされていないファイル形式: .${ext}`,
    webSearchHint: "[Web検索有効: 最新情報や外部情報が必要な場合は、Webを検索（利用可能なWeb検索ツールを使用）し、出典URLも回答に含めてください。]",
    webSearchNoMcp: "Web検索には検索MCP(fetch、exa、braveのいずれか)が必要です。先に設定 → MCPで構成してください。",
    contextLabel: (used: string, total: string) => `コンテキスト: ~${used}K / ${total}K トークン`,
    toolError: (e: string) => `ツール実行エラー: ${e}`,
    toolConfirmTitle: "ツール実行確認",
    toolConfirmMessage: (name: string) => `AIが破壊的ツールを実行しようとしています: "${name}"`,
    toolConfirmParams: "パラメータ:",
    toolConfirmApprove: "実行",
    toolConfirmDeny: "拒否",
    toolConfirmDontAsk: "次回から確認せずに実行",
    toolRunning: "実行中...",
    toolDenied: "ユーザーがツール実行を拒否しました。",
    toolConsecutiveFailures: "ツール実行が3回失敗したため(連続または同じツール)、ループを停止します。",
    toolRoundLimit: (max: number) =>
      `ツール呼び出しの上限(${max}ラウンド)に達したため、完了前に停止しました。続けるにはもう一度依頼してください。`,
    attachedFileLabel: (path: string) => `[添付ファイル: ${path}]`,
    activeNoteLabel: (path: string) => `[現在開いているノート (ユーザーが閲覧中のページ): ${path}]`,
    removeAllFiles: "すべてのファイルを解除",
    webClip: "Webページ要約",
    exportChat: "チャットをエクスポート",
    exportSuccess: (path: string) => `チャットエクスポート完了: ${path}`,
    exportEmpty: "エクスポートするメッセージがありません。",
    regenerate: "再生成",
    sessionSearch: "会話を検索...",
    sessionSearchNoResults: "一致する会話がありません。",
    tagPrompt: (title: string, content: string) => `以下のノートの内容を分析して、適切なタグを3〜5つ生成してください。
タグのみをカンマ区切りで1行で出力してください。他の説明は不要です。
タグは日本語または英語で、ノートの内容に合わせて作成してください。
例: プロジェクト管理, AI, 議事録

---
タイトル: ${title}

${content}`,
  },
} as const;

/**
 * 뷰 계층에 넘기는 번역 사전 타입.
 *
 * `en`을 기준 스키마로 삼고 문자열 리터럴만 `string`으로 넓힌다 — `as const`
 * 리터럴을 그대로 쓰면 `ko`·`ja`의 값이 `en` 리터럴과 다르다는 이유로 대입이 막힌다.
 * 이렇게 두면 번역에서 키가 빠졌을 때 타입 오류로 드러난다.
 */
export type ViewLang = {
  [K in keyof typeof VIEW_I18N.en]: (typeof VIEW_I18N.en)[K] extends (
    ...args: infer A
  ) => infer R
    ? (...args: A) => R
    : string;
};
