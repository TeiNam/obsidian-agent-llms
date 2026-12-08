// ============================================
// 결정 원장 — 순수 함수
// ============================================
// "왜 X를 선택했나?"와 "아직 열린 약속은?"은 볼트에 답이 있는데도 답하기 어려운
// 질문이다. 결정은 회의록·일지·대화에 흩어져 있고, 나중에 뒤집힌 결정과 유효한 결정이
// 같은 무게로 검색되기 때문이다.
//
// 이 모듈은 흩어진 결정을 한 노트(원장)에 모으고, 뒤집힌 결정은 대체 관계로 표시한다.
// LLM은 추출만 하고, 상태 판정과 병합은 여기서 규칙으로 처리한다 — 상태를 LLM이
// 매번 추측하면 같은 결정이 실행마다 다른 상태로 기록된다.

import { parseJsonArray, toStringArray, toTrimmedString } from "./llm-json";
import { formatNoteLink, parseNoteLinks, pathWithoutExtension } from "./wiki-link";
import { toolI18n } from "../tool-result-i18n";
import type { Locale } from "../types";
import { outputLanguageInstruction } from "../output-language";
import { LEDGER_HEADER_ROWS, decisionsI18n, ledgerHeaderCells, statusFromLabel } from "./decisions-i18n";

/** 결정의 현재 상태. */
export type DecisionStatus = "open" | "done" | "superseded";

/** 원장 항목 1건. */
export interface DecisionEntry {
  /** 무엇을 결정했는지. 이 값이 항목의 신원이다. */
  decision: string;
  /** 왜 그렇게 결정했는지. 비어 있으면 원장의 가치가 절반으로 줄어든다. */
  rationale: string;
  /** 근거가 된 노트 경로들. 검증 가능한 출처가 없는 항목은 받지 않는다. */
  sources: string[];
  /** 결정 시점 "YYYY-MM-DD". 알 수 없으면 빈 문자열. */
  decidedOn: string;
  /** 담당자. 알 수 없으면 빈 문자열 — 추측해서 채우지 않는다. */
  owner: string;
  /** 기한 "YYYY-MM-DD". 없으면 빈 문자열. */
  due: string;
  status: DecisionStatus;
  /** 이 결정을 대체한 결정의 문구. status가 superseded일 때만 의미가 있다. */
  supersededBy: string;
}

/** LLM이 돌려준 상태 문자열을 union으로 좁힌다. 모르는 값은 open으로 둔다. */
function normalizeStatus(value: unknown): DecisionStatus {
  const v = toTrimmedString(value).toLowerCase();
  if (v === "done" || v === "superseded") return v;
  // 원장 라벨(모든 언어)로 온 상태도 받는다.
  const fromLabel = statusFromLabel(v);
  if (fromLabel !== null) return fromLabel;
  // 모르는 값을 done으로 접으면 열린 약속이 조용히 사라진다. open이 안전한 기본값이다.
  return "open";
}

/** 실제로 존재하는 "YYYY-MM-DD" 날짜만 통과시킨다. */
function normalizeDate(value: unknown): string {
  const v = toTrimmedString(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? v
    : "";
}

/**
 * 임의 객체를 DecisionEntry로 정규화한다. 유효하지 않으면 null.
 *
 * decision과 sources가 모두 있어야 유효하다. 출처 없는 결정은 검증할 수 없고,
 * 검증할 수 없는 항목이 원장에 쌓이면 원장 전체를 믿을 수 없게 된다.
 *
 * @param allowedPaths 주면 이 집합에 있는 근거 경로만 남긴다. LLM은 프롬프트에 없던
 *   경로를 지어내는 일이 흔하고, 원장에 실재하지 않는 근거가 쌓이면 검증 자체가 불가능해
 *   진다. 남는 근거가 없으면 항목을 버린다.
 */
export function normalizeDecision(
  raw: unknown,
  allowedPaths?: ReadonlySet<string>
): DecisionEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const decision = toTrimmedString(obj.decision);
  const sources = toStringArray(obj.sources)
    .map((s) => s.trim())
    .filter((s) => s !== "" && (allowedPaths === undefined || allowedPaths.has(s)));

  if (decision === "" || sources.length === 0) return null;

  return {
    decision,
    rationale: toTrimmedString(obj.rationale),
    sources,
    decidedOn: normalizeDate(obj.decidedOn),
    owner: toTrimmedString(obj.owner),
    due: normalizeDate(obj.due),
    status: normalizeStatus(obj.status),
    supersededBy: toTrimmedString(obj.supersededBy),
  };
}

