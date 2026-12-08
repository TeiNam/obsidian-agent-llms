// 예전 플러그인 ID의 데이터를 새 ID 경로로 복사한다.
//
// 복사이지 이동이 아니다 — 사용자가 구 버전으로 되돌려도 계속 동작해야 한다.
// 대상 파일이 이미 있으면 건너뛰므로 여러 번 실행해도 안전하다.
//
// 실패는 전부 로그만 남긴다. 마이그레이션이 실패해도 최악의 결과는 "새 파일로 시작"
// (인덱스 재생성, 자격증명 재입력)인데, 예외를 던지면 플러그인 전체가 로드에 실패해
// 사용자가 아무것도 쓸 수 없게 된다.

import { Notice, type App } from "obsidian";
import { BRANDING } from "./branding";
import { isPluginFolderTask, planMigrations, type MigrationTask } from "./migration";
import { migrateCredentialsFile } from "./safe-storage";

/**
 * 구 플러그인 ID 목록. pluginId가 agent-llms로 바뀌기 전의 값들이다.
 * 배열 순서가 우선순위다 — 같은 대상 파일에 둘 이상 후보로 걸리면 앞선 것을 택한다.
 * 최근 계보가 가장 최신 데이터를 갖고 있으므로 시간 역순으로 둔다.
 *
 * ai-assistant는 0.4.0에서 폐기했다. 커뮤니티 플러그인 레지스트리에
 * 같은 ID(qgrail/obsidian-ai-assistant)가 이미 등록돼 있어, 옵시디언 업데이터가
 * 이 플러그인 폴더를 그쪽 릴리스로 덮어써버렸다.
 */
export const LEGACY_PLUGIN_IDS = ["ai-assistant", "bedrock-assistant", "assistant-kiro"] as const;

export class LegacyDataMigration {
  // 두 단계에서 복사한 파일 수. 2단계가 끝날 때 한 번 알린다.
  private copiedCount = 0;

  constructor(private readonly app: App) {}

  /**
   * 1단계: loadSettings가 읽어야 하는 플러그인 폴더 파일(data.json·mcp.json)과 자격증명 파일.
   * loadSettings보다 먼저 기다려야 자격증명 파일이 제자리에 있는 상태로 설정을 읽는다.
   */
  async copySettingsFiles(): Promise<void> {
    const adapter = this.app.vault.adapter;
    const configDir = this.app.vault.configDir;
    try {
      // 플러그인 폴더(data.json, mcp.json)만 이 단계에서 복사하고, 볼트 루트 데이터 파일(4종)은
      // onLayoutReady의 copyVaultDataFiles로 미룬다.
      const settingsTasks = (await this.plan()).filter((t) => isPluginFolderTask(t, configDir));
      for (const task of settingsTasks) {
        try {
          const data = await adapter.read(task.from);
          // 대상 디렉터리가 없을 수 있다(플러그인 폴더).
          const dir = task.to.substring(0, task.to.lastIndexOf("/"));
          if (dir && !(await adapter.exists(dir))) {
            await adapter.mkdir(dir);
          }
          await adapter.write(task.to, data);
          this.copiedCount++;
        } catch (e) {
          console.error(`설정 마이그레이션 실패 (${task.from} → ${task.to}):`, e);
        }
      }
    } catch (e) {
      console.error("설정 파일 마이그레이션 실패:", e);
    }

    // --- 로컬 자격증명 파일 (Electron userData, 볼트 밖) ---
    try {
      if (migrateCredentialsFile(LEGACY_PLUGIN_IDS, BRANDING.pluginId)) {
        this.copiedCount++;
      }
    } catch (e) {
      console.error("자격증명 마이그레이션 실패:", e);
    }
  }

  /**
   * 2단계: 볼트 루트 데이터 파일(색인·대화·세션). loadIndex와 채팅 뷰가 읽으므로 onLayoutReady까지
   * 미뤄도 안전하다. 색인 파일은 임베딩 때문에 수십 MB일 수 있어 onload 첫 줄에서 막지 않는다.
   */
  async copyVaultDataFiles(): Promise<void> {
    const adapter = this.app.vault.adapter;
    const configDir = this.app.vault.configDir;
    try {
      // 1단계가 가져간 플러그인 폴더 태스크의 여집합으로 정의한다. startsWith(".")로 판정하면
      // 기본 configDir(".obsidian")이 점으로 시작하므로 플러그인 폴더 경로가 양쪽 단계에 모두
      // 걸리고, 1단계가 실패한 뒤 사용자가 설정을 저장하면 2단계가 그 설정을 레거시 내용으로 덮어쓴다.
      const vaultTasks = (await this.plan()).filter((t) => !isPluginFolderTask(t, configDir));
      for (const task of vaultTasks) {
        try {
          const data = await adapter.read(task.from);
          await adapter.write(task.to, data);
          this.copiedCount++;
        } catch (e) {
          console.error(`볼트 데이터 마이그레이션 실패 (${task.from} → ${task.to}):`, e);
        }
      }
    } catch (e) {
      console.error("볼트 데이터 마이그레이션 실패:", e);
    }

    // 두 단계 누적 합산이 1건 이상이면 구 파일이 남아 있음을 알린다.
    // 인덱스 파일은 임베딩 때문에 수십 MB일 수 있어 사용자가 정리하고 싶을 수 있다.
    if (this.copiedCount > 0) {
      new Notice(
        `기존 데이터 ${this.copiedCount}건을 새 플러그인 ID로 복사했습니다. ` +
          `구 파일(.bedrock-assistant-*, .assistant-kiro-*)은 남아 있으니 수동으로 지워도 됩니다.`,
        10000
      );
    }
  }

  /**
   * 복사할 파일 목록. planMigrations는 동기 exists를 요구하므로, 후보 경로의 존재 여부를 미리
   * 조회해 집합으로 만든 뒤 넘긴다. 후보 수가 적어(ID 4개 × 6경로) 일괄 조회 비용이 무시할 만하다.
   */
  private async plan(): Promise<MigrationTask[]> {
    const adapter = this.app.vault.adapter;
    const configDir = this.app.vault.configDir;
    const candidates = new Set<string>();
    for (const id of [...LEGACY_PLUGIN_IDS, BRANDING.pluginId]) {
      candidates.add(`.${id}-index.json`);
      candidates.add(`.${id}-chat.json`);
      candidates.add(`.${id}-sessions.json`);
      candidates.add(`.${id}-sessions.json.bak`);
      // data.json은 설정 전체를 담고 있어 가장 중요하다. mcp.json과 같은 폴더에 있다.
      candidates.add(`${configDir}/plugins/${id}/data.json`);
      candidates.add(`${configDir}/plugins/${id}/mcp.json`);
    }

    const existing = new Set<string>();
    for (const path of candidates) {
      try {
        if (await adapter.exists(path)) existing.add(path);
      } catch {
        // 개별 경로 조회 실패는 "없음"으로 취급한다.
      }
    }
    return planMigrations(LEGACY_PLUGIN_IDS, BRANDING.pluginId, (p) => existing.has(p), configDir);
  }
}
