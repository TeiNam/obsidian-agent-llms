// 결정 원장의 사용자 노출 문구 — 상태 라벨·표 헤더·안내문을 표시 언어별로 둔다.
//
// 원장은 볼트에 표로 남고 다음 실행이 그 표를 되읽는다. 그래서 파서는 현재 언어뿐
// 아니라 **모든 언어의 라벨**을 받아야 한다 — 이전 버전이 한국어로 쓴 원장, 언어 설정을
// 바꾸기 전에 쓴 원장을 읽지 못하면 다음 승인이 그 행들을 "해석하지 못한 행"으로 밀어낸다.

import type { Locale } from "../types";
import type { DecisionStatus } from "./decisions";

export const DECISIONS_I18N = {
  en: {
    // 상태 라벨은 헤딩 첫 토큰으로 되읽으므로 공백 없는 한 단어여야 한다.
    status: { open: "Open", done: "Done", superseded: "Superseded" },
    header: {
      decision: "Decision",
      rationale: "Rationale",
      owner: "Owner",
      due: "Due",
      supersededBy: "Superseded by",
      sources: "Sources",
    },
    unparsedHeading: "Unparsed rows",
    unparsedNote:
      "These rows have a different format and are not merged automatically. Clean them up yourself or leave them as is.",
    droppedAll: (count: number) =>
      `Discarded all ${count} decision(s) because their sources could not be verified (paths not in the context). Try running it again.`,
  },
  ko: {
    status: { open: "열림", done: "완료", superseded: "대체됨" },
    header: {
      decision: "결정",
      rationale: "이유",
      owner: "담당",
      due: "기한",
      supersededBy: "대체",
      sources: "근거",
    },
    unparsedHeading: "해석하지 못한 행",
    unparsedNote: "아래 행은 형식이 달라 자동 병합 대상이 아닙니다. 직접 정리하거나 그대로 두세요.",
    droppedAll: (count: number) =>
      `결정 ${count}건이 모두 근거를 확인할 수 없어 버렸습니다(문맥에 없는 경로). 다시 실행해 보세요.`,
  },
  ja: {
    status: { open: "未完了", done: "完了", superseded: "置換済み" },
    header: {
      decision: "決定",
      rationale: "理由",
      owner: "担当",
      due: "期限",
      supersededBy: "置換先",
      sources: "根拠",
    },
    unparsedHeading: "解析できなかった行",
    unparsedNote:
      "以下の行は形式が異なるため自動マージの対象外です。手動で整理するか、そのままにしてください。",
    droppedAll: (count: number) =>
      `決定 ${count} 件すべての根拠を確認できなかったため破棄しました(文脈にないパス)。もう一度実行してください。`,
  },
} as const;

type DecisionsLabels = (typeof DECISIONS_I18N)[Locale];

/** 표시 언어의 문구. locale 이 없거나 모르는 값이면 영어. */
export function decisionsI18n(locale?: Locale): DecisionsLabels {
  return DECISIONS_I18N[locale ?? "en"] ?? DECISIONS_I18N.en;
}

/** 표 헤더 행의 칸 이름 — formatLedger 가 쓰는 순서. */
export function ledgerHeaderCells(locale?: Locale): string[] {
  const h = decisionsI18n(locale).header;
  return [h.decision, h.rationale, h.owner, h.due, h.supersededBy, h.sources];
}

const ALL_LOCALES = Object.keys(DECISIONS_I18N) as Locale[];

/** 되읽기에서 헤더로 인정하는 행들 — 모든 언어의 헤더. */
export const LEDGER_HEADER_ROWS: readonly (readonly string[])[] = ALL_LOCALES.map(ledgerHeaderCells);

/** 모든 언어의 상태 라벨(소문자) → 상태. 원장 헤딩과 LLM 응답의 상태 문자열을 되읽는다. */
const LABEL_TO_STATUS: ReadonlyMap<string, DecisionStatus> = new Map(
  ALL_LOCALES.flatMap((locale) =>
    (Object.entries(DECISIONS_I18N[locale].status) as [DecisionStatus, string][]).map(
      ([status, label]) => [label.toLowerCase(), status] as const
    )
  )
);

/** 어느 언어든 상태 라벨이면 그 상태, 아니면 null. */
export function statusFromLabel(label: string): DecisionStatus | null {
  return LABEL_TO_STATUS.get(label.trim().toLowerCase()) ?? null;
}
