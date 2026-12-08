import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import type { CustomSkill } from "../types";
import type { SettingsLang } from "../settings-tab-i18n";
import { SKILLS } from "../skills";
import { voidAsync } from "../async-utils";

// 커스텀 스킬 추가/편집 모달 (A안)
export class SkillEditModal extends Modal {
  private plugin: GeminiAssistantPlugin;
  private t: SettingsLang;
  private existing: CustomSkill | null;
  private onSaved: () => void;

  constructor(
    app: App,
    plugin: GeminiAssistantPlugin,
    t: SettingsLang,
    existing: CustomSkill | null,
    onSaved: () => void
  ) {
    super(app);
    this.plugin = plugin;
    this.t = t;
    this.existing = existing;
    this.onSaved = onSaved;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("ba-sysprompt-modal");

    this.setTitle(this.existing ? this.t.skillModalEdit : this.t.skillModalNew);

    // 이름 입력
    contentEl.createEl("label", { text: this.t.skillNameLabel, cls: "ba-about-desc" });
    const nameInput = contentEl.createEl("input", {
      cls: "ba-skill-input",
      attr: { type: "text", placeholder: this.t.skillNamePlaceholder },
    });
    nameInput.value = this.existing?.name ?? "";

    // 설명 입력 (어떤 일을 하는지) — 세로로 조금 넉넉하게
    contentEl.createEl("label", { text: this.t.skillDescLabel, cls: "ba-about-desc" });
    const descInput = contentEl.createEl("textarea", {
      cls: "ba-skill-input",
      attr: { placeholder: this.t.skillDescPlaceholder },
    });
    descInput.rows = 4;
    descInput.value = this.existing?.description ?? "";

    // "AI로 생성하기" 버튼 — 입력창과 내용 영역 사이에 위아래 여백을 두어 분리
    const genRow = contentEl.createDiv({ cls: "ba-skill-gen-row" });
    const genBtn = genRow.createEl("button", { text: this.t.skillGenerate });

    // 내용(마크다운) 라벨 — 좌측 끝에 두되 살짝 안쪽으로 들여쓰기
    contentEl.createEl("label", {
      text: this.t.skillContentLabel,
      cls: "ba-about-desc ba-skill-content-label",
    });

    const textarea = contentEl.createEl("textarea", {
      cls: "ba-sysprompt-textarea",
      attr: { placeholder: this.t.skillContentPlaceholder },
    });
    textarea.value = this.existing?.content ?? "";
    textarea.rows = 14;

    // 생성하기: 이름 + 설명(어떤 일을 하는지)을 LLM에 전달해 스킬 본문(마크다운)을 작성
    genBtn.addEventListener("click", voidAsync(async () => {
      const name = nameInput.value.trim();
      const purpose = descInput.value.trim();
      if (!name || !purpose) {
        new Notice(this.t.skillGenerateNeedInput);
        return;
      }
      genBtn.disabled = true;
      const label = genBtn.textContent;
      genBtn.textContent = this.t.skillGenerating;
      try {
        const sys =
          "You are an expert prompt engineer. Write a concise, well-structured 'skill' instruction document in Markdown that will be injected into an AI assistant's system prompt to guide its behavior for a specific task. " +
          "Output ONLY the Markdown content with no preamble and no surrounding code fences. " +
          "Write in the same language as the user's input. " +
          "Include: an H1 title, a short 'purpose / when to apply' section, concrete actionable rules or steps, and 1-2 brief examples if helpful. Keep it focused and not overly long.";
        const user = `Skill name: ${name}\nWhat this skill should do:\n${purpose}`;
        const result = await this.plugin.aiClient.converseLight(user, sys, 2000);
        textarea.value = (result.text || "").trim();
      } catch (e) {
        new Notice(
          `${this.t.skillGenerateFailed} ${e instanceof Error ? e.message : String(e)}`
        );
      } finally {
        genBtn.disabled = false;
        if (label) genBtn.textContent = label;
      }
    }));

    const btnRow = contentEl.createDiv({ cls: "ba-sysprompt-btn-row" });
    const cancelBtn = btnRow.createEl("button", { text: this.t.skillCancel });
    cancelBtn.addEventListener("click", () => this.close());

    const saveBtn = btnRow.createEl("button", { text: this.t.skillSave, cls: "mod-cta" });
    saveBtn.addEventListener("click", voidAsync(async () => {
      const name = nameInput.value.trim();
      const content = textarea.value.trim();
      if (!name || !content) {
        new Notice(this.t.skillNameRequired);
        return;
      }
      if (this.existing) {
        // 편집: 기존 항목 갱신 (id/enabled 유지)
        this.existing.name = name;
        this.existing.description = descInput.value.trim();
        this.existing.content = content;
      } else {
        // 신규 추가: 고유 id 생성 후 enabled=true로 추가
        const id = this.makeUniqueId(name);
        this.plugin.settings.customSkills.push({
          id,
          name,
          description: descInput.value.trim(),
          content,
          enabled: true,
        });
      }
      await this.plugin.saveSettings();
      this.close();
      this.onSaved();
    }));

    window.setTimeout(() => nameInput.focus(), 50);
  }

  // 이름에서 slug형 고유 id를 생성한다(중복 시 -2, -3 ... 접미사).
  private makeUniqueId(name: string): string {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "skill";
    const existingIds = new Set([
      ...SKILLS.map((s) => s.id),
      ...this.plugin.settings.customSkills.map((s) => s.id),
    ]);
    let id = base;
    let n = 2;
    while (existingIds.has(id)) {
      id = `${base}-${n++}`;
    }
    return id;
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
