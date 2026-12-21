// read_note·read_notes 가 모델에 보내는 노트 본문 — 길이 상한과, 잘린 뒤 이어 읽을 offset·헤딩 안내

import type { SectionHeading } from "./note-section";
import { throwIfAborted } from "./abort-utils";

/**
 * 모델에 보내는 노트 글자 수 상한. noteChars 는 노트(첨부) 하나, bundleChars 는 read_notes 한 번(첨부 전체)이다.
 * 도구 결과는 한 답 안에서 줄지 않고 라운드마다 다시 가므로, 노트 하나가 그 답의 문맥을 다 채우지 않게 한다.
 */
export interface ReadLimits {
  noteChars: number;
  bundleChars: number;
}

/** 예산을 셀 수 없거나 한도를 받지 못했을 때 쓰는 한도. 묶음이 노트 하나보다 커야 첫 노트가 늘 들어간다. */
export const DEFAULT_READ_LIMITS: ReadLimits = { noteChars: 40_000, bundleChars: 100_000 };

/**
 * 대화 예산(토큰)에 맞춘 한도. 노트 하나는 예산의 1/4, 한 번에 읽는 묶음은 1/2 까지 쓴다.
 * 한글·한자·가나는 글자마다 한 토큰이라 글자 수를 토큰 수와 같게 잡는다. 영문만 쓰면 2.5배 넉넉하다.
 */
export function readLimitsFor(budgetTokens: number): ReadLimits {
  if (!Number.isFinite(budgetTokens)) return DEFAULT_READ_LIMITS;
  const chars = Math.max(0, budgetTokens);
  return { noteChars: Math.floor(chars / 4), bundleChars: Math.floor(chars / 2) };
}

/** 첨부(경로 → 본문)마다 보낼 앞부분 길이. 파일마다 노트 한도, 모두 합쳐 묶음 한도까지다. */
export function attachmentShownLengths(
  files: ReadonlyMap<string, string>,
  limits: ReadLimits
): Map<string, number> {
  let left = limits.bundleChars;
  return new Map(
    [...files].map(([path, text]) => {
      const shown = keptLength(text, Math.min(limits.noteChars, left));
      left -= shown;
      return [path, shown] as const;
    })
  );
}

/** text 를 maxChars 이하로 자를 때 남길 길이. 이모지 같은 글자(서로게이트 쌍)를 반으로 쪼개지 않는다. */
export function keptLength(text: string, maxChars: number): number {
  if (text.length <= maxChars) return text.length;
  const code = text.charCodeAt(maxChars - 1);
  return code >= 0xd800 && code <= 0xdbff ? maxChars - 1 : maxChars;
}

/** 잘린 노트 안내에 적는 헤딩 수 */
const CUT_HEADINGS_SHOWN = 50;

/**
 * 잘린 노트 끝에 붙이는 안내. next 는 이어 읽을 offset(text 기준 글자 위치), total 은 text 의 길이다.
 * headings 가 비면 이어 읽을 헤딩이 없다는 뜻이다.
 */
export type NoteCutNotice = (next: number, total: number, headings: string) => string;

/**
 * text 를 start 글자부터 상한까지 남기고, 잘렸으면 이어 읽을 offset 과 헤딩(잘린 자리가 든 절과 그 뒤 절들)을 안내한다.
 * headingsOf 는 잘라야 할 때만 부른다. 헤딩의 offset 은 text 기준이어야 하고, 기준이 다르면 빈 목록을 준다.
 * 예전에는 헤딩만 안내해, 하위 헤딩이 없는 긴 절은 다시 읽어도 같은 앞부분이 나왔다.
 */
export function capNoteText(
  text: string,
  maxChars: number,
  headingsOf: () => readonly SectionHeading[],
  notice: NoteCutNotice,
  start = 0
): string {
  const rest = text.slice(start);
  if (rest.length <= maxChars) return rest;
  const end = start + keptLength(rest, maxChars);
  const headings = headingsOf();
  const next = headings.findIndex((h) => h.offset >= end);
  // 잘린 자리가 든 절부터. 첫 헤딩 앞에서 잘렸으면 첫 헤딩부터다.
  const from = Math.max(0, (next === -1 ? headings.length : next) - 1);
  const names = headings.slice(from).map((h) => h.heading);
  const shown = names.slice(0, CUT_HEADINGS_SHOWN).join(", ") + (names.length > CUT_HEADINGS_SHOWN ? ", …" : "");
  return `${text.slice(start, end)}\n\n${notice(end, text.length, shown)}`;
}

/** read_note 의 offset 인자. 없거나 빈 문자열이면 0(작은 모델은 선택 인자를 "" 로 채운다), 0 이상의 정수(숫자 문자열 포함)가 아니면 null. */
export function readOffset(raw: unknown): number | null {
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return 0;
  const value = typeof raw === "string" ? Number(raw) : raw;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** read_notes 한 번에 받는 경로 수 */
export const READ_NOTES_MAX_PATHS = 50;

/** read_notes 의 paths 인자. 문자열 경로 1~최대 개수가 아니면 null. 겹치는 경로는 한 번만 읽는다. */
export function notePaths(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  if (!raw.every((path): path is string => typeof path === "string" && path.trim() !== "")) return null;
  const unique = [...new Set(raw)];
  return unique.length === 0 || unique.length > READ_NOTES_MAX_PATHS ? null : unique;
}

/** 노트 하나를 읽은 결과. text 는 경로 안내를 붙인 본문, problem 은 읽지 못한 사유 문구다. */
export type NoteRead = { path: string; text: string } | { path: string; problem: string };

/**
 * 노트들을 차례로 읽어 한 도구 결과로 묶는다. 하나도 못 읽었으면 isError.
 *
 * 합이 maxChars 를 넘는 노트부터는 뒤 노트를 모두 미루고, 미룬 뒤의 노트는 읽지도 않는다. 중지되면 중지 오류를 던진다.
 * 순서를 지켜야 "나머지를 다시 읽으라"가 분명하다. 예전에는 다 읽은 뒤 묶어, 보내지 않을 파일(PDF 포함)까지 읽었다.
 */
export async function bundleNotes(
  paths: readonly string[],
  read: (path: string) => Promise<NoteRead>,
  maxChars: number,
  deferredNotice: (paths: string) => string,
  signal?: AbortSignal
): Promise<{ text: string; isError: boolean }> {
  const blocks: string[] = [];
  const problems: string[] = [];
  const deferred: string[] = [];
  let used = 0;
  for (const path of paths) {
    if (deferred.length > 0) {
      deferred.push(path);
      continue;
    }
    // 노트를 50개까지 읽으므로 Stop 을 누르면 다음 노트부터 읽지 않는다.
    throwIfAborted(signal);
    const note = await read(path);
    if ("problem" in note) {
      problems.push(note.problem);
    } else if (blocks.length > 0 && used + note.text.length > maxChars) {
      deferred.push(note.path);
    } else {
      blocks.push(note.text);
      used += note.text.length;
    }
  }
  if (blocks.length === 0) return { text: problems.join("\n"), isError: true };
  // 못 읽은 노트와 미룬 노트를 맨 앞에 둔다. 결과 뒤가 문맥 한도나 대화 기록 발췌로 잘려도 이 목록은 남는다.
  const status = deferred.length > 0 ? [...problems, deferredNotice(deferred.join(", "))] : problems;
  const numbered = blocks.map((block, i) => `[${i + 1}/${blocks.length}] ${block}`);
  return { text: [...(status.length > 0 ? [status.join("\n")] : []), ...numbered].join("\n\n"), isError: false };
}
