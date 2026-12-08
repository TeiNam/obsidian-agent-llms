import { describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { KeyedTaskQueue } from "../../keyed-task-queue";
import type { LinkSuggestion } from "../link-suggestions";
import type { ReviewFlowHost } from "./flow-host";
import { openLinkSuggestions } from "./link-suggestions-flow";

const shared = vi.hoisted(() => ({
  suggestions: [
    { sourcePath: "a.md", targetPath: "b.md", targetTitle: "b", similarity: 0.9 },
    { sourcePath: "a.md", targetPath: "gone.md", targetTitle: "gone", similarity: 0.8 },
  ] as LinkSuggestion[],
  onApprove: null as null | ((approved: LinkSuggestion[]) => Promise<unknown>),
}));

// 승인 화면 대신 승인 콜백만 잡아 둔다. 사용자가 누른 것처럼 직접 부른다.
vi.mock("../../modals/link-suggestion-modal", () => ({
  LinkSuggestionModal: class {
    constructor(_app: unknown, _host: unknown, _items: unknown, onApprove: (approved: LinkSuggestion[]) => Promise<unknown>) {
      shared.onApprove = onApprove;
    }
    open(): void {}
  },
}));
vi.mock("../link-suggestions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../link-suggestions")>()),
  suggestLinks: vi.fn(async () => shared.suggestions),
}));

function noteFile(path: string): TFile {
  return Object.assign(new TFile(), { path });
}

describe("openLinkSuggestions", () => {
  it("승인 화면이 열린 사이 지워진 대상에는 링크를 쓰지 않는다", async () => {
    // gone.md 는 화면이 열린 뒤 지워졌다. 그대로 쓰면 깨진 링크가 남는다.
    const files = new Map([["a.md", noteFile("a.md")], ["b.md", noteFile("b.md")]]);
    const contents = new Map([["a.md", "# A\n"]]);
    const host = {
      app: {
        vault: {
          getAbstractFileByPath: (path: string) => files.get(path) ?? null,
          read: async (file: TFile) => contents.get(file.path) ?? "",
          process: async (file: TFile, transform: (content: string) => string) => {
            contents.set(file.path, transform(contents.get(file.path) ?? ""));
          },
        },
        metadataCache: { on: () => ({}), offref: () => {} },
      },
      settings: { language: "ko", secondBrain: { enabled: true, wikiFolder: "wiki" } },
      indexer: { getEntries: () => [], indexFile: vi.fn(async () => {}), refreshGraphMetadata: vi.fn() },
      indexQueue: new KeyedTaskQueue(1),
      aiChangeLedger: { run: (_kind: string, _paths: string[], apply: () => Promise<unknown>) => apply() },
      registerEvent: vi.fn(),
    };

    await openLinkSuggestions(host as unknown as ReviewFlowHost);
    const result = await shared.onApprove?.(shared.suggestions);

    expect(result).toEqual({ notes: 1, links: 1 });
    expect(contents.get("a.md")).toContain("[[b]]");
    expect(contents.get("a.md")).not.toContain("gone");
  });
});
