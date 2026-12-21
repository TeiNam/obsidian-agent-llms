// 모델에게 보내는 도구 정의(TOOLS) — 이름·설명·입력 스키마와, 그 스키마로 하는 문자열 인자 검사
//
// 실행은 obsidian-tools.ts 의 ToolExecutor 가 맡는다. 실행과 확인 모달 미리보기(tool-change-preview.ts)가
// 같은 invalidStringArgs 로 인자를 검사한다.

import type { ToolDefinition } from "./types";
import { READ_NOTES_MAX_PATHS } from "./note-reader";

// Obsidian 제어 도구 목록
export const TOOLS: ToolDefinition[] = [
  {
    name: "search_vault",
    description:
      "Run a semantic search over the vault to find the user's notes related to the question. " +
      "You can narrow candidates by folder, tags, frontmatter properties or file modification time — use them for requests like " +
      "\"notes in the Projects folder\", \"#urgent tag\", \"status=active\" or \"meeting notes dated last month\" (date>=YYYY-MM-DD and date<=YYYY-MM-DD). " +
      "Compute dates yourself from the current date in the system prompt and pass them as YYYY-MM-DD.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        limit: { type: "number", description: "Number of results (default: 10, 1-100)" },
        folder: {
          type: "string",
          description: "Search only this folder and its subfolders (e.g. \"Projects\"). Omit to search the whole vault.",
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Only notes that have at least one of these tags (OR). A leading # and letter case are ignored.",
        },
        modifiedAfter: {
          type: "string",
          description:
            "Only notes whose file was last modified on or after this date. \"YYYY-MM-DD\". " +
            "This is the edit time, not the date a note is about; use properties for that.",
        },
        modifiedBefore: {
          type: "string",
          description: "Only notes whose file was last modified on or before this date. \"YYYY-MM-DD\".",
        },
        properties: {
          type: "array",
          items: { type: "string" },
          description:
            "Frontmatter property conditions (AND). E.g. [\"status=active\", \"type=meeting\", \"confidence>=0.8\", \"date>=YYYY-MM-DD\"]. " +
            "Supported operators: =, !=, >, >=, <, <=, ~. >, >=, <, <= compare numbers, or YYYY-MM-DD dates (a time after the date is ignored).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "read_note",
    description:
      "Read the full content of a note. The path line at the top is metadata; the actual body starts after the blank line." +
      " Pass heading to read one section instead of the whole note." +
      " A very long note or section is cut, and the end of the result gives the offset (and headings) to read the rest with." +
      " Also reads PDF files in the vault as text with [p. N] page marks: pass pages to read a page range," +
      " and a long PDF is cut with the pages and offset to read next. A scanned PDF without a text layer cannot be read this way.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Note file path (e.g. folder/note.md)" },
        heading: {
          type: "string",
          description:
            "Optional. A heading of the note, such as the one shown with a search result. Returns only that section, including its subsections. If several sections share the heading, all of them are returned.",
        },
        pages: {
          type: "string",
          description: 'Optional, PDF only. A page or a page range to read, e.g. "5" or "3-10".',
        },
        offset: {
          type: "number",
          description:
            "Optional. The character to start from, as given at the end of a cut result. Pass it with the heading or pages that result gives; for a PDF it counts within the first of those pages.",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "read_notes",
    description:
      "Read several notes in full in one call, such as every daily report of a month found with list_files or search_vault." +
      " Each note starts with a numbered path line. Notes that could not be read are listed first," +
      " and so are notes left for another call when one call would get too large. A very long note is cut as with read_note." +
      " PDF files are read as text from their first page.",
    input_schema: {
      type: "object",
      properties: {
        paths: {
          type: "array",
          items: { type: "string" },
          description: `Note file paths, up to ${READ_NOTES_MAX_PATHS} (e.g. ["Daily/2026-12-01.md", "Daily/2026-12-02.md"])`,
        },
      },
      required: ["paths"],
    },
  },
  {
    name: "create_note",
    description: "Create a new note.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the file to create" },
        content: { type: "string", description: "Note content (Markdown)" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_note",
    description: "Edit an existing note. First read it with read_note, then copy find exactly from the body (excluding the path line). find/replace replaces every matching text; using only content overwrites the whole note. If find does not match, read the same file again and retry.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the file to edit" },
        content: { type: "string", description: "New content for a full replacement (when find/replace is not used)" },
        find: { type: "string", description: "Existing text copied exactly from the actual body, including line breaks and spaces (not from the path line or search excerpts)" },
        replace: { type: "string", description: "Replacement text (for a partial edit)" },
      },
      required: ["path"],
    },
  },
  {
    name: "append_to_note",
    description: "Append content to the end of an existing note.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path" },
        content: { type: "string", description: "Content to append" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_files",
    description:
      "List the files and folders directly inside a folder (not recursive). " +
      "Returns vault paths you can pass to read_note as they are.",
    input_schema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Folder path (empty for the vault root)" },
      },
    },
  },
  {
    name: "get_active_note",
    description: "Return the path and content of the currently open note. The path line at the top is metadata; the actual body starts after the blank line.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "open_note",
    description: "Open a note in the editor.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the file to open" },
      },
      required: ["path"],
    },
  },
  {
    name: "list_templates",
    description: "List the templates available in the configured template folder.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "save_template",
    description: "Create a new template and save it in the template folder. When the user describes the format they want in natural language, build a Markdown template and save it. Use {{placeholder}} variables in the template.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Template file name (without the .md extension)" },
        content: { type: "string", description: "Template content (Markdown). Mark the parts to substitute as {{variableName}}" },
      },
      required: ["name", "content"],
    },
  },
  {
    name: "apply_template",
    description: "Load an existing template, fill it in and create a new note. Replaces the template's {{placeholder}} variables with actual values.",
    input_schema: {
      type: "object",
      properties: {
        template_name: { type: "string", description: "Name of the template file to use (without the .md extension)" },
        output_path: { type: "string", description: "Path of the note to create (e.g. folder/note.md)" },
        variables: {
          type: "object",
          description: "Template variable map (e.g. {\"title\": \"Meeting notes\", \"date\": \"2025-01-01\"})",
        },
      },
      required: ["template_name", "output_path"],
    },
  },
  {
    name: "move_file",
    description: "Move or rename a file or folder. Creates the destination folder if it does not exist.",
    input_schema: {
      type: "object",
      properties: {
        source_path: { type: "string", description: "Current path of the file or folder to move (e.g. inbox/note.md)" },
        destination_path: { type: "string", description: "Destination path (e.g. Projects/note.md)" },
      },
      required: ["source_path", "destination_path"],
    },
  },
  {
    name: "delete_file",
    description: "Delete a file or folder. Deleting a folder also deletes its contents. Deleted items go to the Obsidian trash (.trash).",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the file or folder to delete (e.g. old-notes/draft.md)" },
      },
      required: ["path"],
    },
  },
  // === Second Brain Layer 도구 (옵트인) ===
  {
    name: "create_wiki_note",
    description:
      "Create an AI-first note in the Second Brain wiki folder (frontmatter + a '## For future AI' preamble). Requires Second Brain to be enabled; paths outside the wiki folder are rejected.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Note title (used as the file name)" },
        body: { type: "string", description: "Note body (Markdown). Reference other notes with [[note name]] wikilinks" },
        category: {
          type: "string",
          description: "Category (entities | concepts | projects). Any other value creates the note at the wiki root",
        },
        meta: {
          type: "object",
          description: "AI-first metadata (recency, confidence, valid_from, learned_at, source, tags)",
        },
      },
      required: ["title", "body"],
    },
  },
  {
    name: "update_index",
    description:
      "Collect the notes in the Second Brain wiki folder and update the index.md catalog. Notes the user added by hand (User_Region) are kept. Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "synthesize_topic",
    description:
      "Search the vault for a topic and gather the patterns across related notes into one synthesis note. Creates no note when the search finds nothing. On re-runs, comments the user added are kept (only the synthesis block is updated). Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Topic or tag to synthesize" },
      },
      required: ["topic"],
    },
  },
  {
    name: "reconcile_topic",
    description:
      "Search the vault for a topic, check notes for statements that conflict with each other (contradictions) and present a report. Modifies no note (non-destructive); corrections are not applied until the user approves them. Returns only a notice when there are no results or contradictions. Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Topic or tag to check for contradictions" },
      },
      required: ["topic"],
    },
  },
  {
    name: "architect",
    description:
      "Scan the codebase structure (folders, modules, entry points) and create or update an architecture note (Architecture.md). The overview/modules/decisions sections are each written as sentinel blocks, so notes the user added are kept on re-runs. Paths outside the vault are rejected. Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Vault-relative path to scan (e.g. src). Omit to scan the whole vault",
        },
      },
    },
  },
  {
    name: "challenge",
    description:
      "Take a claim, search past notes in the vault and return a rebuttal that critically examines the claim's gaps, counterexamples and assumptions based on those notes. Creates or modifies no note by default (read-only). Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        claim: { type: "string", description: "The current claim to examine critically" },
      },
      required: ["claim"],
    },
  },
  {
    name: "connect",
    description:
      "Search each of two topics (topicA, topicB), combine the note sets as cross context, and return the common ground, tensions and connecting ideas between them. Creates or modifies no note by default (read-only). Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        topicA: { type: "string", description: "First topic to connect" },
        topicB: { type: "string", description: "Second topic to connect" },
      },
      required: ["topicA", "topicB"],
    },
  },
  {
    name: "emerge",
    description:
      "Gather the notes modified in the last N days from the index and surface emerging patterns, themes and connections that have not been named yet. Uses all index entries, not a search. Creates or modifies no note by default (read-only). Requires Second Brain to be enabled.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Number of recent days (values of 0 or less, or non-integers, are corrected to an integer of at least 1)" },
      },
      required: ["days"],
    },
  },
];

