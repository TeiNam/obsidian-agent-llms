// 설정 탭 섹션: 볼트 관리·웹 클리퍼 (settings-tab.ts에서 분리)
import type { GeminiSettingTab } from "../settings-tab";
import { ParaModal } from "../modals/para-modal";
import { FolderSuggestModal } from "../modals/folder-suggest-modal";
import { voidAsync } from "../async-utils";
import type { SectionContext } from "./types";

export function addVaultSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // === 볼트 관리 (Vault) ===
  addHeading(t.secVault);

  addSetting(t.templateFolder, t.templateFolderDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("Templates")
          .setValue(tab.plugin.settings.templateFolder)
          .onChange(async (value) => {
            tab.plugin.settings.templateFolder = value.trim() || "Templates";
            await tab.plugin.saveSettings();
          })
      )
      .addButton((btn) =>
        btn.setIcon("folder").setTooltip("Browse").onClick(() => {
          new FolderSuggestModal(tab.app, voidAsync(async (folder) => {
            tab.plugin.settings.templateFolder = folder;
            await tab.plugin.saveSettings();
            tab.update();
          }), t.folderSelectPlaceholder).open();
        })
      );
  });

  // P.A.R.A 환경 설정
  addSetting(t.paraSetup, t.paraSetupDesc, (setting) => {
    setting
      .addButton((btn) =>
        btn
          .setButtonText(t.paraSetupBtn)
          .onClick(() => new ParaModal(tab.app, tab.plugin, t).open())
      );
  });
}

export function addWebClipSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // 웹 클리퍼 설정
  addHeading(t.webClip);

  addSetting(t.webClipFolder, t.webClipFolderDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("WebClips")
          .setValue(tab.plugin.settings.webClipFolder)
          .onChange(async (value) => {
            tab.plugin.settings.webClipFolder = value.trim() || "WebClips";
            await tab.plugin.saveSettings();
          })
      )
      .addButton((btn) =>
        btn.setIcon("folder").setTooltip("Browse").onClick(() => {
          new FolderSuggestModal(tab.app, voidAsync(async (folder) => {
            tab.plugin.settings.webClipFolder = folder;
            await tab.plugin.saveSettings();
            tab.update();
          }), t.folderSelectPlaceholder).open();
        })
      );
  });
}
