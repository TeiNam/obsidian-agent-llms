import { App, TFile, TFolder, MarkdownView, Notice, normalizePath } from "obsidian";
import type { VaultIndexer, GraphRagResult, GraphRagSearchItem } from "./vault-indexer";
import { normalizeSearchFilter, describeFilter } from "./graph-rag/entry-filter";
import type { SecondBrainSettings, IAiClient, Locale } from "./types";
import { noticeI18n, type NoticeLabels } from "./notice-i18n";
import { toolI18n, type ToolLabels } from "./tool-result-i18n";
import { invalidStringArgs } from "./tool-definitions";
import { formatAnchorLink, pathWithoutExtension } from "./second-brain/wiki-link";
import { WIKI_CATEGORIES } from "./second-brain/wiki-structure";
import { synthesisNotePath } from "./second-brain/synthesize";
// Second Brain Layer 도구 호출 처리기 (옵트인)
import { SecondBrainToolHandlers } from "./second-brain/tool-handlers";
// 볼트 경로 탈출 방지 가드 (normalizePath는 ".." 를 해석하지 않는다)
import { ensureWithinFolder, escapesVault } from "./second-brain/vault-path-guard";
import { planNoteEdit, type NoteEditPlan } from "./note-edit";
import { hasHeading, headingSections, type SectionHeading } from "./note-section";
import {
  bundleNotes,
  capNoteText,
  DEFAULT_READ_LIMITS,
  notePaths,
  READ_NOTES_MAX_PATHS,
  type NoteRead,
  type ReadLimits,
} from "./note-reader";
import { getErrorMessage } from "./error-utils";
import { MATCHED_TEXT_MAX_CHARS } from "./index-search";
import { withoutWindowMarks } from "./graph-rag/lexical-search";
import { formatToolError, isToolError } from "./tool-failure-tracker";
import type { AiChangeLedger } from "./ai-change-ledger";

/** 한 번의 검색 결과에 싣는 발췌의 대략적 총량. 결과가 많으면 결과마다 발췌를 줄인다. */
const SEARCH_EXCERPT_BUDGET_CHARS = 20_000;
/** 결과가 아무리 많아도 결과마다 보이는 발췌 길이(1.0.1까지의 상한). */
const MIN_EXCERPT_CHARS = 500;

/**
 * 결과 수에 맞춘 결과당 발췌 상한. 10개까지는 2,000자이고, 더 많으면 줄인다(최소 500자).
 * 도구 결과는 루프 안에서 줄지 않고 라운드마다 다시 보내므로, 한 번의 검색이 대화를 채우면
 * 이어지는 라운드가 문맥 한도를 넘는다.
 */
function excerptLimit(resultCount: number): number {
  const share = Math.floor(SEARCH_EXCERPT_BUDGET_CHARS / Math.max(1, resultCount));
  return Math.max(MIN_EXCERPT_CHARS, Math.min(MATCHED_TEXT_MAX_CHARS, share));
}

/** 맞은 글이 어느 절에서 나왔는지 대볼 줄의 최소 길이. 짧은 줄(`# 진행`, `---`)은 절마다 겹친다. */
const SECTION_PROBE_MIN_CHARS = 8;

/**
 * 맞은 글이 이 절들에서 나왔는지. 청크는 다음 절로 넘어가기도 하므로 통째 포함은 보지 않고,
 * 충분히 긴 줄 하나라도 절 안에 있으면 그렇다고 본다. 대볼 줄이 없으면 판단하지 않는다(true).
 */
function comesFromSections(sections: readonly string[], matched: string): boolean {
  const probes = matched
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= SECTION_PROBE_MIN_CHARS);
  if (probes.length === 0) return true;
  return sections.some((section) => probes.some((probe) => section.includes(probe)));
}

