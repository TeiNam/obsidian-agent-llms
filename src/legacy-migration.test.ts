import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { BRANDING } from "./branding";
import { LegacyDataMigration } from "./legacy-migration";

// 자격증명 파일은 볼트 밖(Electron userData)에 있다. 이 테스트는 볼트 안 파일만 본다.
vi.mock("./safe-storage", () => ({ migrateCredentialsFile: vi.fn(() => false) }));

const CONFIG_DIR = ".obsidian";
const LEGACY_SETTINGS = `${CONFIG_DIR}/plugins/bedrock-assistant/data.json`;
const NEW_PLUGIN_DIR = `${CONFIG_DIR}/plugins/${BRANDING.pluginId}`;
const NEW_SETTINGS = `${NEW_PLUGIN_DIR}/data.json`;
const LEGACY_INDEX = ".bedrock-assistant-index.json";

function vaultWith(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial));
  const adapter = {
    exists: vi.fn(async (path: string) => files.has(path)),
    read: vi.fn(async (path: string) => {
      const data = files.get(path);
      if (data === undefined) throw new Error(`없는 파일: ${path}`);
      return data;
    }),
    write: vi.fn(async (path: string, data: string) => {
      files.set(path, data);
    }),
    mkdir: vi.fn(async () => {}),
  };
  const app = { vault: { adapter, configDir: CONFIG_DIR } } as unknown as App;
  return { app, files, adapter };
}

describe("LegacyDataMigration", () => {
  it("1단계는 예전 설정만 새 플러그인 폴더로 복사한다", async () => {
    const { app, files, adapter } = vaultWith({ [LEGACY_SETTINGS]: '{"old":true}', [LEGACY_INDEX]: "색인" });

    await new LegacyDataMigration(app).copySettingsFiles();

    expect(files.get(NEW_SETTINGS)).toBe('{"old":true}');
    expect(adapter.mkdir).toHaveBeenCalledWith(NEW_PLUGIN_DIR);
    expect(files.has(BRANDING.files.index)).toBe(false);
  });

  it("2단계는 볼트 데이터만 복사하고 설정 파일은 만들지 않는다", async () => {
    // 설정은 1단계만 다룬다. 2단계도 다루면 1단계가 실패한 뒤 사용자가 고친 설정을 예전 내용으로 덮을 수 있다.
    const { app, files } = vaultWith({ [LEGACY_SETTINGS]: '{"old":true}', [LEGACY_INDEX]: "색인" });

    await new LegacyDataMigration(app).copyVaultDataFiles();

    expect(files.get(BRANDING.files.index)).toBe("색인");
    expect(files.has(NEW_SETTINGS)).toBe(false);
  });
});
