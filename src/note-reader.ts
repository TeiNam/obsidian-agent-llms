// read_note·read_notes 가 모델에 보내는 노트 본문 — 길이 상한과, 잘린 뒤 이어 읽을 헤딩 안내

import type { SectionHeading } from "./note-section";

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

/** 잘린 노트 끝에 붙이는 안내. headings 가 비면 이어 읽을 헤딩이 없다는 뜻이다. */
export type NoteCutNotice = (kept: number, total: number, headings: string) => string;

/**
 * 상한을 넘는 본문을 앞부분만 남기고, 이어 읽을 헤딩(잘린 자리가 든 절과 그 뒤 절들)을 안내한다.
 * headingsOf 는 잘라야 할 때만 부른다. 헤딩의 offset 은 text 기준이어야 하고, 기준이 다르면 빈 목록을 준다.
 */
export function capNoteText(
  text: string,
  maxChars: number,
  headingsOf: () => readonly SectionHeading[],
  notice: NoteCutNotice
): string {
  if (text.length <= maxChars) return text;
  const kept = keptLength(text, maxChars);
  const headings = headingsOf();
  const next = headings.findIndex((h) => h.offset >= kept);
  // 잘린 자리가 든 절부터. 첫 헤딩 앞에서 잘렸으면 첫 헤딩부터다.
  const from = Math.max(0, (next === -1 ? headings.length : next) - 1);
  const names = headings.slice(from).map((h) => h.heading);
  const shown = names.slice(0, CUT_HEADINGS_SHOWN).join(", ") + (names.length > CUT_HEADINGS_SHOWN ? ", …" : "");
  return `${text.slice(0, kept)}\n\n${notice(kept, text.length, shown)}`;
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
 * 합이 maxChars 를 넘는 노트부터는 뒤 노트를 모두 미루고, 미룬 뒤의 노트는 읽지도 않는다.
 * 순서를 지켜야 "나머지를 다시 읽으라"가 분명하다. 예전에는 다 읽은 뒤 묶어, 보내지 않을 파일(PDF 포함)까지 읽었다.
 */
export async function bundleNotes(
  paths: readonly string[],
  read: (path: string) => Promise<NoteRead>,
  maxChars: number,
  deferredNotice: (paths: string) => string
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
  const trailer = deferred.length > 0 ? [...problems, deferredNotice(deferred.join(", "))] : problems;
  const numbered = blocks.map((block, i) => `[${i + 1}/${blocks.length}] ${block}`);
  return { text: [...numbered, ...(trailer.length > 0 ? [trailer.join("\n")] : [])].join("\n\n"), isError: false };
}
