import { Modal } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import type { SettingsLang } from "../settings-tab-i18n";
import { voidAsync } from "../async-utils";

// 시스템 프롬프트 편집 모달
export class SystemPromptModal extends Modal {
  private plugin: GeminiAssistantPlugin;
  private t: SettingsLang;

  constructor(app: App, plugin: GeminiAssistantPlugin, t: SettingsLang) {
    super(app);
    this.plugin = plugin;
    this.t = t;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("ba-sysprompt-modal");

    this.setTitle(this.t.systemPrompt);

    const textarea = contentEl.createEl("textarea", {
      cls: "ba-sysprompt-textarea",
      attr: { placeholder: this.t.systemPromptPlaceholder },
    });
    textarea.value = this.plugin.settings.systemPrompt;
    textarea.rows = 16;

    const btnRow = contentEl.createDiv({ cls: "ba-sysprompt-btn-row" });

    const cancelBtn = btnRow.createEl("button", { text: this.t.systemPromptCancel });
    cancelBtn.addEventListener("click", () => this.close());

    const saveBtn = btnRow.createEl("button", {
      text: this.t.systemPromptSave,
      cls: "mod-cta",
    });
    saveBtn.addEventListener("click", voidAsync(async () => {
      this.plugin.settings.systemPrompt = textarea.value;
      await this.plugin.saveSettings();
      this.close();
    }));

    window.setTimeout(() => textarea.focus(), 50);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
