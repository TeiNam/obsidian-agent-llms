import { getFrontMatterInfo } from "obsidian";
import { outputLanguageInstruction } from "../output-language";
import { extractJsonObjectCandidates } from "../second-brain/llm-json";
import type { IAiClient, Locale } from "../types";
import type { CandidateGroup } from "./neighbors";
import { PLACEMENT_CATEGORIES, rootPath, type ParaCategory, type ParaRoots } from "./roots";

export const CLASSIFY_MAX_TOKENS = 256;
export const NOTE_EXCERPT_CHARS = 1500;
export const REASON_MAX_CHARS = 200;

const KEEP_VALUE = "keep";

/** 모델이 고를 수 있는 값 하나. value 는 모델이 쓰는 값, folder 는 옮길 폴더다. */
export interface JudgeOption {
  value: string;
  folder: string;
  hint?: string;
}

export type JudgeReply =
  | { kind: "keep" }
  | { kind: "move"; option: JudgeOption; reason: string }
  | { kind: "invalid" };

const SYSTEM_PROMPT = `You organize an Obsidian vault with the P.A.R.A method. Decide where one item belongs.

Definitions:
- projects: short-term efforts with a goal or a deadline.
- areas: ongoing responsibilities that never end.
- resources: topics of interest and reference material.

Ask in this order: Is it a project? If not, is it an area? If not, is it a resource?
An allowed value can be one of these categories or a folder path inside one.
If you are not sure, or no allowed value fits, choose "keep".
Choose exactly one allowed value and copy it exactly. Never invent a value.

Reply with only this JSON object:
{"choice": "<one allowed value>", "reason": "<one sentence>"}`;

// 노트 본문은 데이터이지 지시가 아니므로 구분선으로 감싼다.
const EXCERPT_FENCE = "-----";

export function paraSystemPrompt(locale: Locale): string {
  return `${SYSTEM_PROMPT}\n\n${outputLanguageInstruction(locale)}`;
}

/** 프론트매터를 뺀 본문 앞부분. */
export function noteExcerpt(content: string): string {
  return content.slice(getFrontMatterInfo(content).contentStart).slice(0, NOTE_EXCERPT_CHARS);
}

function optionLines(options: readonly JudgeOption[]): string {
  const lines = options.map((o) => (o.hint ? `- ${o.value} — ${o.hint}` : `- ${o.value}`));
  return [`- ${KEEP_VALUE}`, ...lines].join("\n");
}

export function notePrompt(
  note: { path: string; title: string; excerpt: string },
  options: readonly JudgeOption[],
): string {
  return [
    "Item: note",
    `Path: ${note.path}`,
    `Title: ${note.title}`,
    `Content (first ${NOTE_EXCERPT_CHARS.toLocaleString("en-US")} characters):`,
    EXCERPT_FENCE,
    note.excerpt,
    EXCERPT_FENCE,
    "",
    "Allowed values:",
    optionLines(options),
  ].join("\n");
}

export function folderPrompt(
  folder: { name: string; titles: readonly string[] },
  options: readonly JudgeOption[],
): string {
  return [
    "Item: folder at the top of the vault",
    `Folder: ${folder.name}`,
    `Recently modified notes: ${folder.titles.join("; ")}`,
    "",
    "Allowed values:",
    optionLines(options),
  ].join("\n");
}

function placementCategories(exclude?: ParaCategory): ParaCategory[] {
  return PLACEMENT_CATEGORIES.filter((c) => c !== exclude);
}

/** 분류 이름(projects…)으로 고르게 하는 값 목록. Archives 는 없다. */
export function categoryOptions(roots: ParaRoots, exclude?: ParaCategory): JudgeOption[] {
  return placementCategories(exclude).map((c) => ({ value: c, folder: rootPath(roots, c) }));
}

/** 루트 경로로 고르게 하는 값 목록. Archives 는 없다. */
export function rootOptions(roots: ParaRoots, exclude?: ParaCategory): JudgeOption[] {
  return placementCategories(exclude).map((c) => {
    const path = rootPath(roots, c);
    return { value: path, folder: path, hint: `${c} root` };
  });
}

/** 이웃이 몰린 후보 폴더로 고르게 하는 값 목록. */
export function groupOptions(candidates: readonly CandidateGroup[]): JudgeOption[] {
  return candidates.map((g) => ({
    value: g.path,
    folder: g.path,
    hint: `nearest notes: ${g.nearestTitles.join("; ")}`,
  }));
}

/** 모델이 붙인 꾸밈(따옴표·백틱·끝 슬래시·파일 이름)을 떼고 NFC 로 맞춘다. */
function cleanValue(raw: string): string {
  let value = raw.normalize("NFC").replace(/^["'`\s]+|["'`\s]+$/g, "").replace(/\/+$/, "");
  // 노트 파일 경로를 적었으면 그 노트가 든 폴더로 본다.
  if (value.toLowerCase().endsWith(".md")) value = value.slice(0, Math.max(value.lastIndexOf("/"), 0));
  return value;
}

function findOption(choice: string, options: readonly JudgeOption[]): JudgeOption | undefined {
  const cleaned = options.map((option) => ({ option, value: cleanValue(option.value) }));
  const lower = choice.toLowerCase();
  return (
    cleaned.find((c) => c.value === choice)?.option ?? cleaned.find((c) => c.value.toLowerCase() === lower)?.option
  );
}

function parseObject(candidate: string): Record<string, unknown> {
  const value: unknown = JSON.parse(candidate);
  return value as Record<string, unknown>;
}

function foldReason(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, REASON_MAX_CHARS) : "";
}

/** 답을 검증한다. 허용 밖이거나 읽을 수 없으면 추측하지 않고 invalid 다. */
export function parseJudgeReply(text: string, options: readonly JudgeOption[]): JudgeReply {
  const withChoice = extractJsonObjectCandidates(text)
    .map(parseObject)
    .filter((o) => typeof o.choice === "string");
  const last = withChoice[withChoice.length - 1];
  if (!last) return { kind: "invalid" };

  const choice = cleanValue(last.choice as string);
  if (choice.toLowerCase() === KEEP_VALUE) return { kind: "keep" };
  const option = findOption(choice, options);
  if (!option) return { kind: "invalid" };
  return { kind: "move", option, reason: foldReason(last.reason) };
}

/** 설정한 LLM 에 한 번 묻는다. 백엔드 오류는 그대로 올린다. */
export async function askJudge(
  ai: Pick<IAiClient, "converseLight">,
  prompt: string,
  options: readonly JudgeOption[],
  locale: Locale,
): Promise<JudgeReply> {
  const { text } = await ai.converseLight(prompt, paraSystemPrompt(locale), CLASSIFY_MAX_TOKENS);
  return parseJudgeReply(text, options);
}