/** 검색 결과·템플릿 오류 문구. 도구 결과는 채팅에 그대로 보이므로 사용자 언어를 따른다. */
export const SEARCH_RESULT_I18N = {
  en: {
    staleWarning:
      "\n\n⚠️ The embedding model changed, so the existing index can't be used for vector search. Please re-index the vault.",
    filteredOut: (desc: string, count: number) =>
      `No search results. The filter (${desc}) excluded ${count} notes. Broaden the conditions and try again.`,
    scope: (desc: string) => ` — filter: ${desc}`,
    modeKeyword: "keyword search — no embedding index, fell back to keyword search",
    modeHybrid: "Graph RAG + keyword fusion",
    header: (mode: string, scope: string) => `Search results (${mode})${scope}:`,
    unknownSeed: "(unknown seed)",
    citation: (link: string, heading: string) => `\n   Cite: ${link} (matched section: "${heading}")`,
    score: (percent: string, anchor: string) => `   Combined score: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   Excerpt: ${text}`,
    templateNotFound: (name: string) =>
      `Template not found: ${name}\nUse list_templates to see the available templates.`,
  },
  ko: {
    staleWarning:
      "\n\n⚠️ 임베딩 모델이 변경되어 기존 인덱스를 벡터 검색에 사용할 수 없습니다. 볼트를 다시 인덱싱해 주세요.",
    filteredOut: (desc: string, count: number) =>
      `검색 결과가 없습니다. 필터(${desc})가 노트 ${count}개를 제외했습니다. 조건을 넓혀 다시 시도하세요.`,
    scope: (desc: string) => ` — 필터: ${desc}`,
    modeKeyword: "키워드 검색 — 임베딩 인덱스가 없어 키워드 검색으로 대체됨",
    modeHybrid: "Graph RAG + 키워드 융합",
    header: (mode: string, scope: string) => `검색 결과 (${mode})${scope}:`,
    unknownSeed: "(알 수 없는 시드)",
    citation: (link: string, heading: string) => `\n   인용: ${link} (맞은 구간: "${heading}")`,
    score: (percent: string, anchor: string) => `   통합 점수: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   발췌: ${text}`,
    templateNotFound: (name: string) =>
      `템플릿을 찾을 수 없습니다: ${name}\n사용 가능한 템플릿을 확인하려면 list_templates를 사용하세요.`,
  },
  ja: {
    staleWarning:
      "\n\n⚠️ 埋め込みモデルが変更されたため、既存のインデックスはベクトル検索に使えません。ボールトを再インデックスしてください。",
    filteredOut: (desc: string, count: number) =>
      `検索結果がありません。フィルター (${desc}) がノート ${count} 件を除外しました。条件を広げて再試行してください。`,
    scope: (desc: string) => ` — フィルター: ${desc}`,
    modeKeyword: "キーワード検索 — 埋め込みインデックスがないためキーワード検索で代替",
    modeHybrid: "Graph RAG + キーワード融合",
    header: (mode: string, scope: string) => `検索結果 (${mode})${scope}:`,
    unknownSeed: "(不明なシード)",
    citation: (link: string, heading: string) => `\n   引用: ${link} (一致した箇所: "${heading}")`,
    score: (percent: string, anchor: string) => `   統合スコア: ${percent}%${anchor}\n`,
    excerpt: (text: string) => `   抜粋: ${text}`,
    templateNotFound: (name: string) =>
      `テンプレートが見つかりません: ${name}\n利用可能なテンプレートは list_templates で確認してください。`,
  },
};

// 도구 실행기
export class ToolExecutor {
  private app: App;
  private indexer: VaultIndexer;
  private getTemplateFolder: () => string;
  // Second Brain Layer 의존성 (옵트인). 기존 호출자 하위호환을 위해 선택적으로 주입한다.
  private getSecondBrain?: () => SecondBrainSettings;
  private getLocale?: () => Locale;
  private changeLedger?: AiChangeLedger;
  // 노트를 읽을 때의 글자 수 상한. 고른 모델의 문맥 한도에 따라 바뀌므로 읽을 때마다 묻는다.
  private getReadLimits?: () => ReadLimits;
  // Second Brain 도구 호출은 이 처리기가 실행한다.
  private readonly secondBrainTools: SecondBrainToolHandlers;

  constructor(
    app: App,
    indexer: VaultIndexer,
    getTemplateFolder: () => string,
    // 신규 인자는 기존 인자 뒤에 선택적으로 추가하여 하위호환을 보장한다.
    getSecondBrain?: () => SecondBrainSettings,
    getAiClient?: () => IAiClient,
    getLocale?: () => Locale,
    changeLedger?: AiChangeLedger,
    getReadLimits?: () => ReadLimits,
  ) {
    this.app = app;
    this.indexer = indexer;
    this.getTemplateFolder = getTemplateFolder;
    this.getSecondBrain = getSecondBrain;
    this.getLocale = getLocale;
    this.changeLedger = changeLedger;
    this.getReadLimits = getReadLimits;
    this.secondBrainTools = new SecondBrainToolHandlers(app, indexer, getSecondBrain, getAiClient, getLocale);
  }

  /** 사용자에게 보이는 Notice 문구. */
  private get n(): NoticeLabels {
    return noticeI18n(this.getLocale?.());
  }

