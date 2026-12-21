// ============================================
// 검색 후보 필터 — 순수 함수
// ============================================
// search_vault가 받는 folder/tags/날짜 범위 조건을 인덱스 엔트리에 적용한다.
// 임베딩 비교 전에 후보를 줄이는 프리필터로 쓰이므로 결과 정확도와 속도를 함께 얻는다.
//
// Vault I/O도 LLM 호출도 하지 않는다. 판정 규칙만 담아 테스트 가능하게 둔다.

import type { Locale, VaultIndexEntry } from "../types";

const j = (value: unknown): string => JSON.stringify(value);
const OPERATORS = "=, !=, >, >=, <, <=, ~";
const RANGE_OPERATORS = ">, >=, <, <=";

/** 필터 검증 오류와 조건 요약 문구. 도구 결과로 채팅에 그대로 보이므로 사용자 언어를 따른다. */
export const ENTRY_FILTER_I18N = {
  en: {
    folderNotString: (v: unknown) => `folder must be a string: ${j(v)}`,
    folderUnparsable: (v: string) => `Could not parse folder: ${v}`,
    tagItemsNotString: (v: unknown) => `tags items must be strings: ${j(v)}`,
    tagsUnparsable: (v: string) => `Could not parse tags: ${v}`,
    tagsWrongType: (v: unknown) => `tags must be a string or an array of strings: ${j(v)}`,
    propertiesWrongType: (v: unknown) =>
      `properties must be a condition string or an array of strings: ${j(v)}`,
    propertyItemNotString: (v: unknown) => `properties items must be strings: ${j(v)}`,
    propertyFormat: (v: string) =>
      `A property condition must look like "key=value": ${v} (supported: ${OPERATORS})`,
    rangeValue: (v: string) =>
      `A range condition (${RANGE_OPERATORS}) needs a number or a YYYY-MM-DD date: ${v}`,
    dateFormat: (key: string, v: unknown) => `${key} must be "YYYY-MM-DD" (got: ${j(v)}).`,
    rangeInverted: (after: string, before: string) =>
      `modifiedAfter (${after}) is later than modifiedBefore (${before}).`,
    folder: (f: string) => `folder "${f}"`,
    tags: (list: string) => `tags ${list}`,
    or: " or ",
    modifiedRange: (a: string, b: string) => `modified ${a} ~ ${b}`,
    modifiedAfter: (a: string) => `modified on or after ${a}`,
    modifiedBefore: (b: string) => `modified on or before ${b}`,
    properties: (list: string) => `properties ${list}`,
    and: " and ",
  },
  ko: {
    folderNotString: (v: unknown) => `folder는 문자열이어야 합니다: ${j(v)}`,
    folderUnparsable: (v: string) => `folder를 해석할 수 없습니다: ${v}`,
    tagItemsNotString: (v: unknown) => `tags의 원소는 문자열이어야 합니다: ${j(v)}`,
    tagsUnparsable: (v: string) => `tags를 해석할 수 없습니다: ${v}`,
    tagsWrongType: (v: unknown) => `tags는 문자열 또는 문자열 배열이어야 합니다: ${j(v)}`,
    propertiesWrongType: (v: unknown) =>
      `properties는 조건 문자열 또는 문자열 배열이어야 합니다: ${j(v)}`,
    propertyItemNotString: (v: unknown) => `properties의 원소는 문자열이어야 합니다: ${j(v)}`,
    propertyFormat: (v: string) =>
      `속성 조건은 "키=값" 형식이어야 합니다: ${v} (지원: ${OPERATORS})`,
    rangeValue: (v: string) =>
      `범위 조건(${RANGE_OPERATORS})의 값은 숫자나 YYYY-MM-DD 날짜여야 합니다: ${v}`,
    dateFormat: (key: string, v: unknown) =>
      `${key}는 "YYYY-MM-DD" 형식이어야 합니다 (받은 값: ${j(v)}).`,
    rangeInverted: (after: string, before: string) =>
      `modifiedAfter(${after})가 modifiedBefore(${before})보다 뒤입니다.`,
    folder: (f: string) => `폴더 "${f}"`,
    tags: (list: string) => `태그 ${list}`,
    or: " 또는 ",
    modifiedRange: (a: string, b: string) => `수정일 ${a} ~ ${b}`,
    modifiedAfter: (a: string) => `수정일 ${a} 이후`,
    modifiedBefore: (b: string) => `수정일 ${b} 까지`,
    properties: (list: string) => `속성 ${list}`,
    and: " 그리고 ",
  },
  ja: {
    folderNotString: (v: unknown) => `folder は文字列である必要があります: ${j(v)}`,
    folderUnparsable: (v: string) => `folder を解釈できません: ${v}`,
    tagItemsNotString: (v: unknown) => `tags の要素は文字列である必要があります: ${j(v)}`,
    tagsUnparsable: (v: string) => `tags を解釈できません: ${v}`,
    tagsWrongType: (v: unknown) => `tags は文字列または文字列の配列である必要があります: ${j(v)}`,
    propertiesWrongType: (v: unknown) =>
      `properties は条件文字列または文字列の配列である必要があります: ${j(v)}`,
    propertyItemNotString: (v: unknown) => `properties の要素は文字列である必要があります: ${j(v)}`,
    propertyFormat: (v: string) =>
      `プロパティ条件は "キー=値" の形式である必要があります: ${v} (対応: ${OPERATORS})`,
    rangeValue: (v: string) =>
      `範囲条件 (${RANGE_OPERATORS}) の値は数値か YYYY-MM-DD 形式の日付である必要があります: ${v}`,
    dateFormat: (key: string, v: unknown) =>
      `${key} は "YYYY-MM-DD" 形式である必要があります (受け取った値: ${j(v)})。`,
    rangeInverted: (after: string, before: string) =>
      `modifiedAfter (${after}) が modifiedBefore (${before}) より後になっています。`,
    folder: (f: string) => `フォルダ "${f}"`,
    tags: (list: string) => `タグ ${list}`,
    or: " または ",
    modifiedRange: (a: string, b: string) => `更新日 ${a} ~ ${b}`,
    modifiedAfter: (a: string) => `更新日 ${a} 以降`,
    modifiedBefore: (b: string) => `更新日 ${b} まで`,
    properties: (list: string) => `プロパティ ${list}`,
    and: " かつ ",
  },
};

