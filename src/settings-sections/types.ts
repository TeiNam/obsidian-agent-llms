// 설정 탭 정의 타입과 섹션 빌더가 받는 도구 묶음
import type { Setting } from "obsidian";
import type { SecretIds } from "../secrets";
import type { SettingsLang } from "../settings-tab-i18n";

export type SettingRow = {
  name: string;
  desc?: string | DocumentFragment;
  searchable?: boolean;
  render: (setting: Setting) => void;
};
/** 비밀을 고르는 선언형 항목. Obsidian이 선택 UI를 그리고 setControlValue로 비밀 이름을 넘긴다. */
type SecretRow = {
  name: string;
  desc: string;
  control: { type: "secret"; key: keyof SecretIds };
};
export type SettingSection = {
  type: "group";
  heading?: string;
  items: (SettingRow | SecretRow)[];
};

/**
 * 섹션 빌더가 설정 정의를 쌓을 때 쓰는 도구 묶음.
 *
 * getSettingDefinitions()가 한 번 만들어 섹션 빌더에 차례로 넘긴다. addHeading은 새 묶음을
 * 열고 나머지는 지금 열린 묶음에 항목을 더하므로, 빌더를 부르는 순서가 곧 화면 순서다.
 */
export interface SectionContext {
  t: SettingsLang;
  /** 현재 언어에 키가 없으면 영어 레이블로 폴백한다. */
  tk: (key: string) => string;
  addHeading: (heading: string) => void;
  addDefinition: (definition: SettingRow) => void;
  addSetting: (
    name: string,
    desc: string | undefined,
    render: (setting: Setting) => void,
    searchable?: boolean,
  ) => void;
  addSecret: (name: string, desc: string, key: keyof SecretIds) => void;
}
