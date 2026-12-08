import { describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { KeyedTaskQueue } from "../../keyed-task-queue";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply } from "./index-sync";

/** 색인 호출 순서를 기록하고, 링크 해석 완료(resolved) 이벤트를 직접 일으키는 가짜 플러그인. */
function setup() {
  const calls: string[] = [];
  let onResolved: (() => void) | null = null;
  const files = new Map([["a.md", Object.assign(new TFile(), { path: "a.md" })]]);
  const indexer = {
    indexFile: vi.fn(async (file: TFile) => {
      calls.push(`index:${file.path}`);
    }),
    refreshGraphMetadata: vi.fn((path: string) => {
      calls.push(`graph:${path}`);
    }),
  };
  const host = {
    app: {
      vault: { getAbstractFileByPath: (path: string) => files.get(path) ?? null },
      metadataCache: {
        on: (_name: string, fn: () => void) => {
          onResolved = fn;
          return {};
        },
        offref: () => {
          onResolved = null;
        },
      },
    },
    indexer,
    indexQueue: new KeyedTaskQueue(1),
    registerEvent: vi.fn(),
  };
  const resolve = (): void => onResolved?.();
  return { host: host as unknown as ReviewFlowHost, indexer, calls, resolve };
}

describe("syncIndexAfterApply", () => {
  it("본문이 바뀐 노트는 다시 색인하고, 링크만 받은 노트는 그래프 정보만 다시 읽는다", async () => {
    const { host, calls } = setup();

    await syncIndexAfterApply(host, ["a.md"], ["b.md"]);

    expect(calls).toEqual(["index:a.md", "graph:b.md"]);
  });

  it("링크 해석이 재색인 도중에 끝나면 재색인 뒤에 그래프를 다시 읽는다", async () => {
    // 재색인은 시작할 때 읽은 메타데이터로 항목을 통째로 바꾼다. 그 전에 읽은 그래프 정보는 덮여 사라진다.
    const { host, indexer, calls, resolve } = setup();
    indexer.indexFile.mockImplementation(async (file: TFile) => {
      resolve();
      calls.push(`index:${file.path}`);
    });

    await syncIndexAfterApply(host, ["a.md"], ["b.md"]);

    expect(calls).toEqual(["index:a.md", "graph:b.md", "graph:a.md", "graph:b.md"]);
  });

  it("링크 해석이 재색인 뒤에 끝나도 그래프를 다시 읽는다", async () => {
    const { host, calls, resolve } = setup();

    await syncIndexAfterApply(host, ["a.md"]);
    resolve();

    expect(calls).toEqual(["index:a.md", "graph:a.md"]);
  });
});