/** search_vault의 선택적 필터 조건. 모든 필드가 optional이며 AND로 결합된다. */
export interface SearchFilter {
  /** 이 폴더와 그 하위만. 경로 경계로 비교하므로 "Note"가 "Notes/x.md"를 잡지 않는다. */
  folder?: string;
  /** 이 태그 중 **하나라도** 가진 노트만(OR). 선행 #과 대소문자는 무시한다. */
  tags?: string[];
  /** 이 날짜 00:00(로컬) 이후에 수정된 노트만. "YYYY-MM-DD". */
  modifiedAfter?: string;
  /** 이 날짜 23:59:59.999(로컬)까지 수정된 노트만. "YYYY-MM-DD". */
  modifiedBefore?: string;
  /** 프론트매터 속성 조건. 모든 조건은 AND로 결합된다. */
  properties?: PropertyFilter[];
}

export type PropertyOperator = "=" | "!=" | ">" | ">=" | "<" | "<=" | "~";

export interface PropertyFilter {
  /** 프론트매터 키. 점 표기법으로 중첩 키를 찾을 수 있다. */
  key: string;
  /** =, !=, 숫자·YYYY-MM-DD 날짜 범위 비교, 부분 포함(~). */
  operator: PropertyOperator;
  /** 비교할 스칼라 값. */
  value: string | number | boolean | null;
}

/** "YYYY-MM-DD" 형식 검사. 월/일 범위까지 본다. */
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 프론트매터 날짜 값의 앞부분. "2026-12-05", "2026-12-05T10:00", "2026-12-05 10:00" 을 받는다. */
const ISO_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/;
const PROPERTY_PATTERN = /^(.+?)\s*(>=|<=|!=|=|>|<|~)\s*(.+)$/;