  /**
   * 도구 반환 문자열.
   *
   * chat-view가 도구 결과를 그대로 화면에 찍으므로(`resultEl.setText`) 사용자 언어를
   * 따른다. 같은 문자열이 tool_result로 LLM에도 가는데, 그쪽도 사용자 언어가 맞다 —
   * 모델이 뒤이어 설명할 언어와 일치해야 한다.
   *
   * 예외는 `TOOLS`의 `description`이다. 시스템 프롬프트에만 들어가고 화면에 뜨지 않아
   * 번역할 이유가 없다.
   */
  private get readLimits(): ReadLimits {
    return this.getReadLimits?.() ?? DEFAULT_READ_LIMITS;
  }

  private get tt(): ToolLabels {
    return toolI18n(this.getLocale?.());
  }

  /** 검색 결과·템플릿 오류 문구. */
  private get st(): (typeof SEARCH_RESULT_I18N)["en"] {
    return SEARCH_RESULT_I18N[this.getLocale?.() ?? "en"];
  }

  /** 현재 언어의 접두어를 붙인 도구 실패 문자열. */
  private toolError(message: string): string {
    return formatToolError(message, this.getLocale?.());
  }

  async execute(toolName: string, rawInput: Record<string, unknown>): Promise<string> {
    try {
      // null은 생략으로 본다. 그대로 두면 `join(null)`처럼 문자열 연산에서 "null"이 본문에 들어간다.
      const input = Object.fromEntries(
        Object.entries(rawInput).filter(([, value]) => value !== null)
      );
      const invalid = invalidStringArgs(toolName, input);
      if (invalid.length > 0) {
        return this.toolError(this.tt.invalidArgs(invalid.join(", ")));
      }
      // 모든 LLM 제공 경로를 공통 진입점에서 검증한다. normalizePath는 `..`를
      // 해석하지 않으므로 정규화 전에 탈출 입력을 거부해야 한다.
      const pathKeys = [
        "path",
        "folder",
        "source_path",
        "destination_path",
        "output_path",
        "name",
        "template_name",
      ] as const;
      for (const key of pathKeys) {
        const value = input[key];
        if (typeof value !== "string") continue;
        if (escapesVault(value)) {
          return this.toolError(this.tt.escapesVault(toolName, value));
        }
        input[key] = normalizePath(value);
      }
      // read_notes 의 paths 도 같은 검사를 거친다. 문자열이 아닌 원소는 readNotes 가 거부한다.
      if (Array.isArray(input.paths)) {
        const escaping = input.paths.find((p): p is string => typeof p === "string" && escapesVault(p));
        if (escaping !== undefined) return this.toolError(this.tt.escapesVault(toolName, escaping));
        input.paths = input.paths.map((p: unknown) => (typeof p === "string" ? normalizePath(p) : p));
      }
      const run = () => this.executeResolved(toolName, input);
      const paths = this.changePathsForTool(toolName, input);
      // 실패 문자열을 돌려준 도구는 쓰기 전에 멈춘 것이다. 원장에 남기지 않는다.
      return this.changeLedger && paths.length > 0
        ? await this.changeLedger.run(toolName, paths, run, isToolError)
        : await run();
    } catch (error) {
      return this.toolError(`${toolName}: ${(error as Error).message}`);
    }
  }

  private async executeResolved(
    toolName: string,
    input: Record<string, unknown>
  ): Promise<string> {
    switch (toolName) {
      case "search_vault":
        return await this.searchVault(input.query as string, (input.limit as number) || 10, input);
      case "read_note":
        return await this.readNote(input.path as string, input.heading as string | undefined);
      case "read_notes":
        return await this.readNotes(input.paths);
      case "create_note":
        return await this.createNote(input.path as string, input.content as string);
      case "edit_note":
        return await this.editNote(input.path as string, input.content as string | undefined, input.find as string | undefined, input.replace as string | undefined);
      case "append_to_note":
        return await this.appendToNote(input.path as string, input.content as string);
      case "list_files":
        return this.listFiles((input.folder as string) || "");
      case "get_active_note":
        return await this.getActiveNote();
      case "open_note":
        return await this.openNote(input.path as string);
      case "list_templates":
        return this.listTemplates();
      case "save_template":
        return await this.saveTemplate(input.name as string, input.content as string);
      case "apply_template":
        return await this.applyTemplate(
          input.template_name as string,
          input.output_path as string,
          (input.variables as Record<string, string>) || {}
        );
      case "move_file":
        return await this.moveFile(
          input.source_path as string,
          input.destination_path as string
        );
      case "delete_file":
        return await this.deleteFile(input.path as string);
      case "create_wiki_note":
        return await this.secondBrainTools.createWikiNote(input);
      case "update_index":
        return await this.secondBrainTools.updateIndex();
      case "synthesize_topic":
        return await this.secondBrainTools.synthesizeTopic(input);
      case "reconcile_topic":
        return await this.secondBrainTools.reconcileTopic(input);
      case "architect":
        return await this.secondBrainTools.architect(input);
      case "challenge":
        return await this.secondBrainTools.challenge(input);
      case "connect":
        return await this.secondBrainTools.connect(input);
      case "emerge":
        return await this.secondBrainTools.emerge(input);
      default:
        return this.toolError(this.tt.unknownTool(toolName));
    }
  }

