// read_note·read_notes 가 모델에 보내는 노트 본문 — 길이 상한과, 잘린 뒤 이어 읽을 헤딩 안내

import type { SectionHeading } from "./note-section";

/**
 * 노트 하나에서 모델에 보내는 최대 글자 수. 도구 결과는 한 답 안에서 줄지 않고 라운드마다 다시 가므로,
 * 책 한 권을 붙여 넣은 노트 하나가 그 답의 문맥을 다 채우지 않게 한다.
 */
export const READ_NOTE_MAX_CHARS = 40_000;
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
  headingsOf: () => readonly SectionHeading[],
  notice: NoteCutNotice
): string {
  if (text.length <= READ_NOTE_MAX_CHARS) return text;
  const code = text.charCodeAt(READ_NOTE_MAX_CHARS - 1);
  // 이모지 같은 글자를 반으로 쪼개지 않는다.
  const kept = code >= 0xd800 && code <= 0xdbff ? READ_NOTE_MAX_CHARS - 1 : READ_NOTE_MAX_CHARS;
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
/** read_notes 한 번에 보내는 글자 수. 넘치는 노트는 다음 호출로 미룬다. 노트 하나 상한보다 커야 첫 노트가 늘 들어간다. */
export const READ_NOTES_MAX_TOTAL_CHARS = 100_000;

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
 * 읽은 노트들을 한 도구 결과로 묶는다. 하나도 못 읽었으면 isError.
 *
 * 합이 상한을 넘는 지점부터는 뒤 노트를 모두 미룬다. 순서를 지켜야 "나머지를 다시 읽으라"가 분명하다.
 */
export function bundleNotes(
  reads: readonly NoteRead[],
  deferredNotice: (paths: string) => string
): { text: string; isError: boolean } {
  const blocks: string[] = [];
  const problems: string[] = [];
  const deferred: string[] = [];
  let used = 0;
  for (const read of reads) {
    if ("problem" in read) {
      problems.push(read.problem);
    } else if (deferred.length > 0 || (blocks.length > 0 && used + read.text.length > READ_NOTES_MAX_TOTAL_CHARS)) {
      deferred.push(read.path);
    } else {
      blocks.push(read.text);
      used += read.text.length;
    }
  }
  if (blocks.length === 0) return { text: problems.join("\n"), isError: true };
  const trailer = deferred.length > 0 ? [...problems, deferredNotice(deferred.join(", "))] : problems;
  const numbered = blocks.map((block, i) => `[${i + 1}/${blocks.length}] ${block}`);
  return { text: [...numbered, ...(trailer.length > 0 ? [trailer.join("\n")] : [])].join("\n\n"), isError: false };
}
