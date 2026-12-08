// 모순 점검(reconcile)의 사용자 노출 문구 — 리포트 제목·섹션 라벨·결과 안내를 표시 언어별로 둔다.
// 리포트는 화면에만 뜨고 볼트에 되읽히지 않으므로 되읽기 호환은 필요 없다.

import type { Locale } from "../types";

export const RECONCILE_I18N = {
  en: {
    reportTitle: (count: number) => `# Contradiction report (${count})`,
    candidate: (index: number) => `## ${index}. Contradiction candidate`,
    relatedNotes: "**Related notes:**",
    statements: "**Conflicting statements:**",
    suggestion: (text: string) => `**Suggested correction:** ${text}`,
    approvalNote: "> The corrections above are not applied to any note until you explicitly approve them.",
    topicRequired: "A topic to check for contradictions is required.",
    noNotes: (topic: string) => `No notes related to "${topic}" were found, so there are no contradictions to check.`,
    allDropped: (count: number) =>
      `Discarded all ${count} contradiction candidate(s) because they pointed to notes outside the context.\n` +
      "This does not mean there are no contradictions, so please run it again.\n" +
      "No notes were changed.",
    noneFound: "No contradictions found. No notes were changed.",
    applied: (now: string) => `Applied the approved contradiction corrections (learned_at=${now}).`,
    updated: (count: number) => `Updated: ${count}`,
    skipped: (count: number) => `Skipped: ${count}`,
  },
  ko: {
    reportTitle: (count: number) => `# 모순 리포트 (${count}건)`,
    candidate: (index: number) => `## ${index}. 모순 후보`,
    relatedNotes: "**관련 노트:**",
    statements: "**상충 진술:**",
    suggestion: (text: string) => `**제안 정정안:** ${text}`,
    approvalNote: "> 위 정정안은 사용자가 명시적으로 승인하기 전까지 어떤 노트에도 반영되지 않습니다.",
    topicRequired: "모순을 점검할 주제(topic)가 필요합니다.",
    noNotes: (topic: string) => `"${topic}"와(과) 관련된 노트를 찾지 못해 점검할 모순이 없습니다.`,
    allDropped: (count: number) =>
      `모순 후보 ${count}건이 모두 문맥에 없는 노트를 가리켜 버렸습니다.\n` +
      "모순이 없다는 뜻이 아니므로, 다시 실행해 주세요.\n" +
      "어떤 노트도 변경하지 않았습니다.",
    noneFound: "발견된 모순이 없습니다. 어떤 노트도 변경하지 않았습니다.",
    applied: (now: string) => `승인된 모순 정정을 반영했습니다 (learned_at=${now}).`,
    updated: (count: number) => `갱신: ${count}건`,
    skipped: (count: number) => `건너뜀: ${count}건`,
  },
  ja: {
    reportTitle: (count: number) => `# 矛盾レポート (${count}件)`,
    candidate: (index: number) => `## ${index}. 矛盾候補`,
    relatedNotes: "**関連ノート:**",
    statements: "**矛盾する記述:**",
    suggestion: (text: string) => `**修正案:** ${text}`,
    approvalNote: "> 上記の修正案は、明示的に承認するまでどのノートにも反映されません。",
    topicRequired: "矛盾を点検するトピック(topic)が必要です。",
    noNotes: (topic: string) => `「${topic}」に関連するノートが見つからないため、点検する矛盾はありません。`,
    allDropped: (count: number) =>
      `矛盾候補 ${count} 件がすべて文脈にないノートを指していたため破棄しました。\n` +
      "矛盾がないという意味ではないので、もう一度実行してください。\n" +
      "どのノートも変更していません。",
    noneFound: "矛盾は見つかりませんでした。どのノートも変更していません。",
    applied: (now: string) => `承認された矛盾の修正を反映しました (learned_at=${now})。`,
    updated: (count: number) => `更新: ${count}件`,
    skipped: (count: number) => `スキップ: ${count}件`,
  },
} as const;

/** 표시 언어의 문구. locale 이 없거나 모르는 값이면 영어. */
export function reconcileI18n(locale?: Locale): (typeof RECONCILE_I18N)[Locale] {
  return RECONCILE_I18N[locale ?? "en"] ?? RECONCILE_I18N.en;
}
