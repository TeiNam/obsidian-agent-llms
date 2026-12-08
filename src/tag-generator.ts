// 노트 태그 생성 helper — LLM 응답 파싱과 frontmatter 반영
//
// 본문은 건드리지 않는다. 예전에는 본문의 `#` 토큰을 모두 지워 코드(#include, #fff,
// PR #42)가 사라졌고, 몇 초 전에 읽은 내용으로 파일 전체를 덮어써 그사이 입력한 글이
// 사라졌다. 지금은 processFrontMatter 로 tags 속성만 바꾼다.

import type { App, TFile } from "obsidian";

/** 한 번에 붙이는 태그 수 상한. 프롬프트가 3~5개를 요구한다. */
const MAX_GENERATED_TAGS = 5;
/** 이보다 적게 뽑히면 응답을 태그 목록으로 보지 않는다. */
export const MIN_GENERATED_TAGS = 3;

/** 비교용 키. Obsidian 은 태그의 대소문자를 구분하지 않는다. */
function tagKey(tag: string): string {
  return tag.replace(/^#+/, "").trim().replace(/\s+/g, "-").toLowerCase();
}

/** 태그 하나를 Obsidian 태그 형식으로 맞춘다. 공백은 태그를 끊으므로 하이픈으로 바꾼다. */
function normalizeTag(tag: string): string {
  return tag.replace(/^#+\s*/, "").trim().replace(/\s+/g, "-");
}

/** LLM 응답에서 태그를 뽑는다. 쉼표·줄바꿈·목록 기호·`#`·백틱·`tags:` 접두어를 허용한다. */
export function parseTagResponse(text: string): string[] {
  const tags = text
    .trim()
    .split(/[,，、\n]+/)
    .map((t) => t.trim().replace(/^tags:\s*/i, "").replace(/^-\s*/, "").replace(/`/g, ""))
    .map(normalizeTag)
    .filter((t) => t.length > 0);
  return mergeTags([], tags).slice(0, MAX_GENERATED_TAGS);
}

/** frontmatter tags 값(목록·문자열·없음)을 읽는다. 값은 사용자가 쓴 그대로 둔다. */
function readFrontmatterTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v) => v !== null && v !== undefined).map(String);
  }
  if (typeof value === "string") return value.split(/[,\s]+/).filter((t) => t.length > 0);
  return [];
}

/** 기존 태그 뒤에 새 태그를 붙인다. 이미 있는 태그(대소문자 무시)는 건너뛴다. */
export function mergeTags(existing: readonly string[], generated: readonly string[]): string[] {
  const seen = new Set(existing.map(tagKey));
  const added: string[] = [];
  for (const tag of generated) {
    const key = tagKey(tag);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    added.push(tag);
  }
  return [...existing, ...added];
}

/**
 * 노트 frontmatter 의 tags 에 새 태그를 더한다. 본문과 다른 속성은 바꾸지 않는다.
 *
 * @returns 실제로 더한 태그. 없으면 파일을 쓰지 않는다
 */
export async function addTagsToNote(app: App, file: TFile, tags: readonly string[]): Promise<string[]> {
  // processFrontMatter 는 YAML 을 다시 써서 서식을 바꿀 수 있으므로, 더할 것이 없으면 부르지 않는다.
  const cached = readFrontmatterTags(app.metadataCache.getFileCache(file)?.frontmatter?.tags);
  if (mergeTags(cached, tags).length === cached.length) return [];

  let added: string[] = [];
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    // 캐시와 파일이 어긋났을 수 있으므로 쓰는 시점의 값으로 다시 합친다.
    const existing = readFrontmatterTags(fm.tags);
    const merged = mergeTags(existing, tags);
    added = merged.slice(existing.length);
    if (added.length > 0) fm.tags = merged;
  });
  return added;
}
