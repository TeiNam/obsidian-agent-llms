import { describe, expect, it, vi } from "vitest";
import { TFile, TFolder } from "obsidian";
import { ToolExecutor } from "./obsidian-tools";

/**
 * list_files 출력 테스트
 *
 * 예전에는 하위 항목의 이름만 돌려줘, 모델이 read_note 에 넘길 경로를 직접 이어 붙여야 했다.
 * 폴더를 짐작해 잘못 붙이면 "노트 없음" 이 이어져 도구 실패 한도에 닿았다.
 */

function makeFolder(path: string, children: unknown[] = []): TFolder {
  const folder = new TFolder();
  folder.path = path;
  folder.name = path.split("/").pop() ?? path;
  folder.children = children;
  return folder;
}

function makeFile(path: string): TFile {
  const file = new TFile();
  file.path = path;
  file.basename = (path.split("/").pop() ?? path).replace(/\.md$/, "");
  return file;
}

function makeExecutor(folders: Record<string, TFolder>, root: TFolder): ToolExecutor {
  const app = {
    vault: {
      getAbstractFileByPath: vi.fn((path: string) => folders[path] ?? null),
      getRoot: vi.fn(() => root),
    },
  } as any;
  return new ToolExecutor(app, { search: vi.fn() } as any, () => "templates");
}

describe("list_files", () => {
  it("하위 폴더의 항목을 read_note 에 바로 넘길 수 있는 볼트 경로로 돌려준다", async () => {
    const reports = makeFolder("Work/Reports", [makeFile("Work/Reports/2026-12-01.md"), makeFolder("Work/Reports/archive")]);
    const executor = makeExecutor({ "Work/Reports": reports }, makeFolder("/"));

    await expect(executor.execute("list_files", { folder: "Work/Reports" })).resolves.toBe(
      "📄 Work/Reports/2026-12-01.md\n📁 Work/Reports/archive"
    );
  });

  it("볼트 루트의 항목은 앞에 / 없이 경로를 돌려준다", async () => {
    const root = makeFolder("/", [makeFile("Inbox.md"), makeFolder("Work")]);
    const executor = makeExecutor({}, root);

    await expect(executor.execute("list_files", {})).resolves.toBe("📄 Inbox.md\n📁 Work");
  });
});