/**
 * "YYYY-MM-DD"를 **로컬 시간** 기준 하루의 시작(00:00:00.000) 밀리초로 바꾼다.
 *
 * `new Date("2026-09-01")`은 UTC 자정으로 해석되어 KST에서는 9월 1일 09:00이 된다.
 * 그러면 9월 1일 새벽에 쓴 노트가 "9월 1일 이후" 조건에서 빠진다. 인덱스의
 * lastModified는 로컬 파일 시각이고 buildDateStr도 로컬 기준이므로 여기서도 맞춘다.
 *
 * @returns 유효하지 않으면 null
 */
export function parseLocalDayStart(value: string): number | null {
  const m = DATE_PATTERN.exec(value.trim());
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  // 2026-02-30처럼 존재하지 않는 날짜는 Date가 다음 달로 넘겨버린다. 되돌려 확인한다.
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d.getTime();
}

/** 하루의 끝(23:59:59.999). modifiedBefore를 그 날짜 **포함**으로 해석하기 위한 값이다. */
export function parseLocalDayEnd(value: string): number | null {
  const start = parseLocalDayStart(value);
  if (start === null) return null;
  const d = new Date(start);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/** 태그 비교용 정규화 — 선행 #과 공백 제거 후 소문자. */
function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").toLowerCase();
}

