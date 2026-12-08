// LLM 이 만들어 볼트에 남기는 글의 언어 — 프롬프트는 영어로 두고, 출력 언어만 사용자 설정을 따른다.

import type { Locale } from "./types";

export const LANGUAGE_NAMES: Record<Locale, string> = { en: "English", ko: "Korean", ja: "Japanese" };

/** 프롬프트 끝에 붙이는 출력 언어 지시. locale 이 없으면 영어. */
export function outputLanguageInstruction(locale: Locale | undefined): string {
  return `Write all prose in ${LANGUAGE_NAMES[locale ?? "en"]}. Keep note paths, wikilinks, JSON keys and code unchanged.`;
}
