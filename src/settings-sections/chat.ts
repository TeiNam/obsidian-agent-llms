// 설정 탭 섹션: 모양·대화 (settings-tab.ts에서 분리)
import { Notice } from "obsidian";
import type { GeminiSettingTab } from "../settings-tab";
import { forEachChatView } from "../chat-view-hooks";
import type { SectionContext } from "./types";

export function addAppearanceSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // 사용자 경험 설정
  // === 모양 (Appearance) ===
  addHeading(t.secAppearance);

  addSetting(t.chatFontSize, t.chatFontSizeDesc, (setting) => {
    setting
      .addText((text) => {
        text.inputEl.type = "number";
        text.inputEl.min = "10";
        text.inputEl.max = "24";
        text.setValue(String(tab.plugin.settings.chatFontSize));
        text.onChange(async (value) => {
          const parsed = parseInt(value, 10);
          if (!Number.isFinite(parsed)) return; // 빈/잘못된 입력 무시
          const clamped = Math.max(10, Math.min(24, parsed));
          tab.plugin.settings.chatFontSize = clamped;
          await tab.plugin.saveSettings();
          // 열려있는 채팅 뷰에 즉시 반영
          forEachChatView(tab.app, (view) => view.applyFontSize?.());
          // 범위를 벗어난 입력은 보정된 값으로 표시 갱신
          if (clamped !== parsed) text.setValue(String(clamped));
        });
      });
  });

  addSetting(t.greeting, t.greetingDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setValue(tab.plugin.settings.welcomeGreeting)
          .onChange(async (value) => {
            tab.plugin.settings.welcomeGreeting = value;
            await tab.plugin.saveSettings();
          })
      );
  });
}

export function addChatSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // === 대화 (Chat) ===
  addHeading(t.secChat);

  addSetting(t.autoAttach, t.autoAttachDesc, (setting) => {
    setting
      .addToggle((toggle) =>
        toggle
          .setValue(tab.plugin.settings.autoAttachActiveNote)
          .onChange(async (value) => {
            tab.plugin.settings.autoAttachActiveNote = value;
            await tab.plugin.saveSettings();
          })
      );
  });

  addSetting(t.persistChat, t.persistChatDesc, (setting) => {
    setting
      .addToggle((toggle) =>
        toggle
          .setValue(tab.plugin.settings.persistChat)
          .onChange(async (value) => {
            tab.plugin.settings.persistChat = value;
            await tab.plugin.saveSettings();
          })
      );
  });

  addSetting(t.confirmToolExecution, t.confirmToolExecutionDesc, (setting) => {
    setting
      .addToggle((toggle) =>
        toggle
          .setValue(tab.plugin.settings.confirmToolExecution)
          .onChange(async (value) => {
            tab.plugin.settings.confirmToolExecution = value;
            await tab.plugin.saveSettings();
          })
      );
  });

  addSetting(t.clearHistory, t.clearHistoryDesc, (setting) => {
    setting
      .addButton((btn) => {
        btn.setDestructive();
        btn
          .setButtonText(t.clearHistoryBtn)
          .onClick(async () => {
            await tab.plugin.clearAllSessions();
            // 열려있는 채팅 뷰도 초기화
            forEachChatView(tab.app, (view) => void view.clearChat?.());
            new Notice(t.clearHistoryConfirm);
          });
      });
  });
}
