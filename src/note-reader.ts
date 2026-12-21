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