/** 폴더 비교용 정규화 — 앞뒤 슬래시와 공백 제거. */
function normalizeFolder(folder: string): string {
  return folder.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

/** 속성 조건 문자열의 값을 가능한 경우 JSON 스칼라로 바꾼다. */
function parsePropertyValue(raw: string): string | number | boolean | null {
  const value = raw.trim();
  if (/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    return Number(value);
  }
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null") return null;
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/** `status=active`, `confidence>=0.8` 형식의 속성 조건을 파싱한다. */
export function parsePropertyFilter(raw: string): PropertyFilter | null {
  const match = PROPERTY_PATTERN.exec(raw.trim());
  if (!match) return null;
  const key = match[1].trim();
  if (key === "") return null;
  return {
    key,
    operator: match[2] as PropertyOperator,
    value: parsePropertyValue(match[3]),
  };
}

/**
 * 도구 입력(신뢰할 수 없는 값)에서 SearchFilter를 만든다.
 *
 * 잘못된 값은 조용히 버리지 않고 문제를 모아 돌려준다 — 모델이 `modifiedAfter: "지난달"`
 * 처럼 넘겼을 때 필터가 무시된 채 전체 검색 결과를 받으면, 모델도 사용자도
 * 조건이 적용되지 않았다는 사실을 모른다.
 */
export function normalizeSearchFilter(
  raw: Record<string, unknown>,
  locale: Locale = "en"
): {
  filter: SearchFilter;
  problems: string[];
} {
  const t = ENTRY_FILTER_I18N[locale];
  const filter: SearchFilter = {};
  const problems: string[] = [];

  // 값을 조용히 버리지 않는다. 버리면 필터가 비어 **볼트 전체**를 검색하게 되고, 모델은
  // 범위를 좁혀 물었는데 범위 밖 노트로 답하게 된다. 날짜 필터와 같은 규약으로 오류를 낸다.
  if (raw.folder !== undefined) {
    if (typeof raw.folder !== "string") {
      problems.push(t.folderNotString(raw.folder));
    } else if (raw.folder.trim() !== "") {
      const folder = normalizeFolder(raw.folder);
      if (folder === "") problems.push(t.folderUnparsable(raw.folder));
      else filter.folder = folder;
    }
  }

  if (raw.tags !== undefined) {
    if (Array.isArray(raw.tags)) {
      const nonStrings = raw.tags.filter((t) => typeof t !== "string");
      if (nonStrings.length > 0) {
        problems.push(t.tagItemsNotString(nonStrings));
      }
      const tags = raw.tags
        .filter((t): t is string => typeof t === "string")
        .map(normalizeTag)
        .filter((t) => t !== "");
      if (tags.length > 0) filter.tags = Array.from(new Set(tags));
      else if (raw.tags.length > 0 && nonStrings.length === 0) {
        problems.push(t.tagsUnparsable(JSON.stringify(raw.tags)));
      }
    } else if (typeof raw.tags === "string") {
      // 단일 문자열도 받아준다. 모델이 배열 대신 문자열을 넘기는 일이 잦다.
      if (raw.tags.trim() !== "") {
        const one = normalizeTag(raw.tags);
        if (one === "") problems.push(t.tagsUnparsable(raw.tags));
        else filter.tags = [one];
      }
    } else {
      problems.push(t.tagsWrongType(raw.tags));
    }
  }

  if (raw.properties !== undefined) {
    const values =
      typeof raw.properties === "string"
        ? [raw.properties]
        : Array.isArray(raw.properties)
          ? raw.properties
          : null;
    if (values === null) {
      problems.push(t.propertiesWrongType(raw.properties));
    } else {
      const reported = problems.length;
      const parsed: PropertyFilter[] = [];
      for (const value of values) {
        if (typeof value !== "string") {
          problems.push(t.propertyItemNotString(value));
          continue;
        }
        if (value.trim() === "") continue;
        const condition = parsePropertyFilter(value);
        if (!condition) {
          problems.push(t.propertyFormat(value));
          continue;
        }
        // 범위 비교는 숫자끼리·날짜끼리만 한다. 다른 값은 어떤 노트와도 맞지 않아 조용한 0건이 된다.
        if (isRangeOperator(condition.operator) && !isRangeValue(condition.value)) {
          problems.push(t.rangeValue(value));
          continue;
        }
        parsed.push(condition);
      }
      if (parsed.length > 0) filter.properties = parsed;
      // 빈 문자열뿐인 배열은 조건이 사라져 볼트 전체를 검색한다. tags 처럼 문제로 알린다.
      else if (Array.isArray(raw.properties) && values.length > 0 && problems.length === reported) {
        problems.push(t.propertyFormat(j(raw.properties)));
      }
    }
  }

  for (const key of ["modifiedAfter", "modifiedBefore"] as const) {
    const value = raw[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" || parseLocalDayStart(value) === null) {
      problems.push(t.dateFormat(key, value));
      continue;
    }
    filter[key] = value.trim();
  }

  // 범위가 뒤집혀 있으면 어떤 노트도 통과하지 못한다. 조용한 0건보다 알려주는 게 낫다.
  if (filter.modifiedAfter && filter.modifiedBefore) {
    const after = parseLocalDayStart(filter.modifiedAfter);
    const before = parseLocalDayEnd(filter.modifiedBefore);
    if (after !== null && before !== null && after > before) {
      problems.push(t.rangeInverted(filter.modifiedAfter, filter.modifiedBefore));
    }
  }

  return { filter, problems };
}

/**
 * 적용된 조건을 사람이 읽을 한 줄로 만든다. 검색 결과 헤더와 0건 안내에 쓴다.
 * 모델이 넘긴 조건을 되비쳐 주면, 의도와 다른 필터가 걸렸을 때 스스로 고칠 수 있다.
 *
 * @returns 조건이 없으면 빈 문자열
 */
export function describeFilter(filter: SearchFilter, locale: Locale = "en"): string {
  const t = ENTRY_FILTER_I18N[locale];
  const parts: string[] = [];
  if (filter.folder !== undefined) parts.push(t.folder(filter.folder));
  if (filter.tags !== undefined && filter.tags.length > 0) {
    parts.push(t.tags(filter.tags.map((tag) => `#${tag}`).join(t.or)));
  }
  if (filter.modifiedAfter !== undefined && filter.modifiedBefore !== undefined) {
    parts.push(t.modifiedRange(filter.modifiedAfter, filter.modifiedBefore));
  } else if (filter.modifiedAfter !== undefined) {
    parts.push(t.modifiedAfter(filter.modifiedAfter));
  } else if (filter.modifiedBefore !== undefined) {
    parts.push(t.modifiedBefore(filter.modifiedBefore));
  }
  if (filter.properties !== undefined && filter.properties.length > 0) {
    parts.push(
      t.properties(
        filter.properties.map((p) => `${p.key}${p.operator}${String(p.value)}`).join(t.and)
      )
    );
  }
  return parts.join(", ");
}

/** 적용할 조건이 하나도 없는 필터인지. 프리필터 자체를 건너뛰는 판정에 쓴다. */
export function isFilterEmpty(filter: SearchFilter): boolean {
  return (
    filter.folder === undefined &&
    (filter.tags === undefined || filter.tags.length === 0) &&
    filter.modifiedAfter === undefined &&
    filter.modifiedBefore === undefined &&
    (filter.properties === undefined || filter.properties.length === 0)
  );
}

/** 엔트리가 폴더 조건을 만족하는지. 경로 경계(`/`)로 비교한다. */
function matchesFolder(path: string, folder: string): boolean {
  // 빈 폴더는 볼트 루트를 뜻하므로 전체 통과.
  if (folder === "") return true;
  return path === folder || path.startsWith(`${folder}/`);
}

const MISSING = Symbol("missing-frontmatter-property");

/** 대소문자를 무시해 프론트매터 키를 찾고, 점 표기법으로 중첩 객체를 순회한다. */
function getPropertyValue(
  frontmatter: Record<string, unknown> | undefined,
  path: string
): unknown {
  let current: unknown = frontmatter;
  for (const segment of path.split(".").map((part) => part.trim())) {
    if (!current || typeof current !== "object" || Array.isArray(current) || segment === "") {
      return MISSING;
    }
    const object = current as Record<string, unknown>;
    const key = Object.keys(object).find(
      (candidate) => candidate.toLowerCase() === segment.toLowerCase()
    );
    if (key === undefined) return MISSING;
    current = object[key];
  }
  return current;
}

function equalsPropertyValue(actual: unknown, expected: PropertyFilter["value"]): boolean {
  if (typeof actual === "string" && typeof expected === "string") {
    return actual.trim().toLowerCase() === expected.trim().toLowerCase();
  }
  return actual === expected;
}

function numericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    typeof value === "string" &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())
  ) {
    return Number(value);
  }
  return null;
}