/**
 * LLM 응답에서 결정 목록을 파싱한다. ok=false는 해석 실패이고 "결정 없음"과 다르다.
 *
 * @param allowedPaths 근거로 인정할 경로 집합(보통 이번 검색 결과). 생략하면 제한하지 않는다.
 */
export function parseDecisionReport(llmText: unknown, allowedPaths?: ReadonlySet<string>) {
  return parseJsonArray(llmText, (raw) => normalizeDecision(raw, allowedPaths));
}

/**
 * 결정 문구 비교용 정규화 — 같은 결정을 다르게 적은 경우를 합치기 위함이다.
 *
 * **의미를 갖는 기호는 남긴다.** 모든 문장부호를 지우면 `C#를 쓴다`와 `C++를 쓴다`,
 * `A > B`와 `A < B`가 같은 키가 되어 mergeLedger가 서로 다른 결정을 하나로 합친다 —
 * 하나가 사라지고 상태·근거까지 섞인다.
 *
 * **지울 것만** 열거한다(허용 목록이 아니다). 두 방식의 실패 방향이 다르다:
 *  - 허용 목록에서 빠뜨린 문자 → 지워짐 → 서로 다른 결정이 한 키가 됨 → **항목 손실**
 *  - 지울 목록에서 빠뜨린 문자 → 남음 → 같은 결정이 두 항목이 됨 → 중복 행
 *
 * 손실이 중복보다 나쁘므로 안전한 쪽으로 실패하는 지울 목록을 쓴다. 실제로 허용 목록으로
 * 뒀을 때 `#`·`+`·`<`·`>`를 넣고도 `=`를 빠뜨려 `A > B`와 `A >= B`가 한 키가 됐다.
 *
 * 지우는 것은 문장 장식뿐이다 — 마침표·쉼표·느낌표·물음표·따옴표·괄호·중점.
 * 연산자·언어 이름에 쓰이는 기호(`# + - * / < > = & ~ ^ %`)는 전부 남는다.
 */