  /** 도구 하나가 바꿀 수 있는 루트 경로. AI 변경 원장의 스냅샷 범위와 확인 모달 미리보기의 대상 경로다. */
  changePathsForTool(
    toolName: string,
    input: Record<string, unknown>
  ): string[] {
    const path = (key: string): string => {
      const value = input[key];
      return typeof value === "string" ? value : "";
    };
    switch (toolName) {
      case "create_note":
      case "edit_note":
      case "append_to_note":
      case "delete_file":
        return [path("path")];
      case "move_file":
        return [path("source_path"), path("destination_path")];
      case "save_template":
        return [`${this.getTemplateFolder()}/${path("name")}.md`];
      case "apply_template":
        return [path("output_path")];
      case "update_index": {
        const wikiFolder = this.getSecondBrain?.()?.wikiFolder;
        return wikiFolder ? [normalizePath(`${wikiFolder}/index.md`)] : [];
      }
      case "architect": {
        const wikiFolder = this.getSecondBrain?.()?.wikiFolder;
        return wikiFolder ? [normalizePath(`${wikiFolder}/Architecture.md`)] : [];
      }
      case "synthesize_topic": {
        const wikiFolder = this.getSecondBrain?.()?.wikiFolder;
        const topic = path("topic").trim();
        if (!wikiFolder || topic === "") return [];
        const notePath = synthesisNotePath(wikiFolder, topic);
        return ensureWithinFolder(notePath, normalizePath(wikiFolder)).ok ? [notePath] : [];
      }
      case "create_wiki_note": {
        const wikiFolder = this.getSecondBrain?.()?.wikiFolder;
        const title = path("title").trim();
        if (!wikiFolder || title === "") return [];
        const category = path("category");
        const subfolder = (WIKI_CATEGORIES as readonly string[]).includes(category)
          ? `/${category}`
          : "";
        const notePath = normalizePath(`${wikiFolder}${subfolder}/${title}.md`);
        return ensureWithinFolder(notePath, normalizePath(wikiFolder)).ok ? [notePath] : [];
      }
      default:
        return [];
    }
  }

  private async searchVault(
    query: string,
    limit: number,
    rawInput: Record<string, unknown> = {}
  ): Promise<string> {
    // 필터 값 검증을 먼저 한다. 잘못된 값을 조용히 버리면 모델은 조건이 적용됐다고
    // 믿은 채 전체 검색 결과를 근거로 답한다.
    const { filter, problems } = normalizeSearchFilter(rawInput, this.getLocale?.());
    if (problems.length > 0) {
      return this.toolError(this.tt.searchFilterInvalid(problems.join("\n- ")));
    }
    const filterDesc = describeFilter(filter, this.getLocale?.());

    // 검색 실패(throw)와 정상 빈 결과를 구분한다 (Req 7.6).
    // indexer.search 호출만 별도 try/catch로 감싸, 검색 자체가 실패하면
    // 부분/빈 결과를 정상으로 반환하지 않고 명확한 "검색 실패" 오류 메시지를 반환한다.
    let result: GraphRagResult;
    try {
      result = await this.indexer.search(query, limit, filter);
    } catch (error) {
      return this.toolError(this.tt.searchFailed((error as Error).message));
    }

    // 빈/공백 쿼리로 검색을 수행하지 않은 경우 (Req 4.7)
    if (result.invalidQuery) {
      return this.toolError(this.tt.searchQueryEmpty);
    }

    // 임베딩 모델 변경으로 기존 벡터를 신뢰할 수 없는 상태를 명시한다. 이 안내가 없으면
    // 사용자와 LLM 모두 검색 품질이 떨어진 사실을 알 수 없다.
    const st = this.st;
    const staleWarning = result.staleEmbeddings ? st.staleWarning : "";

    // 결과가 비어 있으면 안내 메시지 반환 (Req 7.5)
    if (result.items.length === 0) {
      // 필터가 후보를 다 걷어낸 경우와 인덱스가 없는 경우는 처방이 다르다.
      // 여기서 구분하지 않으면 모델이 불필요한 재인덱싱을 안내한다.
      if (result.filteredOutCount) {
        return st.filteredOut(filterDesc, result.filteredOutCount) + staleWarning;
      }
      return this.tt.searchNoResults(staleWarning);
    }

    // 결과 헤더 — 키워드 폴백이 사용된 경우 대체 검색 사실을 표시 (Req 4.6)
    const scope = filterDesc ? st.scope(filterDesc) : "";
    // 어떤 신호로 찾았는지 밝힌다. 하이브리드 표시가 있으면 정확한 문자열 일치가
    // 순위에 반영됐다는 뜻이므로, 모델이 결과를 다르게 해석할 근거가 된다.
    const mode = result.usedKeywordFallback
      ? st.modeKeyword
      : result.usedHybrid
        ? st.modeHybrid
        : "Graph RAG";
    const header = st.header(mode, scope);

    const excerptMax = excerptLimit(result.items.length);
    const shown = await Promise.all(result.items.map((item) => this.presentResult(item, excerptMax)));
    const body = shown
      .map(({ item, excerpt }, i) => this.formatSearchItem(item, i + 1, excerpt))
      .join("\n\n");

    return `${header}\n\n${body}${staleWarning}`;
  }