/** 날짜·날짜시각 문자열의 날짜 부분(YYYY-MM-DD). 범위 조건에서 날짜끼리 비교할 때 쓴다. */
function isoDateValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ISO_DATE_PREFIX.exec(value.trim())?.[1] ?? null;
}

function isRangeOperator(operator: PropertyOperator): boolean {
  return operator === ">" || operator === ">=" || operator === "<" || operator === "<=";
}

/** 범위 조건의 기준값이 될 수 있는지. rangeOrder 가 비교하는 두 종류와 같고, 날짜는 달력에 있는 날이어야 한다. */
function isRangeValue(value: PropertyFilter["value"]): boolean {
  if (numericValue(value) !== null) return true;
  const date = isoDateValue(value);
  return date !== null && parseLocalDayStart(date) !== null;
}

/** 범위 조건에서 실제 값이 기준보다 작은지·같은지·큰지(음수·0·양수). 숫자끼리, 날짜끼리만 비교한다. */
function rangeOrder(actual: unknown, expected: PropertyFilter["value"]): number | null {
  const expectedNumber = numericValue(expected);
  if (expectedNumber !== null) {
    const actualNumber = numericValue(actual);
    if (actualNumber === null) return null;
    if (actualNumber === expectedNumber) return 0;
    return actualNumber < expectedNumber ? -1 : 1;
  }
  // YYYY-MM-DD 는 사전순이 곧 날짜순이다. 시각이 붙은 값은 날짜만 본다.
  const expectedDate = isoDateValue(expected);
  const actualDate = isoDateValue(actual);
  if (expectedDate === null || actualDate === null) return null;
  if (actualDate === expectedDate) return 0;
  return actualDate < expectedDate ? -1 : 1;
}