/** Second Brain 이 켜져 있을 때만 채팅 모델에 보이는 도구 */
export const SECOND_BRAIN_TOOL_NAMES: readonly string[] = [
  "create_wiki_note", "update_index", "synthesize_topic", "reconcile_topic",
  "architect", "challenge", "connect", "emerge",
];

/** 채팅에 보낼 기본 도구. Second Brain 이 꺼져 있으면 부를 수 없는 그 도구의 설명(1,000토큰쯤)을 뺀다. */
export function chatTools(isSecondBrainEnabled: boolean): ToolDefinition[] {
  return TOOLS.filter((tool) => isSecondBrainEnabled || !SECOND_BRAIN_TOOL_NAMES.includes(tool.name));
}

/**
 * 스키마가 문자열로 정한 인자 중 빠졌거나(required) 문자열이 아닌 키를 찾는다.
 *
 * 모델 입력은 신뢰할 수 없다. 문자열 자리에 배열이 오면 `split([])`가 빈 구분자로 동작해
 * 빈 find 가드를 우회하고 노트를 글자 단위로 쪼갠다. 빠진 content는 `"\n" + undefined`로
 * 본문에 "undefined"를 남긴다. 문자열이 아닌 인자는 도구별 검증(normalizeSearchFilter 등)에 맡긴다.
 */
export function invalidStringArgs(toolName: string, input: Record<string, unknown>): string[] {
  const schema = TOOLS.find((tool) => tool.name === toolName)?.input_schema as
    | { properties?: Record<string, { type?: string }>; required?: string[] }
    | undefined;
  const required = schema?.required ?? [];
  return Object.entries(schema?.properties ?? {})
    .filter(([, prop]) => prop.type === "string")
    .map(([key]) => key)
    .filter((key) =>
      input[key] === undefined ? required.includes(key) : typeof input[key] !== "string"
    );
}