  // 단일 검색 결과 항목을 Seed/Neighbor 구분 및 관계 정보와 함께 렌더링한다 (Req 7.2~7.4).
  private formatSearchItem(item: GraphRagSearchItem, rank: number, excerpt: string): string {
    // 통합 점수를 0.0~1.0 → 백분율로 표현 (Req 7.2)
    const scorePercent = (item.combinedScore * 100).toFixed(1);
    const st = this.st;

    // Seed/Neighbor 구분 라벨 생성 (Req 7.3)
    let label: string;
    if (item.isSeed) {
      label = "[Seed]";
    } else {
      // 이웃 결과는 연결된 시드 식별 정보(제목 우선, 없으면 경로)와 hop 수를 포함 (Req 7.4)
      const seedRef = item.seedTitle || item.seedPath || st.unknownSeed;
      label = `[Neighbor ← "${seedRef}" / ${item.hop} hop]`;
    }

    // 맞은 청크의 헤딩이 있으면 인용 앵커로 쓰도록 알려준다. 노트 단위 인용은 긴
    // 노트에서 "어딘가에 있다"까지만 말해줘서 사용자가 근거를 다시 찾아야 한다.
    //
    // 앵커 대상은 **경로**다. item.title은 인덱서가 뽑은 첫 H1이지 파일명이 아니므로
    // `[[제목#헤딩]]`은 그 노트를 가리키지 않거나 같은 제목의 다른 노트로 간다.
    // 앵커 표기는 formatAnchorLink가 정한다. 헤딩이나 경로에 `#`·`|`가 있으면 위키링크로
    // 절을 가리킬 방법이 없어 null을 주고, 그때는 노트 단위 인용으로 물러난다 —
    // 존재하지 않는 절을 가리키는 링크보다 정확하다.
    const anchorLink = item.heading
      ? formatAnchorLink(pathWithoutExtension(item.path), item.heading)
      : null;
    const anchor =
      anchorLink === null || !item.heading ? "" : st.citation(anchorLink, item.heading);

    return (
      `${label} ${rank}. **${item.title}** (${item.path})\n` +
      st.score(scorePercent, anchor) +
      st.excerpt(excerpt)
    );
  }

  private async readNote(path: string, heading?: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !(file instanceof TFile)) {
      return this.toolError(this.tt.notFound(path));
    }
    const content = await this.app.vault.cachedRead(file);
    // 파일명을 마크다운 제목으로 붙이면 edit_note의 find에 가짜 원문이 섞인다.
    if (!heading?.trim()) {
      return this.tt.pathHeader(file.path, this.capWhole(file, content));
    }