function matchesPropertyValue(actual: unknown, filter: PropertyFilter): boolean {
  const values = Array.isArray(actual) ? actual : [actual];
  if (filter.operator === "=") {
    return values.some((value) => equalsPropertyValue(value, filter.value));
  }
  if (filter.operator === "!=") {
    return values.every((value) => !equalsPropertyValue(value, filter.value));
  }
  if (filter.operator === "~") {
    const expected = String(filter.value).toLowerCase();
    return values.some((value) => String(value).toLowerCase().includes(expected));
  }

  return values.some((value) => inRange(value, filter));
}

/** 값 하나가 범위 조건(>, >=, <, <=)을 만족하는지 */
function inRange(value: unknown, filter: PropertyFilter): boolean {
  const order = rangeOrder(value, filter.value);
  if (order === null) return false;
  if (filter.operator === ">") return order > 0;
  if (filter.operator === ">=") return order >= 0;
  if (filter.operator === "<") return order < 0;
  return order <= 0;
}

/** 키 비교용 정규화. getPropertyValue 처럼 대소문자와 점 표기 조각의 공백을 무시한다. */
function normalizedKey(key: string): string {
  return key.split(".").map((part) => part.trim().toLowerCase()).join(".");
}

/**
 * 속성 조건을 모두 만족하는지. 같은 키의 범위 조건은 배열의 한 값이 모두 만족해야 한다.
 * 예전에는 조건마다 따로 봐, date: [2026-11-30, 2027-01-01] 노트가 12월 범위(>=12-01, <=12-31)에 걸렸다.
 */
function matchesProperties(
  frontmatter: Record<string, unknown> | undefined,
  properties: readonly PropertyFilter[]
): boolean {
  const ranges = new Map<string, PropertyFilter[]>();
  for (const property of properties) {
    if (isRangeOperator(property.operator)) {
      const key = normalizedKey(property.key);
      ranges.set(key, [...(ranges.get(key) ?? []), property]);
      continue;
    }
    const actual = getPropertyValue(frontmatter, property.key);
    if (actual === MISSING || !matchesPropertyValue(actual, property)) return false;
  }
  for (const group of ranges.values()) {
    const actual = getPropertyValue(frontmatter, group[0].key);
    if (actual === MISSING) return false;
    const values = Array.isArray(actual) ? actual : [actual];
    if (!values.some((value) => group.every((condition) => inRange(value, condition)))) return false;
  }
  return true;
}

/** 엔트리가 필터를 통과하는지 판정한다. 모든 조건은 AND, tags 내부만 OR이다. */
export function matchesFilter(entry: VaultIndexEntry, filter: SearchFilter): boolean {
  if (filter.folder !== undefined && !matchesFolder(entry.path, filter.folder)) {
    return false;
  }

  if (filter.tags !== undefined && filter.tags.length > 0) {
    const entryTags = new Set((entry.tags ?? []).map(normalizeTag));
    if (!filter.tags.some((t) => entryTags.has(t))) return false;
  }

  if (filter.modifiedAfter !== undefined) {
    const after = parseLocalDayStart(filter.modifiedAfter);
    if (after !== null && entry.lastModified < after) return false;
  }

  if (filter.modifiedBefore !== undefined) {
    const before = parseLocalDayEnd(filter.modifiedBefore);
    if (before !== null && entry.lastModified > before) return false;
  }

  return matchesProperties(entry.frontmatter, filter.properties ?? []);
}

/**
 * 인덱스에서 필터를 통과한 엔트리만 담은 새 Map을 만든다.
 *
 * 원본 Map을 변형하지 않는다. 반환된 Map은 시드 벡터 검색과 그래프 순회 양쪽에
 * 쓰이므로, 필터에서 빠진 노트는 이웃으로도 등장하지 않는다 — 필터를 걸었으면
 * 그 밖의 노트는 어떤 경로로도 결과에 들어오지 않아야 한다.
 */
export function filterIndex(
  index: Map<string, VaultIndexEntry>,
  filter: SearchFilter
): Map<string, VaultIndexEntry> {
  if (isFilterEmpty(filter)) return index;

  const out = new Map<string, VaultIndexEntry>();
  for (const [path, entry] of index) {
    if (matchesFilter(entry, filter)) out.set(path, entry);
  }
  return out;
}