const DECISION_KEY_DECORATION = /[.,!?;:'"“”‘’«»()[\]{}·…]+/gu;

export function decisionKey(decision: string): string {
  return decision
    .toLowerCase()
    .replace(DECISION_KEY_DECORATION, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 기존 원장과 새로 추출한 결정을 병합한다.
 *
 * 규칙:
 *  - 같은 결정(정규화 문구 기준)은 한 항목으로 합치고, 새 정보로 빈 칸만 채운다.
 *    이미 채워진 값을 새 추출로 덮어쓰지 않는다 — 사용자가 손으로 고친 값을 LLM 추출이
 *    되돌리면 원장을 신뢰할 수 없다.
 *  - 상태는 진행 방향으로만 바뀐다: open → done/superseded. 되돌리지 않는다.
 *    LLM이 오래된 노트를 다시 읽어 "아직 열려 있다"고 판단하는 일이 흔하다.
 *  - supersededBy가 가리키는 결정이 원장에 있으면 그 항목을 superseded로 표시한다.
 *  - 출처는 합집합으로 누적한다.
 *
 * 원본 배열을 변형하지 않는다.
 */
export function mergeLedger(
  existing: readonly DecisionEntry[],
  incoming: readonly DecisionEntry[]
): DecisionEntry[] {
  const byKey = new Map<string, DecisionEntry>();
  const order: string[] = [];

  const put = (entry: DecisionEntry): void => {
    const key = decisionKey(entry.decision);
    if (key === "") return;

    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, { ...entry, sources: [...entry.sources] });
      order.push(key);
      return;
    }

    byKey.set(key, {
      // 문구는 기존 것을 유지한다 — 사용자가 다듬었을 수 있다.
      decision: current.decision,
      rationale: current.rationale !== "" ? current.rationale : entry.rationale,
      sources: [...new Set([...current.sources, ...entry.sources])],
      decidedOn: current.decidedOn !== "" ? current.decidedOn : entry.decidedOn,
      owner: current.owner !== "" ? current.owner : entry.owner,
      due: current.due !== "" ? current.due : entry.due,
      status: advanceStatus(current.status, entry.status),
      supersededBy: current.supersededBy !== "" ? current.supersededBy : entry.supersededBy,
    });
  };

  for (const entry of existing) put(entry);
  for (const entry of incoming) put(entry);

  // supersededBy가 가리키는 결정을 superseded로 표시한다.
  // 판정은 effectiveStatus가 단일 출처로 갖는다 — 승인 화면이 같은 함수를 쓴다.
  for (const key of order) {
    const entry = byKey.get(key)!;
    const status = effectiveStatus(entry);
    if (status !== entry.status) byKey.set(key, { ...entry, status });
  }

  return order.map((key) => byKey.get(key)!);
}

/**
 * 승인 시 원장에 기록될 **유효 상태**.
 *
 * `mergeLedger`는 `supersededBy`가 자신이 아닌 다른 결정을 가리키면 그 항목을
 * `superseded`로 바꾼다. LLM은 `status: "open"`과 `supersededBy: "B로 간다"`를 같이
 * 돌려주는 일이 흔한데, 승인 화면이 원시 `status`를 그대로 보여주면 사용자는 "열림"으로
 * 보고 승인한 뒤 원장에서 "대체됨"을 발견한다 — 보지 않은 상태 전환을 승인한 셈이다.
 *
 * 화면과 병합이 같은 함수를 쓰게 해서 두 판정이 갈라지지 않게 한다.
 */
export function effectiveStatus(entry: DecisionEntry): DecisionStatus {
  const targetKey = decisionKey(entry.supersededBy);
  const selfKey = decisionKey(entry.decision);
  // 자기 자신을 가리키는 supersededBy는 대체가 아니다.
  if (targetKey !== "" && targetKey !== selfKey) return "superseded";
  return entry.status;
}

/** 상태는 진행 방향으로만 바뀐다. */
function advanceStatus(current: DecisionStatus, next: DecisionStatus): DecisionStatus {
  if (current === "superseded" || next === "superseded") return "superseded";
  if (current === "done" || next === "done") return "done";
  return "open";
}

/** 원장에 기록할 Sentinel_Block 키. */
export const DECISION_BLOCK_KEY = "decisions";

/** 원장 노트 파일명. */
export const DECISION_LEDGER_FILE = "Decisions.md";

/**
 * 원장을 마크다운 표로 렌더한다.
 *
 * 상태 순(열림 → 완료 → 대체됨)으로 묶는다. 열린 약속을 먼저 보여주는 것이 원장을
 * 여는 주된 이유이고, 뒤집힌 결정이 위에 있으면 유효한 결정을 가린다.
 */
export function formatLedger(
  entries: readonly DecisionEntry[],
  unparsed: readonly string[] = [],
  locale?: Locale
): string {
  if (entries.length === 0 && unparsed.length === 0) return toolI18n(locale).ledgerEmpty;

  const order: DecisionStatus[] = ["open", "done", "superseded"];
  const t = decisionsI18n(locale);
  const headerRow = `| ${ledgerHeaderCells(locale).join(" | ")} |`;
  const lines: string[] = [];

  for (const status of order) {
    const group = entries.filter((e) => e.status === status);
    if (group.length === 0) continue;

    lines.push(`### ${t.status[status]} (${group.length})`, "");
    lines.push(headerRow);
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const e of group) {
      const sources = e.sources
        .map((path) => formatNoteLink(pathWithoutExtension(path)))
        .join(" ");
      // 대체 대상을 결정 칸에 화살표로 붙이지 않는다. 결정 문구에 " → "가 들어 있으면
      // (예: "모놀리식 → 마이크로서비스로 전환한다") 되읽을 때 문구가 잘리고 잘린
      // 뒷부분이 대체 대상으로 들어간다. 두 결정의 문구가 잘려 같아지면 병합에서
      // 하나로 합쳐져 항목이 사라지기까지 한다. 별 칸이면 모호성이 아예 없다.
      lines.push(
        `| ${cell(e.decision)} | ${cell(e.rationale)} | ${cell(e.owner)} | ` +
          `${cell(e.due)} | ${cell(e.supersededBy)} | ${cell(sources)} |`
      );
    }
    lines.push("");
  }

  // 해석하지 못한 행은 원문 그대로 뒤에 붙인다. 사용자가 손으로 쓴 것을 도구가 지우지
  // 않는다 — 형식이 어긋난 행이 하나 있다고 그 행을 삭제하는 것은 최악의 실패다.
  if (unparsed.length > 0) {
    lines.push(`### ${t.unparsedHeading}`, "");
    lines.push(t.unparsedNote, "");
    lines.push(headerRow);
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const line of unparsed) lines.push(line.trim());
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

/**
 * 표 칸에 넣을 문자열을 안전하게 만든다.
 * 파이프와 줄바꿈이 그대로 들어가면 표 구조가 깨져 원장 전체가 읽히지 않는다.
 */
function cell(value: string): string {
  const v = value
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
  return v === "" ? "—" : v;
}

/**
 * 결정 추출 프롬프트를 만든다.
 *
 * 상태·담당·기한을 "모르면 비워라"라고 명시한다. 추측해서 채우면 원장이 근거 없는
 * 값으로 오염되고, 그걸 사용자가 확인할 방법이 없다.
 */
export function buildDecisionPrompt(
  topic: string,
  notes: ReadonlyArray<{ path: string; excerpt: string }>,
  locale?: Locale
): string {
  const context = notes.map((n) => `## ${n.path}\n${n.excerpt}`).join("\n\n");

  return [
    `Extract the decisions that were actually made about "${topic}" from the notes below.`,
    "",
    "Rules:",
    "- Extract only what counts as a decision. Ideas, candidates, and items still under discussion are not decisions.",
    "- In `sources`, write the note paths that support the decision exactly as they appear in the context below. Never invent paths.",
    "- In `rationale`, write only the reasons stated in the notes. Do not write inferred reasons.",
    "- Fill `owner`, `due`, and `decidedOn` only when the notes state them explicitly; otherwise leave them as empty strings.",
    "- `status` is one of open/done/superseded. If there is no evidence to decide, use open.",
    "- If a decision overturned another decision, put the new decision's wording in the overturned one's `supersededBy`.",
    "",
    "Output only a JSON array. If there are no decisions, output `[]`.",
    "Each element:",
    '{"decision":"","rationale":"","sources":[""],"decidedOn":"","owner":"","due":"","status":"open","supersededBy":""}',
    "",
    outputLanguageInstruction(locale),
    "",
    "---",
    context,
  ].join("\n");
}

/** 표 칸 값을 되읽는다. cell()의 역변환 — 이스케이프 해제 + 빈 칸 표시 복원. */
function uncell(value: string): string {
  const v = value.trim();
  if (v === "—") return "";
  return v.replace(/\\([\\|])/g, "$1").trim();
}

/** 짝수 개 백슬래시 뒤의 파이프만 표 칸 구분자로 본다. */
function splitTableCells(trimmedLine: string): string[] {
  const line = trimmedLine.replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let start = 0;

  for (let i = 0; i < line.length; i++) {
    if (line[i] !== "|") continue;

    let backslashes = 0;
    for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) backslashes++;
    if (backslashes % 2 === 1) continue;

    cells.push(line.slice(start, i).trim());
    start = i + 1;
  }

  cells.push(line.slice(start).trim());
  return cells;
}

