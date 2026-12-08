// 믿을 수 없는 마크다운(모델 답변)을 그린다
//
// 옵시디언은 마크다운을 DOM 으로 붙이는 순간 이미지·iframe 을 불러온다. 숨은 지시가 노트 내용을
// 이미지 주소에 담게 만들면 그리는 순간 밖으로 나가므로, 그린 뒤 거르면 늦다. 그래서 그리기 전에
// 그런 문법의 첫 글자 뒤에 보이지 않는 표시 문자를 끼워 문법을 깬다. 원문(대화 기록)은 그대로 둔다.
//
// 코드 블록을 가려내지 않고 글 전체에 적용한다. 가려낸 범위가 렌더러와 어긋나면 그 틈으로 이미지가
// 그려지기 때문이다. 코드 안에 들어간 표시 문자는 그린 뒤 지운다. 코드 안의 글은 문법으로 읽히지 않는다.

import { MarkdownRenderer, setIcon, type App, type Component } from "obsidian";

/** zero-width space. 보이지 않고, 마크다운과 HTML 어느 쪽도 문법으로 읽지 않는다. */
const MARK = "\u200B";
const TEXT_NODE = 3; // Node.TEXT_NODE. 테스트(node 환경)에는 Node 전역이 없다.
const COPY_FEEDBACK_MS = 1000;

// 속성이 없어도 자원을 불러오거나 내용을 실행·적용하는 태그. 다른 태그는 속성이 있을 때만 깬다.
const BLOCKED_TAGS = new Set([
  "img", "image", "picture", "source", "video", "audio", "track", "iframe", "frame", "frameset",
  "embed", "object", "applet", "portal", "svg", "math", "style", "script", "link", "meta", "base", "input",
]);

// 강조만 하는 흔한 언어. 그 밖의 코드 블록은 다른 플러그인(Dataview·PlantUML 등)이 그리면서 실행하거나
// 밖으로 보낼 수 있어 text 로 바꾼다.
const HIGHLIGHT_ONLY_LANGUAGES = new Set([
  "text", "txt", "plain", "plaintext", "markdown", "md", "mermaid", "diff", "log", "console", "csv",
  "js", "javascript", "jsx", "ts", "typescript", "tsx", "json", "jsonc", "yaml", "yml", "toml", "ini", "xml",
  "html", "css", "scss", "less", "python", "py", "ruby", "rb", "go", "rust", "rs", "java", "kotlin", "kt",
  "swift", "c", "h", "cpp", "c++", "hpp", "cs", "csharp", "php", "perl", "lua", "r", "scala", "dart",
  "elixir", "haskell", "sql", "graphql", "bash", "sh", "shell", "zsh", "fish", "powershell", "ps1", "bat",
  "dockerfile", "makefile", "latex", "tex", "vim", "groovy",
]);

