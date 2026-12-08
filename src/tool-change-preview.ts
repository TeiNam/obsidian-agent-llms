// 확인 모달에 보여줄 "바뀔 내용" 미리보기 — 아무것도 쓰지 않고 계산한다
//
// edit_note 는 실제 수정과 같은 planNoteEdit 으로 새 본문을 계산해 미리보기가 실제로 일어날 일과
// 어긋나지 않게 한다. 계산하지 못하면(노트 없음, 잘못된 인자, 읽기 실패) null 을 돌려주고,
// 모달은 예전처럼 파라미터 JSON 만 보여준다.

import { normalizePath, TFile } from "obsidian";
import type { App } from "obsidian";
import type { ViewLang } from "./chat-view-i18n";
import type { ToolExecutor } from "./obsidian-tools";
import { invalidStringArgs } from "./tool-definitions";
import { planNoteEdit } from "./note-edit";
import { diffLines } from "./text-diff";

/** 지울 줄·새 줄을 각각 이만큼만 보여준다. 큰 노트가 모달을 멈추지 않게 한다. */
const MAX_PREVIEW_LINES = 40;
/** 한 줄도 이 길이에서 자른다. 줄바꿈 없는 긴 본문에 대비한다. */
const MAX_LINE_CHARS = 300;

export interface ToolChangePreview {
  /** 무엇을 어디에 하는지 한 줄 요약 */
  summary: string;
  /** "- "(지울 줄)·"+ "(새 줄)로 시작하는 diff 줄과 생략 안내. 잘라서 담는다 */
  lines: string[];
}

export interface ToolChangePreviewDeps {
  app: App;
  /** 대상 경로는 AI 변경 원장과 같은 규칙으로 계산한다 */
  executor: Pick<ToolExecutor, "changePathsForTool">;
  t: ViewLang;
}

/** 도구가 바꿀 내용을 계산한다. 실패해도 던지지 않는다 — 미리보기 때문에 승인이 막히면 안 된다. */
export async function buildToolChangePreview(
  toolName: string,
  rawInput: Record<string, unknown>,
  deps: ToolChangePreviewDeps,
): Promise<ToolChangePreview | null> {
  try {
    // 실행기처럼 null 은 생략으로 보고, 실행기가 거부할 인자면 미리보기도 만들지 않는다.
    const input = Object.fromEntries(Object.entries(rawInput).filter(([, value]) => value !== null));
    if (invalidStringArgs(toolName, input).length > 0) return null;
    const paths = deps.executor.changePathsForTool(toolName, input).map((path) => normalizePath(path));
    return await previewFor(toolName, input, paths, deps);
  } catch (error) {
    console.error("도구 변경 미리보기 실패:", error);
    return null;
  }
}

async function previewFor(
  toolName: string,
  input: Record<string, unknown>,
  [target, destination]: string[],
  { app, t }: ToolChangePreviewDeps,
): Promise<ToolChangePreview | null> {
  if (!target) return null;
  switch (toolName) {
    case "edit_note":
      return await previewEdit(app, t, target, input);
    case "append_to_note":
      return addedPreview(t.toolPreviewAppend(target), input.content as string, t);
    case "create_note":
      return addedPreview(t.toolPreviewCreate(target), input.content as string, t);
    case "create_wiki_note":
      // 프론트매터·프리앰블은 실행할 때 붙는다. 모델이 쓴 본문만 보여준다.
      return addedPreview(t.toolPreviewCreate(target), input.body as string, t);
    case "save_template": {
      // 같은 이름이 있으면 덮어쓴다. 새로 만드는 것처럼 보이면 안 된다.
      const existing = await readNote(app, target);
      const content = input.content as string;
      return existing === null
        ? addedPreview(t.toolPreviewCreate(target), content, t)
        : diffPreview(t.toolPreviewEdit(target), existing, content, t);
    }
    case "apply_template":
      // 변수를 치환한 본문은 템플릿을 읽어야 안다. 경로만 보여주고 변수는 아래 JSON 으로 확인한다.
      return { summary: t.toolPreviewCreate(target), lines: [] };
    case "delete_file":
      return { summary: t.toolPreviewDelete(target), lines: [] };
    case "move_file":
      return destination ? { summary: t.toolPreviewMove(target, destination), lines: [] } : null;
    default:
      return null;
  }
}

async function previewEdit(
  app: App,
  t: ViewLang,
  path: string,
  input: Record<string, unknown>,
): Promise<ToolChangePreview | null> {
  const current = await readNote(app, path);
  if (current === null) return null;
  const plan = planNoteEdit(current, {
    content: input.content as string | undefined,
    find: input.find as string | undefined,
    replace: input.replace as string | undefined,
  });
  if (plan.status === "changed") return diffPreview(t.toolPreviewEdit(path), current, plan.content, t);
  if (plan.status === "notFound") return { summary: t.toolPreviewFindMissing, lines: [] };
  if (plan.status === "unchanged") return { summary: t.toolPreviewUnchanged, lines: [] };
  // 잘못된 인자 조합은 실행기가 자기 오류 문구로 거부한다.
  return null;
}

/** 실제 수정과 같이 vault.read 로 읽는다. 파일이 아니면(없음·폴더) null. */
async function readNote(app: App, path: string): Promise<string | null> {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? await app.vault.read(file) : null;
}

function addedPreview(summary: string, content: string, t: ViewLang): ToolChangePreview {
  return { summary, lines: capLines(content.split("\n").map((line) => `+ ${line}`), t) };
}

/** 지울 줄과 새 줄을 따로 잘라, 긴 diff 에서도 새 줄이 보이게 한다. */
function diffPreview(summary: string, before: string, after: string, t: ViewLang): ToolChangePreview {
  const lines = diffLines(before, after);
  const removed = lines.filter((line) => line.startsWith("- "));
  const added = lines.slice(removed.length);
  return { summary, lines: [...capLines(removed, t), ...capLines(added, t)] };
}

/** 줄 수와 줄 길이를 자른다. CRLF 노트의 줄 끝 \r 은 화면에 쓸모가 없어 뺀다. */
function capLines(lines: string[], t: ViewLang): string[] {
  const shown = lines.slice(0, MAX_PREVIEW_LINES).map((line) => {
    const text = line.replace(/\r$/, "");
    return text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text;
  });
  const hidden = lines.length - shown.length;
  return hidden > 0 ? [...shown, t.toolPreviewMoreLines(hidden)] : shown;
}
