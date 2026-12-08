import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { VIEW_I18N } from "../../chat-view-i18n";
import { KeyedTaskQueue } from "../../keyed-task-queue";
import type { Locale, VaultIndexEntry } from "../../types";
import type { LinkSuggestion } from "../link-suggestions";
import type { ReviewFlowHost } from "./flow-host";
import { openLinkSuggestions } from "./link-suggestions-flow";

const shared = vi.hoisted(() => ({
  /** 정해 두면 계산 대신 이 제안을 쓴다. null 이면 색인으로 실제로 계산한다. */
  fixed: null as LinkSuggestion[] | null,
  /** 승인 화면에 넘어간 제안. */
  items: [] as LinkSuggestion[],
  isOpened: false,
  onApprove: null as null | ((approved: LinkSuggestion[]) => Promise<unknown>),
  notices: [] as string[],
}));

// 승인 화면 대신 받은 제안과 승인 콜백만 잡아 둔다. 사용자가 누른 것처럼 직접 부른다.
vi.mock("../../modals/link-suggestion-modal", () => ({
  LinkSuggestionModal: class {
    constructor(_app: unknown, _host: unknown, items: LinkSuggestion[], onApprove: (approved: LinkSuggestion[]) => Promise<unknown>) {
      shared.items = items;
      shared.onApprove = onApprove;
    }
    open(): void {
      shared.isOpened = true;
    }
  },
}));
vi.mock("../link-suggestions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../link-suggestions")>();
  return {
    ...actual,
    suggestLinks: vi.fn((...args: Parameters<typeof actual.suggestLinks>) =>
      shared.fixed ? Promise.resolve(shared.fixed) : actual.suggestLinks(...args)),
  };
});
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<typeof import("obsidian")>()),
  Notice: class {
    constructor(message: string) {
      shared.notices.push(message);
    }
  },
}));

beforeEach(() => {
  shared.fixed = null;
  shared.items = [];
  shared.isOpened = false;
  shared.onApprove = null;
  shared.notices.length = 0;
});

function noteFile(path: string): TFile {
  return Object.assign(new TFile(), { path });
}

/** 같은 방향 벡터면 유사도 1.0 이라 기준을 확실히 넘는다. */
function entry(path: string, embedding = [1, 0, 0]): VaultIndexEntry {
  const title = path.replace(/\.\w+$/, "").split("/").pop() ?? path;
  return { path, embedding: [], lastModified: 1000, title, excerpt: "", chunks: [{ index: 0, text: "", embedding }] };
}

interface HostOptions {
  entries?: VaultIndexEntry[];
  /** 볼트에 있는 파일과 내용 */
  contents: Record<string, string>;
  language?: Locale;
}

function makeHost({ entries = [], contents, language = "ko" }: HostOptions) {
  const files = new Map(Object.keys(contents).map((path) => [path, noteFile(path)]));
  const texts = new Map(Object.entries(contents));
  const host = {
    app: {
      vault: {
        getAbstractFileByPath: (path: string) => files.get(path) ?? null,
        read: async (file: TFile) => texts.get(file.path) ?? "",
        process: async (file: TFile, transform: (content: string) => string) => {
          texts.set(file.path, transform(texts.get(file.path) ?? ""));
        },
      },
      metadataCache: { on: () => ({}), offref: () => {} },
    },
    settings: { language, secondBrain: { enabled: true, wikiFolder: "wiki" } },
    indexer: { getEntries: () => entries, indexFile: vi.fn(async () => {}), refreshGraphMetadata: vi.fn() },
    indexQueue: new KeyedTaskQueue(1),
    aiChangeLedger: { run: (_kind: string, _paths: string[], apply: () => Promise<unknown>) => apply() },
    registerEvent: vi.fn(),
  };
  return { host: host as unknown as ReviewFlowHost, texts };
}

describe("openLinkSuggestions", () => {
  it("승인 화면이 열린 사이 지워진 대상에는 링크를 쓰지 않는다", async () => {
    // gone.md 는 화면이 열린 뒤 지워졌다. 그대로 쓰면 깨진 링크가 남는다.
    shared.fixed = [
      { sourcePath: "a.md", targetPath: "b.md", targetTitle: "b", similarity: 0.9 },
      { sourcePath: "a.md", targetPath: "gone.md", targetTitle: "gone", similarity: 0.8 },
    ];
    const { host, texts } = makeHost({ contents: { "a.md": "# A\n", "b.md": "" } });

    await openLinkSuggestions(host);
    const result = await shared.onApprove?.(shared.fixed);

    expect(result).toEqual({ notes: 1, links: 1 });
    expect(texts.get("a.md")).toContain("[[b]]");
    expect(texts.get("a.md")).not.toContain("gone");
  });

  it("관련 노트 제목을 사용자 언어로 쓴다", async () => {
    shared.fixed = [{ sourcePath: "a.md", targetPath: "b.md", targetTitle: "b", similarity: 0.9 }];
    const { host, texts } = makeHost({ contents: { "a.md": "# A\n", "b.md": "" }, language: "en" });

    await openLinkSuggestions(host);
    await shared.onApprove?.(shared.fixed);

    expect(texts.get("a.md")).toContain(`## ${VIEW_I18N.en.linkSuggestHeading}`);
    expect(texts.get("a.md")).not.toContain("관련 노트");
  });
});

describe("openLinkSuggestions — 위키 전체", () => {
  // 고아·스텁 제안은 위키 노트를 출발점에서도 후보에서도 뺀다. 그래서 위키 노트끼리는 이어지지 않았다.
  it("위키 노트끼리, 위키 노트와 사용자 노트를 잇되, 쓰는 곳은 위키 폴더의 노트뿐이다", async () => {
    const entries = [entry("wiki/a.md"), entry("wiki/b.md"), entry("user.md"), entry("wiki/data.json")];
    const contents = { "wiki/a.md": "# a\n", "wiki/b.md": "# b\n", "user.md": "내 노트\n", "wiki/data.json": "{}" };
    const { host, texts } = makeHost({ entries, contents });

    await openLinkSuggestions(host, "wiki");

    // 마크다운이 아닌 파일에 블록을 쓰면 파일이 깨진다.
    expect(new Set(shared.items.map((s) => s.sourcePath))).toEqual(new Set(["wiki/a.md", "wiki/b.md"]));
    expect(shared.items).toContainEqual(expect.objectContaining({ sourcePath: "wiki/a.md", targetPath: "wiki/b.md" }));
    expect(shared.items).toContainEqual(expect.objectContaining({ sourcePath: "wiki/a.md", targetPath: "user.md" }));

    await shared.onApprove?.(shared.items);
    expect(texts.get("wiki/a.md")).toContain("[[wiki/b|b]]");
    expect(texts.get("user.md")).toBe("내 노트\n");
    expect(texts.get("wiki/data.json")).toBe("{}");
  });

  it("위키 폴더에 색인된 노트가 없으면 그렇게 알리고 승인 화면을 열지 않는다", async () => {
    const { host } = makeHost({ entries: [entry("user.md")], contents: { "user.md": "" } });

    await openLinkSuggestions(host, "wiki");

    expect(shared.notices).toContain(VIEW_I18N.ko.linkSuggestNoWikiNotes("wiki"));
    expect(shared.isOpened).toBe(false);
  });
});