    // 헤딩을 받으면 그 절만 준다. 검색 결과의 인용 헤딩으로, 노트를 통째로 열지 않고 근거를 읽게 한다.
    const headings = this.noteHeadings(file);
    const sections = headingSections(content, headings, heading);
    if (sections.length === 0) {
      const available = headings.map((h) => h.heading).join(", ") || "-";
      return this.toolError(this.tt.headingNotFound(heading, available));
    }
    // 절들을 이어 붙인 글이라 헤딩 offset 이 맞지 않는다. 이어 읽을 헤딩은 안내하지 않는다.
    return this.tt.pathHeader(
      file.path,
      capNoteText(sections.join("\n\n"), this.readLimits.noteChars, () => [], this.tt.noteCut)
    );
  }

  /** 노트 여러 개를 한 번에 통째로 읽는다. 하나라도 읽으면 성공이고, 못 읽은 노트는 끝에 적는다. */
  private async readNotes(raw: unknown): Promise<string> {
    const paths = notePaths(raw);
    if (paths === null) return this.toolError(this.tt.readNotesPaths(READ_NOTES_MAX_PATHS));
    const reads = await Promise.all(paths.map((path) => this.readForBundle(path)));
    const bundle = bundleNotes(reads, this.readLimits.bundleChars, this.tt.notesDeferred);
    return bundle.isError ? this.toolError(bundle.text) : bundle.text;
  }

  /** 노트 전체를 상한까지 자르고, 잘렸으면 이어 읽을 헤딩을 붙인다. */
  private capWhole(file: TFile, content: string): string {
    return capNoteText(content, this.readLimits.noteChars, () => this.noteHeadings(file), this.tt.noteCut);
  }

  private async readForBundle(path: string): Promise<NoteRead> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return { path, problem: this.tt.notFound(path) };
    try {
      const content = await this.app.vault.cachedRead(file);
      return { path, text: this.tt.pathHeader(file.path, this.capWhole(file, content)) };
    } catch (error) {
      // 노트 하나를 못 읽었다고 묶음 전체를 실패시키지 않는다.
      console.error("[obsidian-tools] read_notes 노트 읽기 실패:", path, error);
      return { path, problem: this.tt.noteReadFailed(path, getErrorMessage(error)) };
    }
  }

  /**
   * 결과 하나를 보일 모양으로 고른다.
   * - 헤딩은 Obsidian 메타데이터 캐시가 아는 것만 남긴다. 청커는 코드 펜스 안의 `# 주석` 줄도
   *   헤딩으로 세는데, 그 이름은 인용 앵커로도 read_note 의 heading 으로도 쓸 수 없다.
   * - 발췌는 맞은 조각을 통째로 담은 절(상한 이하)이 있으면 그 절, 없으면 적중 청크 본문을 상한까지다.
   *   item.excerpt 는 노트 앞부분이라, 인용 앵커가 뒤쪽 절을 가리키는데 본문은 도입부인 모순이 생긴다.
   */
  private async presentResult(
    item: GraphRagSearchItem,
    excerptMax: number
  ): Promise<{ item: GraphRagSearchItem; excerpt: string }> {
    const fallback = (item.matchedText || item.excerpt).slice(0, excerptMax);
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!item.heading || !(file instanceof TFile)) return { item, excerpt: fallback };
    const unanchored = { item: { ...item, heading: null }, excerpt: fallback };
    const headings = this.noteHeadings(file);
    if (!hasHeading(headings, item.heading)) return unanchored;
    if (!item.matchedText) return { item, excerpt: fallback };
    const sections = await this.sectionsUnder(file, headings, item.heading);
    // 노트를 못 읽으면 확인할 길이 없다. 메타데이터에 있는 헤딩이니 그대로 둔다.
    if (sections === null) return { item, excerpt: fallback };
    const matched = withoutWindowMarks(item.matchedText);
    // 펜스 안 `# 주석` 에서 맞은 청크도 같은 이름의 진짜 헤딩이 있으면 위 검사를 통과한다.
    if (!comesFromSections(sections, matched)) return unanchored;
    // 청크는 크기로 잘려 절 중간에서 시작하거나 다음 절로 넘어가므로, 절을 보이면 앞뒤 문맥이 산다.
    const section = sections.find((s) => s.length <= excerptMax && s.includes(matched));
    return { item, excerpt: section ?? fallback };
  }

  /** 그 헤딩의 절들. 노트를 읽지 못하면 null. */
  private async sectionsUnder(
    file: TFile,
    headings: readonly SectionHeading[],
    heading: string
  ): Promise<string[] | null> {
    try {
      return headingSections(await this.app.vault.cachedRead(file), headings, heading);
    } catch (error) {
      // 결과 하나를 못 읽었다고 검색 전체를 실패시키지 않는다. 그 결과는 청크 본문으로 보인다.
      console.error("[obsidian-tools] 검색 결과 절 읽기 실패:", file.path, error);
      return null;
    }
  }

  /** 메타데이터 캐시의 헤딩 목록. 코드 펜스 안의 `#` 줄은 Obsidian 이 헤딩으로 치지 않는다. */
  private noteHeadings(file: TFile): SectionHeading[] {
    return (this.app.metadataCache.getFileCache(file)?.headings ?? []).map((h) => ({
      heading: h.heading,
      level: h.level,
      offset: h.position.start.offset,
    }));
  }

  private async createNote(path: string, content: string): Promise<string> {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing) {
      return this.toolError(this.tt.alreadyExists(path));
    }

    // 부모 폴더가 없으면 자동 생성 (applyTemplate, moveFile과 동일 패턴)
    const parentDir = path.substring(0, path.lastIndexOf("/"));
    if (parentDir) {
      const dirExists = this.app.vault.getAbstractFileByPath(parentDir);
      if (!dirExists) {
        await this.app.vault.createFolder(parentDir);
      }
    }

    await this.app.vault.create(path, content);
    new Notice(this.n.toolNoteCreated(path));
    return this.tt.noteCreated(path);
  }

  private async editNote(path: string, content?: string, find?: string, replace?: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !(file instanceof TFile)) {
      return this.toolError(this.tt.notFound(path));
    }

    // 새 본문은 확인 모달 미리보기와 같은 planNoteEdit 이 계산한다.
    const edit = { content, find, replace };
    const plan = planNoteEdit(await this.app.vault.read(file), edit);
    if (plan.status === "invalid") return this.toolError(this.tt[plan.error]);
    const notFound = this.toolError(this.tt.findNotFound((find ?? "").substring(0, 50)));
    if (plan.status === "notFound") return notFound;
    if (plan.status === "unchanged") return this.tt.noteUnchanged(path);
    // 읽은 뒤 사용자가 저장했을 수 있다. process 안에서 다시 읽은 최신 본문에 다시 계산해 적용해야
    // 그 저장을 덮어쓰지 않는다. 개수도 그 본문에서 센다 — 그사이 지워졌으면 바꾼 곳이 없다.
    // 콜백 안의 대입은 타입 좁히기가 따라가지 못해 넓은 타입으로 둔다.
    let applied = plan as NoteEditPlan;
    await this.app.vault.process(file, (latest) => {
      applied = planNoteEdit(latest, edit);
      return applied.status === "changed" ? applied.content : latest;
    });
    if (applied.status === "notFound") return notFound;
    if (applied.status !== "changed") return this.tt.noteUnchanged(path);
    if (find === undefined) {
      new Notice(this.n.toolNoteEdited(path));
      return this.tt.noteEdited(path);
    }
    new Notice(this.n.toolNotePatched(path));
    return this.tt.notePatched(path, applied.count);
  }

  private async appendToNote(path: string, content: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !(file instanceof TFile)) {
      return this.toolError(this.tt.notFound(path));
    }
    await this.app.vault.append(file, "\n" + content);
    new Notice(this.n.toolNoteAppended(path));
    return this.tt.noteAppended(path);
  }

  private listFiles(folder: string): string {
    const root = folder
      ? this.app.vault.getAbstractFileByPath(folder)
      : this.app.vault.getRoot();

    if (!root || !(root instanceof TFolder)) {
      return this.toolError(this.tt.folderNotFound(folder));
    }

    // 이름이 아니라 볼트 경로를 돌려준다. 모델이 read_note 에 그대로 넘기도록.
    const items: string[] = [];
    for (const child of root.children) {
      const icon = child instanceof TFolder ? "📁" : "📄";
      items.push(`${icon} ${child.path}`);
    }
    return items.length > 0 ? items.join("\n") : this.tt.emptyFolder;
  }

  private async getActiveNote(): Promise<string> {
    // 활성 마크다운 뷰가 있으면 에디터 값(미저장 편집 포함)을 우선 사용.
    // 채팅 사이드바에 포커스가 있으면 활성 뷰가 ChatView라 null이 되므로,
    // getActiveFile()로 "가장 최근 활성 파일"을 fallback 조회한다.
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view?.file) {
      return this.tt.pathHeader(view.file.path, view.editor.getValue());
    }
    const file = this.app.workspace.getActiveFile();
    if (!file) {
      return this.toolError(this.tt.noActiveNote);
    }
    const content = await this.app.vault.cachedRead(file);
    return this.tt.pathHeader(file.path, content);
  }

  private async openNote(path: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !(file instanceof TFile)) {
      return this.toolError(this.tt.notFound(path));
    }
    await this.app.workspace.getLeaf(false).openFile(file);
    return this.tt.noteOpened(path);
  }

  // 템플릿 폴더가 존재하는지 확인하고, 없으면 생성
  private async ensureTemplateFolder(): Promise<string> {
    const folder = this.getTemplateFolder();
    const existing = this.app.vault.getAbstractFileByPath(folder);
    if (!existing) {
      await this.app.vault.createFolder(folder);
    }
    return folder;
  }

  private listTemplates(): string {
    const folder = this.getTemplateFolder();
    const root = this.app.vault.getAbstractFileByPath(folder);
    if (!root || !(root instanceof TFolder)) {
      return this.tt.templateFolderMissing(folder);
    }

    const templates = root.children
      .filter((f): f is TFile => f instanceof TFile && f.extension === "md")
      .sort((a, b) => a.basename.localeCompare(b.basename));

    if (templates.length === 0) {
      return this.tt.noTemplates;
    }

    return templates
      .map((f, i) => `${i + 1}. 📋 ${f.basename}`)
      .join("\n");
  }

  private async saveTemplate(name: string, content: string): Promise<string> {
    const folder = await this.ensureTemplateFolder();
    const path = `${folder}/${name}.md`;

    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing && existing instanceof TFile) {
      // 기존 템플릿 덮어쓰기
      await this.app.vault.modify(existing, content);
      new Notice(this.n.toolTemplateUpdated(name));
      return this.tt.templateUpdated(path);
    }

    await this.app.vault.create(path, content);
    new Notice(this.n.toolTemplateCreated(name));
    return this.tt.templateSaved(path);
  }

  private async applyTemplate(
    templateName: string,
    outputPath: string,
    variables: Record<string, string>
  ): Promise<string> {
    const folder = this.getTemplateFolder();
    const templatePath = `${folder}/${templateName}.md`;

    const templateFile = this.app.vault.getAbstractFileByPath(templatePath);
    if (!templateFile || !(templateFile instanceof TFile)) {
      return this.toolError(this.st.templateNotFound(templateName));
    }

    let content = await this.app.vault.cachedRead(templateFile);

    // {{변수명}} 치환
    for (const [key, value] of Object.entries(variables)) {
      content = content.split(`{{${key}}}`).join(value);
    }

    // 출력 파일 생성
    const existing = this.app.vault.getAbstractFileByPath(outputPath);
    if (existing) {
      return this.toolError(this.tt.alreadyExists(outputPath));
    }

    // 출력 경로의 상위 폴더 확인/생성
    const outputDir = outputPath.substring(0, outputPath.lastIndexOf("/"));
    if (outputDir) {
      const dirExists = this.app.vault.getAbstractFileByPath(outputDir);
      if (!dirExists) {
        await this.app.vault.createFolder(outputDir);
      }
    }

    await this.app.vault.create(outputPath, content);

    // 생성된 노트 열기
    const newFile = this.app.vault.getAbstractFileByPath(outputPath);
    if (newFile && newFile instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(newFile);
    }

    new Notice(this.n.toolTemplateApplied(outputPath));

    // 남은 미치환 변수 확인
    const remaining = content.match(/\{\{[^}]+\}\}/g);
    if (remaining) {
      return this.tt.templateAppliedWithRemaining(outputPath, remaining.join(", "));
    }
    return this.tt.noteCreated(outputPath);
  }

  private async moveFile(sourcePath: string, destPath: string): Promise<string> {
    const source = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!source) {
      return this.toolError(this.tt.notFoundAny(sourcePath));
    }

    // 대상 경로에 이미 파일이 존재하는지 확인
    const existing = this.app.vault.getAbstractFileByPath(destPath);
    if (existing) {
      return this.toolError(this.tt.destExists(destPath));
    }

    // 대상 폴더가 없으면 자동 생성
    const destDir = destPath.substring(0, destPath.lastIndexOf("/"));
    if (destDir) {
      const dirExists = this.app.vault.getAbstractFileByPath(destDir);
      if (!dirExists) {
        await this.app.vault.createFolder(destDir);
      }
    }

    await this.app.fileManager.renameFile(source, destPath);
    const isFolder = source instanceof TFolder;
    // 종류명(폴더/파일)은 TOOL_I18N이 단독으로 갖는다. Notice와 반환 문자열이 같은 말을
    // 서로 다른 사전에서 가져오면 한쪽만 고쳐 어긋난다.
    const kind = isFolder ? this.tt.kindFolder : this.tt.kindFile;
    new Notice(this.n.toolMoved(kind, destPath));
    return this.tt.moved(kind, sourcePath, destPath);
  }

  private async deleteFile(path: string): Promise<string> {
    const target = this.app.vault.getAbstractFileByPath(path);
    if (!target) {
      return this.toolError(this.tt.notFoundAny(path));
    }
    const isFolder = target instanceof TFolder;
    const kind = isFolder ? this.tt.kindFolder : this.tt.kindFile;
    // 사용자가 설정한 삭제 방식(시스템 휴지통 / .trash / 영구 삭제)을 따른다.
    await this.app.fileManager.trashFile(target);
    new Notice(this.n.toolDeleted(kind, path));
    return this.tt.deleted(kind, path);
  }
}
