import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { createMetadataSource } from "./obsidian-metadata-source";

describe("createMetadataSource", () => {
  it("백링크는 그 노트로 링크한 다른 노트만 돌려준다", () => {
    const resolvedLinks = { "a.md": { "b.md": 1 }, "b.md": { "b.md": 1, "c.md": 2 }, "c.md": {} };
    const app = { metadataCache: { resolvedLinks } } as unknown as App;

    expect(createMetadataSource(app).getBacklinks("b.md")).toEqual(["a.md"]);
  });
});
