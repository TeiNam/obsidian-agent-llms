// 설정 탭 섹션: 소개·언어·AI 백엔드 선택, 정보(후원·가이드) (settings-tab.ts에서 분리)
import { Platform } from "obsidian";
import type { GeminiSettingTab } from "../settings-tab";
import type { Locale } from "../types";
import { updateBranding } from "../branding";
import { activeChatModelId, clampEffort } from "../provider-utils";
import { forEachChatView } from "../chat-view-hooks";
import type { SectionContext } from "./types";

/** 제목 없는 첫 묶음: 플러그인 소개, 언어, AI 백엔드. */
export function addGeneralSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, tk, addSetting } = ctx;
  addSetting("", tk("pluginDesc"), () => {}, false);
  if (Platform.isMobileApp) addSetting("", t.mobileInfo, () => {}, false);

  // 언어 선택
  addSetting(t.language, t.languageDesc, (setting) => {
    setting
      .addDropdown((dropdown) =>
        dropdown
          .addOption("en", "English")
          .addOption("ko", "한국어")
          .addOption("ja", "日本語")
          .setValue(tab.plugin.settings.language)
          .onChange(async (value) => {
            tab.plugin.settings.language = value as Locale;
            await tab.plugin.saveSettings();
            // MCP 연결은 설정을 참조하지 않으므로 언어를 직접 밀어준다.
            tab.plugin.mcpManager?.setLocale(value as Locale);
            // 열려있는 채팅 뷰 UI 즉시 재빌드
            forEachChatView(tab.app, (view) => void view.rebuildUI?.());
            tab.update();
          })
      );
  });

  // AI 백엔드 선택 (언어 선택 바로 아래)
  addSetting(t.aiBackendLabel, t.aiBackendDesc, (setting) => {
    setting
      .addDropdown((dropdown) =>
        dropdown
          .addOption("gemini", "Gemini")
          .addOption("bedrock", "Bedrock")
          .addOption("openai", "OpenAI")
          .addOption("ollama", "Ollama")
          .setValue(tab.plugin.settings.aiBackend)
          .onChange(async (value) => {
            // 4값 union으로 캐스팅 (Req 1.1)
            tab.plugin.settings.aiBackend = value as "bedrock" | "gemini" | "openai" | "ollama";
            // 백엔드가 바뀌면 effort 허용 집합도 달라지므로(예: Anthropic 전용 max)
            // 새 백엔드·모델 기준으로 저장값을 보정한다.
            tab.plugin.settings.effort = clampEffort(
              tab.plugin.settings.aiBackend,
              activeChatModelId(tab.plugin.settings),
              tab.plugin.settings.effort
            );
            await tab.plugin.saveSettings();
            tab.plugin.recreateAiClient();
            updateBranding(tab.plugin.settings.aiBackend);
            // 리본/뷰 헤더 아이콘을 새 백엔드 브랜딩으로 즉시 갱신한다.
            // refreshBranding이 열린 뷰를 rebuildUI(→onOpen→preloadModels)하므로,
            // 헤더 아이콘 갱신과 새 백엔드 모델 목록 재로드가 한 번에 처리된다.
            tab.plugin.refreshBranding();
            tab.update(); // 설정 탭 UI 재렌더링 (표시 필드 집합 갱신 — Req 12.5)
          })
      );
  });
}

export function addAboutSettings(ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // 정보: 후원·사용자 가이드
  addHeading(t.about);

  // 후원 배너
  addSetting(t.sponsorLabel, undefined, (setting) => {
    const sponsorRow = setting.settingEl;
    sponsorRow.empty();
    sponsorRow.addClass("ba-about-sponsor");
    sponsorRow.createSpan({ text: t.sponsorLabel });
    const sponsorLink = sponsorRow.createEl("a", {
      href: "https://buymeacoffee.com/teinam",
    });
    sponsorLink.setAttr("target", "_blank");
    sponsorLink.createEl("img", {
      attr: {
        src: "https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png",
        alt: "Buy Me A Coffee",
        height: "36",
      },
      cls: "ba-sponsor-img",
    });
  }, false);

  // 사용자 가이드 — 후원 배너 아래에 둔다.
  addSetting(t.readmeLabel, undefined, (setting) => {
    const readmeRow = setting.settingEl;
    readmeRow.empty();
    readmeRow.addClass("ba-about-readme");
    const readmeLink = readmeRow.createEl("a", {
      text: t.readmeLabel,
      cls: "ba-readme-link",
    });
    readmeLink.addEventListener("click", (e) => {
      e.preventDefault();
      window.open(`https://github.com/teinam/obsidian-agent-llms/blob/main/${t.readmeFile}`);
    });
  }, false);
}