// 코드 블록을 여는 줄(목록·인용 안 포함)의 언어 이름. 닫는 줄이나 코드 안의 줄이어도 상관없다.
const FENCE_LANGUAGE = /^((?:[ \t>]|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)(`{3,}|~{3,})([^\S\n]*)([^\s`]+)/gm;
// Dataview 는 코드의 앞뒤 공백을 뺀 글이 "=" 나 "$=" 로 시작하면 쿼리로 실행한다(인라인·블록 모두).
// "==" 로 시작하는 쿼리는 없으니 제목 밑줄(===)과 강조(==글==)는 둔다.
const DATAVIEW_QUERY = /(^[ \t>]*|`+[ \t]*)(\$?=)(?!=)/gm;
// 볼트 안 파일을 넣는 ![[이름]] 만 둔다. 주소처럼 ":" 가 든 것과 나머지 "![" 는 모두 깬다.
const IMAGE = /!\[\[[^[\]\n:]*\]\]|!\[/g;
// HTML 이 태그로 읽는 "<글자" 와 "</글자". 속성 없이 닫히는 태그와 자동 링크는 그 모양째 잡아 둔다.
// 자동 링크에 "=" 와 따옴표가 없으면 HTML 로 읽혀도 속성 값을 가질 수 없다.
const TAG_OPEN = /<(?=\/?[a-zA-Z])(?:\/?([a-zA-Z][a-zA-Z0-9-]*)\s*\/?>|[a-zA-Z][^\s<>"'=]*[:@][^\s<>"'=]*>)?/g;

/** 믿을 수 없는 마크다운을 그린다. 그리기 전에 위험한 문법을 깨고, 그린 뒤 코드와 빈 링크를 다듬는다. */
export async function renderUntrustedMarkdown(
  app: App,
  markdown: string,
  el: HTMLElement,
  component: Component,
): Promise<void> {
  await MarkdownRenderer.render(app, neutralizeUntrustedMarkdown(markdown), el, "", component);
  restoreCodeText(el);
  revealEmptyLinks(el);
}

/** 그리는 순간 밖으로 요청하거나(이미지·HTML) 다른 플러그인이 실행하는(코드 블록·Dataview) 문법을 깬다. */
export function neutralizeUntrustedMarkdown(markdown: string): string {
  return markdown
    .replace(FENCE_LANGUAGE, (match: string, prefix: string, fence: string, gap: string, language: string) =>
      HIGHLIGHT_ONLY_LANGUAGES.has(language.toLowerCase()) ? match : `${prefix}${fence}${gap}text`)
    .replace(DATAVIEW_QUERY, `$1${MARK}$2`)
    .replace(IMAGE, (match: string) => (match === "![" ? `!${MARK}[` : match))
    .replace(TAG_OPEN, (match: string, name: string | undefined) => {
      const isHarmless = match.length > 1 && !(name && BLOCKED_TAGS.has(name.toLowerCase()));
      return isHarmless ? match : `<${MARK}${match.slice(1)}`;
    });
}

/** 그린 코드 안의 표시 문자를 지운다. 표시 문자가 있던 코드 블록은 복사 버튼도 새로 단다. */
export function restoreCodeText(container: HTMLElement): void {
  for (const code of Array.from(container.querySelectorAll("code"))) {
    if (stripMarks(code)) rebindCopyButton(code);
  }
}

/** 깬 이미지(![](주소))는 글자 없는 링크가 된다. 보이지 않는 링크 대신 주소를 보여 준다. */
export function revealEmptyLinks(container: HTMLElement): void {
  for (const link of Array.from(container.querySelectorAll("a.external-link"))) {
    if ((link.textContent ?? "").replaceAll(MARK, "").trim() !== "") continue;
    link.setText(link.getAttribute("href") ?? "");
  }
}

/** 표시 문자를 지우고, 지운 것이 있었는지 돌려준다. 구문 강조 때문에 글이 여러 노드에 나뉘어 있다. */
function stripMarks(node: Node): boolean {
  if (node.nodeType === TEXT_NODE) {
    const value = node.nodeValue ?? "";
    if (!value.includes(MARK)) return false;
    node.nodeValue = value.replaceAll(MARK, "");
    return true;
  }
  return Array.from(node.childNodes).reduce((changed, child) => stripMarks(child) || changed, false);
}

// 옵시디언의 복사 버튼은 그릴 때 읽은 글(표시 문자 포함)을 들고 있다. 복제본에는 그 처리기가 따라오지 않는다.
function rebindCopyButton(code: Element): void {
  const stale = code.parentElement?.querySelector<HTMLElement>(".copy-code-button");
  if (!stale) return;
  const button = stale.cloneNode(true) as HTMLElement;
  stale.replaceWith(button);
  button.addEventListener("click", (evt) => {
    evt.preventDefault();
    void copyCode(button, code.textContent ?? "");
  });
}

async function copyCode(button: HTMLElement, text: string): Promise<void> {
  try {
    // 옵시디언처럼 끝의 줄바꿈 하나는 빼고 복사한다.
    await navigator.clipboard.writeText(text.replace(/\n$/, ""));
    setIcon(button, "lucide-check");
    window.setTimeout(() => setIcon(button, "lucide-copy"), COPY_FEEDBACK_MS);
  } catch (error) {
    console.error("코드 복사 실패:", error);
  }
}