/**
 * formatLedger가 만든 마크다운을 DecisionEntry 목록으로 되읽는다.
 *
 * 원장을 노트에 표로 저장하는 이유는 사용자가 직접 고칠 수 있어야 하기 때문이다.
 * 고친 값을 다음 추출이 되돌리지 않으려면 그 값을 읽어올 수 있어야 하므로, 별도
 * 데이터 파일을 두지 않고 표를 그대로 되읽는다.
 *
 * 왕복이 완전하지 않은 지점(문서화된 손실):
 *  - `rationale`의 줄바꿈은 formatLedger에서 공백으로 접히므로 복원되지 않는다.
 *  - `decidedOn`은 표에 실리지 않아 되읽을 수 없다. 병합에서 빈 칸으로 취급되며,
 *    새 추출이 값을 갖고 있으면 그때 채워진다.
 */
export function parseLedger(markdown: string): DecisionEntry[] {
  return parseLedgerDetailed(markdown).entries;
}

/** 되읽기 결과. `unparsed`는 표 행인데 항목으로 해석하지 못한 원문 줄이다. */
export interface LedgerParseResult {
  entries: DecisionEntry[];
  /**
   * 해석하지 못한 표 행의 원문.
   *
   * 사용자가 상태 헤딩을 바꾸거나 근거 칸을 일반 텍스트·마크다운 링크로 고치면 그 행을
   * 항목으로 만들 수 없다. 그냥 버리면 다음 승인이 생성 블록을 교체할 때 **그 행이
   * 삭제된다** — 사용자가 손으로 쓴 것을 도구가 지우는 것이므로 원문을 돌려준다.
   */
  unparsed: string[];
}

