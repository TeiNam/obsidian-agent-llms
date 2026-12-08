import { describe, it, expect } from "vitest";
import type { App } from "obsidian";
import type GeminiAssistantPlugin from "../main";
import type { CustomSkill } from "../types";
import { I18N } from "../settings-tab-i18n";
import { SKILLS } from "../skills";
import { SkillEditModal } from "./skill-edit-modal";

/** makeUniqueId 는 private 이라 테스트에서만 이 모양으로 꺼내 쓴다. */
type IdMaker = { makeUniqueId(name: string): string };

function modalWith(customIds: string[]): IdMaker {
  const customSkills: CustomSkill[] = customIds.map((id) => ({
    id, name: id, description: "", content: "", enabled: true,
  }));
  const plugin = { settings: { customSkills } } as unknown as GeminiAssistantPlugin;
  return new SkillEditModal({} as App, plugin, I18N.en, null, () => {}) as unknown as IdMaker;
}

describe("SkillEditModal: 새 스킬 id", () => {
  it("이름을 slug 로 만들고, 내장·커스텀 스킬 id 와 겹치면 -2, -3 을 붙인다", () => {
    expect(modalWith([]).makeUniqueId("  My Skill!! ")).toBe("my-skill");
    expect(modalWith([]).makeUniqueId("한국어 윤문")).toBe("한국어-윤문");
    expect(modalWith(["my-skill", "my-skill-2"]).makeUniqueId("My skill")).toBe("my-skill-3");
    expect(modalWith([]).makeUniqueId(SKILLS[0].id)).toBe(`${SKILLS[0].id}-2`);
    // 남는 글자가 없으면 기본 id 를 쓴다.
    expect(modalWith([]).makeUniqueId("!!!")).toBe("skill");
  });
});
