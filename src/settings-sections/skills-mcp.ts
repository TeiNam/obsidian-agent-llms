// 설정 탭 섹션: 스킬·MCP 서버 (settings-tab.ts에서 분리)
import { Notice, Platform } from "obsidian";
import type { GeminiSettingTab } from "../settings-tab";
import { SKILLS } from "../skills";
import { SkillEditModal } from "../modals/skill-edit-modal";
import { McpConfigModal } from "../modals/mcp-config-modal";
import type { SectionContext } from "./types";

export function addSkillSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // Obsidian 스킬 설정
  // 내장(builtin) 스킬은 항상 활성화되며 목록에 노출하지 않는다.
  // 번들 토글 스킬(예: 한국어 윤문)과 사용자 커스텀 스킬을 토글로 표시한다.
  addHeading(t.skills);

  // 1) 번들 토글 스킬 (builtin이 아닌 내장 제공 스킬)
  const bundledToggleable = SKILLS.filter((s) => !s.builtin);
  for (const skill of bundledToggleable) {
    addSetting(tab.plugin.settings.language === "ko" ? skill.name : skill.nameEn ?? skill.name, tab.plugin.settings.language === "ko" ? skill.description : skill.descriptionEn, (setting) => {
      setting
        .addToggle((toggle) =>
          toggle
            .setValue(tab.plugin.settings.enabledSkills.includes(skill.id))
            .onChange(async (value) => {
              const skills = tab.plugin.settings.enabledSkills;
              if (value && !skills.includes(skill.id)) {
                skills.push(skill.id);
              } else if (!value) {
                const idx = skills.indexOf(skill.id);
                if (idx >= 0) skills.splice(idx, 1);
              }
              await tab.plugin.saveSettings();
            })
        );
    });
  }

  // 2) 사용자 커스텀 스킬 (A안: 설정에 저장, 토글 + 편집 + 삭제)
  for (const skill of tab.plugin.settings.customSkills) {
    addSetting(skill.name || skill.id, skill.description || "", (setting) => {
      setting
        .addToggle((toggle) =>
          toggle.setValue(skill.enabled).onChange(async (value) => {
            skill.enabled = value;
            await tab.plugin.saveSettings();
          })
        )
        .addExtraButton((btn) =>
          btn
            .setIcon("pencil")
            .setTooltip(t.skillEdit)
            .onClick(() => {
              new SkillEditModal(tab.app, tab.plugin, t, skill, () => tab.update()).open();
            })
        )
        .addExtraButton((btn) =>
          btn
            .setIcon("trash")
            .setTooltip(t.skillDelete)
            .onClick(async () => {
              const idx = tab.plugin.settings.customSkills.indexOf(skill);
              if (idx >= 0) tab.plugin.settings.customSkills.splice(idx, 1);
              await tab.plugin.saveSettings();
              tab.update();
            })
        );
    });
  }

  // 3) 스킬 추가 버튼
  addSetting(t.skillAdd, t.skillAddDesc, (setting) => {
    setting
      .addButton((btn) =>
        btn.setButtonText(t.skillAdd).setCta().onClick(() => {
          new SkillEditModal(tab.app, tab.plugin, t, null, () => tab.update()).open();
        })
      );
  });
}

export function addMcpSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  if (Platform.isDesktopApp) {
    // MCP 서버 설정
    addHeading(t.mcpServers);

    addSetting(t.mcpManage, t.mcpManageDesc, (setting) => {
      setting
        .addButton((btn) =>
          btn.setButtonText(t.mcpEdit).onClick(() => {
            new McpConfigModal(tab.app, tab.plugin, () => tab.update()).open();
          })
        )
        .addButton((btn) =>
          btn.setButtonText(t.mcpStopAll).onClick(() => {
            tab.plugin.mcpManager?.disconnectAll();
            new Notice(t.mcpStopped);
            tab.update();
          })
        );
    });

    // MCP 서버 상태 리스트 (관리 버튼 아래, 들여쓰기)
    addSetting("", undefined, (setting) => {
      const mcpStatus = tab.plugin.mcpManager?.getStatus() ?? [];
      const statusEl = setting.settingEl;
      statusEl.empty();
      statusEl.addClass("ba-mcp-status-list");
      if (mcpStatus.length > 0) {
        for (const s of mcpStatus) {
          const icon = s.connected ? "🟢" : "🔴";
          statusEl.createDiv({ text: `${icon} ${s.name} — ${s.toolCount} tools` });
        }
      } else {
        statusEl.createEl("p", {
          text: t.mcpNoServers,
          cls: "setting-item-description",
        });
      }
    }, false);

    // MCP 도구 타임아웃 (MCP 서버 관리 아래에 배치, 숫자 입력 1~60초)
    addSetting(t.mcpTimeout, t.mcpTimeoutDesc, (setting) => {
      setting
        .addText((text) => {
          text.inputEl.type = "number";
          text.inputEl.min = "1";
          text.inputEl.max = "60";
          text.setValue(String(tab.plugin.settings.mcpTimeout));
          text.onChange(async (value) => {
            const parsed = parseInt(value, 10);
            if (!Number.isFinite(parsed)) return; // 빈/잘못된 입력은 무시
            const clamped = Math.max(1, Math.min(60, parsed));
            tab.plugin.settings.mcpTimeout = clamped;
            await tab.plugin.saveSettings();
            // 실행 중인 MCP 서버에 즉시 반영
            tab.plugin.mcpManager?.setTimeout(clamped);
            // 범위를 벗어난 입력은 보정된 값으로 표시 갱신
            if (clamped !== parsed) text.setValue(String(clamped));
          });
        });
    });
  }
}
