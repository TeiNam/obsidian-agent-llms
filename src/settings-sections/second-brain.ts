// 설정 탭 섹션: Second Brain (settings-tab.ts에서 분리)
import type { GeminiSettingTab } from "../settings-tab";
// Second Brain 설정 정규화 (Req 1.4, 1.5): onChange 시점 값 보정에 사용
import { normalizeSecondBrainSettings } from "../types";
import { FolderSuggestModal } from "../modals/folder-suggest-modal";
import { voidAsync } from "../async-utils";
import { repoFileUrl } from "../branding";
import type { SectionContext } from "./types";

export function addSecondBrainSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // === Second Brain Layer 설정 (Req 12.1, 12.2) ===
  // 옵트인 능동 지식 레이어. enabled가 false면 어떤 자동 변경도 일어나지 않는다.
  addHeading(t.secondBrain);

  // 사용 방법: 처음 쓰는 사람이 켜기 전에 순서를 본다. 자세한 문서는 GitHub 에서 연다.
  addSetting(t.secondBrainGuide, t.secondBrainGuideDesc, (setting) => {
    setting.addButton((btn) =>
      btn.setButtonText(t.secondBrainGuideButton).onClick(() => {
        window.open(repoFileUrl(t.secondBrainGuideFile));
      })
    );
  });

  // 기능 활성화 토글 (Req 1.1, 12.1)
  addSetting(t.secondBrainEnabled, t.secondBrainEnabledDesc, (setting) => {
    setting
      .addToggle((toggle) =>
        toggle
          .setValue(tab.plugin.settings.secondBrain.enabled)
          .onChange(async (value) => {
            // 변경 값을 합쳐 정규화 후 동일 참조에 반영 (Req 1.4, 1.5, 12.2)
            const normalized = normalizeSecondBrainSettings({
              ...tab.plugin.settings.secondBrain,
              enabled: value,
            });
            // Object.assign으로 기존 객체를 제자리 갱신해 런타임 참조(컨텍스트)에 즉시 반영한다
            Object.assign(tab.plugin.settings.secondBrain, normalized);
            await tab.plugin.saveSettings();
          })
      );
  });

  // Wiki_Folder 경로 (Req 1.2, 1.4, 12.1)
  addSetting(t.secondBrainWikiFolder, t.secondBrainWikiFolderDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("Second Brain")
          .setValue(tab.plugin.settings.secondBrain.wikiFolder)
          .onChange(async (value) => {
            // 공백/빈 문자열은 normalize가 기본값으로 보정한다 (Req 1.4)
            const normalized = normalizeSecondBrainSettings({
              ...tab.plugin.settings.secondBrain,
              wikiFolder: value,
            });
            Object.assign(tab.plugin.settings.secondBrain, normalized);
            await tab.plugin.saveSettings();
            // 보정 결과가 입력과 다르면(공백/빈 입력) 표시값을 갱신
            if (normalized.wikiFolder !== value) text.setValue(normalized.wikiFolder);
          })
      )
      .addButton((btn) =>
        btn.setIcon("folder").setTooltip("Browse").onClick(() => {
          new FolderSuggestModal(tab.app, voidAsync(async (folder) => {
            const normalized = normalizeSecondBrainSettings({
              ...tab.plugin.settings.secondBrain,
              wikiFolder: folder,
            });
            Object.assign(tab.plugin.settings.secondBrain, normalized);
            await tab.plugin.saveSettings();
            tab.update();
          }), t.folderSelectPlaceholder).open();
        })
      );
  });

  // 스케줄러 활성화 토글 (Req 1.2, 12.1)
  addSetting(t.secondBrainScheduler, t.secondBrainSchedulerDesc, (setting) => {
    setting
      .addToggle((toggle) =>
        toggle
          .setValue(tab.plugin.settings.secondBrain.schedulerEnabled)
          .onChange(async (value) => {
            const normalized = normalizeSecondBrainSettings({
              ...tab.plugin.settings.secondBrain,
              schedulerEnabled: value,
            });
            Object.assign(tab.plugin.settings.secondBrain, normalized);
            await tab.plugin.saveSettings();
          })
      );
  });

  // 스케줄러 주기 (시간 단위, 최소 1 정수). normalize가 <1/비정수를 max(1, round(n))로 보정 (Req 1.5)
  addSetting(t.secondBrainInterval, t.secondBrainIntervalDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("24")
          .setValue(String(tab.plugin.settings.secondBrain.schedulerIntervalHours))
          .onChange(async (value) => {
            const num = parseInt(value, 10);
            if (isNaN(num)) {
              return; // 숫자가 아니면 무시 (입력 도중 상태)
            }
            // <1/비정수 → max(1, round(n)) 보정 (Req 1.5)
            const normalized = normalizeSecondBrainSettings({
              ...tab.plugin.settings.secondBrain,
              schedulerIntervalHours: num,
            });
            Object.assign(tab.plugin.settings.secondBrain, normalized);
            await tab.plugin.saveSettings();
            // 보정 결과가 입력과 다르면 표시값을 동기화
            if (normalized.schedulerIntervalHours !== num) {
              text.setValue(String(normalized.schedulerIntervalHours));
            }
          })
      );
  });
}
