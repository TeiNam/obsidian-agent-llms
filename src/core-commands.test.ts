import { describe, expect, it, vi } from "vitest";
import type { Command } from "obsidian";
import { registerCoreCommands, type CoreCommandHost } from "./core-commands";
import { noticeI18n } from "./notice-i18n";
import { DEFAULT_SETTINGS } from "./types";

function setup(isIndexing: boolean) {
  const commands = new Map<string, Command>();
  const indexer = { isIndexing, cancelIndexVault: vi.fn(() => true) };
  const host = {
    app: {},
    settings: { ...DEFAULT_SETTINGS, language: "en" },
    aiChangeLedger: {},
    indexer,
    addCommand: (command: Command) => {
      commands.set(command.id, command);
      return command;
    },
    activateView: vi.fn(),
    runVaultIndex: vi.fn(async () => ({ processed: 1, skipped: 0, errors: [], isCancelled: true })),
  } as unknown as CoreCommandHost;
  const statusTexts: string[] = [];
  const statusBarItem = { setText: (text: string) => statusTexts.push(text) } as unknown as HTMLElement;
  registerCoreCommands(host, statusBarItem);
  return { commands, indexer, statusTexts };
}

describe("볼트 인덱싱 멈추기", () => {
  it("멈추기 명령은 색인 중일 때만 보이고, 실행하면 색인을 멈춘다", () => {
    const idle = setup(false);
    expect(idle.commands.get("stop-vault-index")?.checkCallback?.(true)).toBe(false);

    const busy = setup(true);
    const stop = busy.commands.get("stop-vault-index");
    expect(stop?.checkCallback?.(true)).toBe(true);
    expect(busy.indexer.cancelIndexVault).not.toHaveBeenCalled();
    stop?.checkCallback?.(false);
    expect(busy.indexer.cancelIndexVault).toHaveBeenCalledTimes(1);
  });

  it("멈춘 볼트 인덱싱은 상태바에 완료가 아니라 멈췄다고 보여 준다", async () => {
    const { commands, statusTexts } = setup(false);

    await commands.get("index-vault")?.callback?.();

    expect(statusTexts.at(-1)).toBe(noticeI18n("en").statusIndexStopped);
  });
});