/** parseLedger의 상세 형태. 해석하지 못한 행까지 돌려준다. */
export function parseLedgerDetailed(markdown: string): LedgerParseResult {
  const out: DecisionEntry[] = [];
  const unparsed: string[] = [];
  let status: DecisionStatus | null = null;

  for (const line of markdown.split("\n")) {
    const heading = /^(#{1,6})\s+(\S+)/.exec(line.trim());
    if (heading) {
      // 모든 언어의 라벨을 받는다 — 이전 버전이 한국어로 쓴 원장도 읽어야 한다.
      status = heading[1].length === 3 ? statusFromLabel(heading[2]) : null;
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    // 상태 헤딩을 못 읽었으면 그 아래 표 행도 항목으로 만들 수 없다. 원문을 보존한다.
    if (status === null) {
      if (!isTableFurniture(trimmed)) unparsed.push(line);
      continue;
    }

    // 이스케이프된 파이프(\|)를 칸 구분자로 오인하지 않도록 분리한다.
    const rawCells = splitTableCells(trimmed);
    // 헤더 행과 구분선은 건너뛴다(보존 대상도 아니다 — formatLedger가 다시 만든다).
    //
    // 접두어("| ---" / "| 결정 |")로 판정하면 안 된다 — `---`로 시작하는 결정 문구나
    // "결정"이라는 결정 문구가 그 행을 구분선/헤더로 오인시켜 **항목이 사라진다**.
    // 칸 내용으로 판정하면 그런 오인이 없다.
    if (isTableFurniture(trimmed)) continue;

    // 5칸(대체 칸 없음) 또는 6칸(정본)만 항목으로 읽는다. 사용자가 일곱 번째 열을
    // 추가했으면 그 내용을 이해할 수 없고, 정상 행으로 처리하면 다음 승인에서
    // formatLedger가 표를 다시 쓸 때 그 열이 조용히 삭제된다.
    if (rawCells.length < 5 || rawCells.length > 6) {
      unparsed.push(line);
      continue;
    }

    const cells = rawCells.map(uncell);

    // 6칸(대체 칸 포함)이 정본이다. 사용자가 손으로 5칸 행을 적었을 수도 있으므로
    // 그 경우 마지막 칸을 근거로 보고 대체 대상은 비운다.
    const hasSupersededColumn = cells.length >= 6;
    const [decision, rationale, owner, due] = cells;
    const supersededBy = hasSupersededColumn ? cells[4] : "";
    const sourceCell = hasSupersededColumn ? cells[5] : cells[4];

    if (decision === "") {
      unparsed.push(line);
      continue;
    }

    // 위키링크에서 경로를 되읽는다. .md는 formatLedger가 떼므로 다시 붙인다.
    //
    // 별칭(`|`)과 헤딩 앵커(`#`)를 먼저 떼야 한다. 사용자가 원장에서
    // `[[Meetings/a|회의]]`처럼 고치면 그대로 `Meetings/a|회의.md`가 근거로 저장되고,
    // 다음 병합에서 정상 경로와 별개 항목으로 중복된다.
    // 위키링크와 마크다운 링크를 모두 읽는다. 근거 파일명에 `#`·`|`가 있으면 formatLedger가
    // 마크다운 링크로 쓰므로, 한 형태만 읽으면 그 행이 "해석하지 못한 행"으로 밀려나고
    // 같은 결정이 다시 추가되어 중복된다.
    const sources = parseNoteLinks(sourceCell)
      .map((link) => link.target)
      .filter((path) => path !== "")
      // formatLedger가 확장자를 떼고 쓰므로 다시 붙인다. 이미 붙어 있으면 원문을 유지한다 —
      // 소문자로 정규화하면 대소문자 구분 파일시스템에서 다른 파일이 된다.
      .map((path) => (/\.md$/i.test(path) ? path : `${path}.md`));
    // 근거 칸을 일반 텍스트나 마크다운 링크로 고친 행이 여기 온다. 항목으로 만들 수는
    // 없지만 사용자가 쓴 것이므로 지우지 않는다.
    if (sources.length === 0) {
      unparsed.push(line);
      continue;
    }

    out.push({
      decision,
      rationale,
      sources,
      decidedOn: "",
      owner,
      due,
      status,
      supersededBy,
    });
  }

  return { entries: out, unparsed };
}

/** 표의 헤더 행이거나 구분선인지. formatLedger가 다시 만들므로 보존 대상이 아니다. */
function isTableFurniture(trimmedLine: string): boolean {
  const cells = splitTableCells(trimmedLine);
  if (cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))) return true;
  // 헤더 판정은 **전체 칸 이름과 칸 수가 모두 일치**할 때만 참이다. 앞 두 칸만 보면
  // 결정 문구가 "결정"이고 이유가 "이유"인 정상 행이 헤더로 오인되어, 다음 승인에서
  // 표를 다시 쓸 때 그 결정이 조용히 삭제된다.
  // 언어마다 헤더가 다르므로 어느 언어의 헤더와든 전부 일치하면 헤더다.
  return LEDGER_HEADER_ROWS.some(
    (header) => cells.length === header.length && cells.every((cell, i) => cell === header[i])
  );
}
