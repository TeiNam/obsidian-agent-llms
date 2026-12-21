// 검색 결과·템플릿 오류 문구 — search_vault·템플릿 도구가 돌려주는 글. 채팅에 그대로 보이므로 사용자 언어를 따른다.

/** 검색 결과·템플릿 오류 문구. 도구 결과는 채팅에 그대로 보이므로 사용자 언어를 따른다. */
export const SEARCH_RESULT_I18N = {
  en: {
    staleWarning:
      "\n\n⚠️ The embedding model changed, so the existing index can't be used for vector search. Please re-index the vault.",
    filteredOut: (desc: string, count: number) =>
      `No search results. The filter (${desc}) excluded ${count} notes. Broaden the conditions and try again.`,
    scope: (desc: string) => ` — filter: ${desc}`,
    modeKeyword: "keyword search — no embedding index, fell back to keyword search",
    modeHybrid: "Graph RAG + keyword fusion",
    header: (mode: string, scope: string) => `Search results (${mode})${scope}:`,
    unknownSeed: "(unknown seed)",
    citation: (link: string, heading: string) => `\n   Cite: ${link} (matched section: "${heading}")`,
    score: (percent: string, anchor: string) => `   Combined score: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   Excerpt: ${text}`,
    templateNotFound: (name: string) =>
      `Template not found: ${name}\nUse list_templates to see the available templates.`,
  },
  ko: {
    staleWarning:
      "\n\n⚠️ 임베딩 모델이 변경되어 기존 인덱스를 벡터 검색에 사용할 수 없습니다. 볼트를 다시 인덱싱해 주세요.",
    filteredOut: (desc: string, count: number) =>
      `검색 결과가 없습니다. 필터(${desc})가 노트 ${count}개를 제외했습니다. 조건을 넓혀 다시 시도하세요.`,
    scope: (desc: string) => ` — 필터: ${desc}`,
    modeKeyword: "키워드 검색 — 임베딩 인덱스가 없어 키워드 검색으로 대체됨",
    modeHybrid: "Graph RAG + 키워드 융합",
    header: (mode: string, scope: string) => `검색 결과 (${mode})${scope}:`,
    unknownSeed: "(알 수 없는 시드)",
    citation: (link: string, heading: string) => `\n   인용: ${link} (맞은 구간: "${heading}")`,
    score: (percent: string, anchor: string) => `   통합 점수: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   발췌: ${text}`,
    templateNotFound: (name: string) =>
      `템플릿을 찾을 수 없습니다: ${name}\n사용 가능한 템플릿을 확인하려면 list_templates를 사용하세요.`,
  },
  ja: {
    staleWarning:
      "\n\n⚠️ 埋め込みモデルが変更されたため、既存のインデックスはベクトル検索に使えません。ボールトを再インデックスしてください。",
    filteredOut: (desc: string, count: number) =>
      `検索結果がありません。フィルター (${desc}) がノート ${count} 件を除外しました。条件を広げて再試行してください。`,
    scope: (desc: string) => ` — フィルター: ${desc}`,
    modeKeyword: "キーワード検索 — 埋め込みインデックスがないためキーワード検索で代替",
    modeHybrid: "Graph RAG + キーワード融合",
    header: (mode: string, scope: string) => `検索結果 (${mode})${scope}:`,
    unknownSeed: "(不明なシード)",
    citation: (link: string, heading: string) => `\n   引用: ${link} (一致した箇所: "${heading}")`,
    score: (percent: string, anchor: string) => `   統合スコア: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   抜粋: ${text}`,
    templateNotFound: (name: string) =>
      `テンプレートが見つかりません: ${name}\n利用可能なテンプレートは list_templates で確認してください。`,
  },
};
