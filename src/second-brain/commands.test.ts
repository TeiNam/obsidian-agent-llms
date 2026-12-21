import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, type Command } from "obsidian";
import { noticeI18n } from "../notice-i18n";
import { DEFAULT_SETTINGS } from "../types";
import type { SecondBrainCommandHost } from "./review-flows/flow-host";
import { registerSecondBrainCommands } from "./commands";
import { GAP_REPORT_FILE } from "./knowledge-gaps";

interface ShownNotice {
  message: string;
  timeout?: number;
  isHidden: boolean;
}

const shared = vi.hoisted(() => ({ notices: [] as ShownNotice[] }));

// 띄운 알림과 닫혔는지만 기록한다.
vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<typeof import("obsidian")>()),
  Notice: class {
    private readonly shown: ShownNotice;
    constructor(message: string, timeout?: number) {
      this.shown = { message, timeout, isHidden: false };
      shared.notices.push(this.shown);
    }
    hide(): void {
      this.shown.isHidden = true;
    }
  },
}));

beforeEach(() => {
  shared.notices.length = 0;
});

const t = noticeI18n("en");

interface SetupOptions {
  execute?: () => Promise<string>;
  app?: unknown;
  isSecondBrainEnabled?: boolean;
}

/** 명령을 등록한 가짜 호스트. 도구 실행은 execute 가 맡는다. 색인은 비어 있다. */
function setup({ execute = async () => "", app = {}, isSecondBrainEnabled = false }: SetupOptions = {}) {
  const commands = new Map<string, Command>();
  const executeMock = vi.fn(execute);
  const host = {
    app,
    settings: { ...DEFAULT_SETTINGS, language: "en", secondBrain: { ...DEFAULT_SETTINGS.secondBrain, enabled: isSecondBrainEnabled } },
    indexer: { getEntries: () => [] },
    toolExecutor: { execute: executeMock },
    addCommand: (command: Command) => {
      commands.set(command.id, command);
      return command;
    },
  } as unknown as SecondBrainCommandHost;
  registerSecondBrainCommands(host);
  const run = (id: string): Promise<unknown> => Promise.resolve(commands.get(id)?.callback?.());
  return { execute: executeMock, run };
}

/** 밖에서 끝낼 수 있는 도구 실행 */
function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

describe("Second Brain 명령의 도구 실행", () => {
  it("도는 동안 진행 알림을 띄워 두고, 끝나면 닫은 뒤 결과를 알린다", async () => {
    // 합성·대조는 LLM 을 수십 초 부른다. 예전에는 끝날 때까지 아무 표시가 없어 멈춘 줄 알았다.
    const job = deferred();
    const { run } = setup({ execute: () => job.promise });

    const running = run("second-brain-update-index");
    expect(shared.notices).toEqual([{ message: t.sbToolRunning("update_index"), timeout: 0, isHidden: false }]);

    job.resolve("Index updated");
    await running;
    expect(shared.notices).toEqual([
      { message: t.sbToolRunning("update_index"), timeout: 0, isHidden: true },
      { message: "Index updated", timeout: 10000, isHidden: false },
    ]);
  });

  it("같은 도구가 도는 중에 다시 부르면 겹쳐 돌리지 않고 알린다. 끝나면 다시 돌릴 수 있다", async () => {
    // 겹쳐 돌면 같은 노트를 두 번 쓰고 LLM 비용도 두 배가 된다.
    const job = deferred();
    const { execute, run } = setup({ execute: () => job.promise });

    const first = run("second-brain-update-index");
    await run("second-brain-update-index");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(shared.notices.map((notice) => notice.message)).toContain(t.sbToolAlreadyRunning("update_index"));

    job.resolve("done");
    await first;
    await run("second-brain-update-index");
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("도구가 실패해도 진행 알림을 닫고, 다시 돌릴 수 있다", async () => {
    const job = deferred();
    const { execute, run } = setup({ execute: () => job.promise });

    const running = run("second-brain-update-index");
    job.reject(new Error("boom"));
    await running;
    expect(shared.notices).toEqual([
      { message: t.sbToolRunning("update_index"), timeout: 0, isHidden: true },
      { message: t.toolFailed("update_index", "boom"), timeout: 10000, isHidden: false },
    ]);

    await run("second-brain-update-index");
    expect(execute).toHaveBeenCalledTimes(2);
  });
});

/** 지식 공백 명령이 쓰는 볼트. 만든 파일만 기억하고, 연 파일을 기록한다. */
function gapVault(unresolvedLinks: Record<string, Record<string, number>>) {
  const files = new Map<string, TFile>();
  const openFile = vi.fn(async (_file: TFile) => {});
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      createFolder: async () => {},
      create: async (path: string) => {
        const file = Object.assign(new TFile(), { path });
        files.set(path, file);
        return file;
      },
    },
    metadataCache: { unresolvedLinks },
    workspace: { getLeaf: () => ({ openFile }) },
  };
  return { app, openFile };
}

describe("지식 공백 명령", () => {
  const reportPath = `${DEFAULT_SETTINGS.secondBrain.wikiFolder}/${GAP_REPORT_FILE}`;

  it("공백을 찾으면 리포트를 쓴 뒤 바로 연다", async () => {
    // 예전에는 경로만 알려, 위키 폴더에서 리포트를 찾아 열어야 했다.
    const vault = gapVault({ "a.md": { "Missing Topic": 2 } });
    const { run } = setup({ app: vault.app, isSecondBrainEnabled: true });

    await run("second-brain-knowledge-gaps");

    expect(shared.notices.map((notice) => notice.message)).toEqual([t.gapsWritten(1, reportPath)]);
    expect(vault.openFile).toHaveBeenCalledTimes(1);
    expect(vault.openFile.mock.calls[0][0]).toMatchObject({ path: reportPath });
  });

  it("공백이 없으면 리포트를 열지 않는다", async () => {
    const vault = gapVault({});
    const { run } = setup({ app: vault.app, isSecondBrainEnabled: true });

    await run("second-brain-knowledge-gaps");

    expect(shared.notices.map((notice) => notice.message)).toEqual([t.gapsNone]);
    expect(vault.openFile).not.toHaveBeenCalled();
  });
});
