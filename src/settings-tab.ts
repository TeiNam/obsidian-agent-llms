import { App, Notice, PluginSettingTab, Setting, type TextComponent } from "obsidian";
import type GeminiAssistantPlugin from "./main";
import type { SecretIds } from "./secrets";
import { I18N } from "./settings-tab-i18n";
// OpenAI/Ollama base URL 검증 (Req 2.10): onChange 시점 형식 검증에 사용
// embeddingSignature: 임베딩 구성 변경 감지
import { isValidBaseUrl, clampEffort, embeddingSignature } from "./provider-utils";
import type { SectionContext, SettingRow, SettingSection } from "./settings-sections/types";
import { addAboutSettings, addGeneralSettings } from "./settings-sections/general";
import { addCredentialSettings, addGenerationSettings, addModelSettings } from "./settings-sections/provider";
import { addAppearanceSettings, addChatSettings } from "./settings-sections/chat";
import { addVaultSettings, addWebClipSettings } from "./settings-sections/vault";
import { addGraphRagSettings } from "./settings-sections/graph-rag";
import { addSecondBrainSettings } from "./settings-sections/second-brain";
import { addMcpSettings, addSkillSettings } from "./settings-sections/skills-mcp";

// 레이블은 settings-tab-i18n.ts 에 있다. 기존 import 경로(./settings-tab)도 그대로 쓰게 다시 내보낸다.
export { I18N };

// 설정 탭
export class GeminiSettingTab extends PluginSettingTab {
  plugin: GeminiAssistantPlugin;
  // 자격증명 변경 시 모델 목록 재로드 디바운스 타이머
  private credentialDebounceTimer: number | null = null;
  // 탭 오픈 시점의 임베딩 구성 시그니처. 탭을 닫을 때 변경 여부를 비교해
  // 재인덱싱 안내를 띄운다. (항목은 재렌더로 여러 번 그려지므로 최초 1회만 기록)
  private embeddingSignatureSnapshot: string | null = null;

  constructor(app: App, plugin: GeminiAssistantPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // 자격증명 변경 후 모델 목록 재로드 (디바운스 1.5초)
  // 섹션 빌더(settings-sections/)가 부르므로 private 이 아니다. addBaseUrlSetting·addProviderModelDropdown 도 같다.
  scheduleModelReload(): void {
    if (this.credentialDebounceTimer) {
      window.clearTimeout(this.credentialDebounceTimer);
    }
    this.credentialDebounceTimer = window.setTimeout(() => {
      this.credentialDebounceTimer = null;
      this.update();
    }, 1500);
  }

  /**
   * 선언형 control(비밀 선택)이 고른 값을 저장한다.
   *
   * 기본 구현은 plugin.settings를 그대로 data.json에 쓰므로, 메모리에 있는 키 값까지
   * 저장된다. 플러그인의 saveSettings를 거쳐 키 값을 뺀 설정만 저장하게 한다.
   */
  async setControlValue(key: string, value: unknown): Promise<void> {
    // 선택을 지우면 null이 온다.
    (this.plugin.settings as unknown as Record<string, unknown>)[key] = value ?? "";
    this.plugin.refreshApiKeys();
    await this.plugin.saveSettings();
    this.scheduleModelReload();
  }

  /** 검색 등록 시에도 호출되므로 정의 수집 중에는 DOM·네트워크·저장을 실행하지 않는다. */
  getSettingDefinitions(): SettingSection[] {
    let section: SettingSection = { type: "group", items: [] };
    const sections = [section];
    const addHeading = (heading: string): void => {
      section = { type: "group", heading, items: [] };
      sections.push(section);
    };
    const addDefinition = (definition: SettingRow): void => {
      section.items.push({
        ...definition,
        render: (setting) => {
          if (this.embeddingSignatureSnapshot === null) {
            this.embeddingSignatureSnapshot = embeddingSignature(this.plugin.settings);
          }
          definition.render(setting);
        },
      });
    };
    const addSetting = (
      name: string,
      desc: string | undefined,
      render: (setting: Setting) => void,
      searchable = true,
    ): void => addDefinition({ name, desc, render, searchable });
    const addSecret = (name: string, desc: string, key: keyof SecretIds): void => {
      section.items.push({ name, desc, control: { type: "secret", key } });
    };
    const lang = this.plugin.settings.language;
    const t = I18N[lang] || I18N.en;
    // 현재 언어에 키가 없으면 영어 레이블로 폴백한다.
    const tk = (key: string): string => {
      const cur = (I18N[lang] as Record<string, unknown>)[key];
      if (typeof cur === "string") return cur;
      const en = (I18N.en as Record<string, unknown>)[key];
      return typeof en === "string" ? en : "";
    };

    const ctx: SectionContext = { t, tk, addHeading, addDefinition, addSetting, addSecret };

    // 화면에 그려지는 순서대로 쌓는다.
    addGeneralSettings(this, ctx);
    addCredentialSettings(this, ctx);
    addModelSettings(this, ctx);
    addGenerationSettings(this, ctx);
    addAppearanceSettings(this, ctx);
    addChatSettings(this, ctx);
    addVaultSettings(this, ctx);
    addGraphRagSettings(this, ctx);
    addSecondBrainSettings(this, ctx);
    addWebClipSettings(this, ctx);
    addSkillSettings(this, ctx);
    addMcpSettings(this, ctx);
    addAboutSettings(ctx);
    return sections;
  }

  // base URL 입력 설정 추가 (OpenAI/Ollama 공용)
  // onChange에서 isValidBaseUrl로 형식을 검증하여, 유효하지 않으면 Notice 오류를 띄우고
  // 값을 Settings_Store에 영속하지 않는다(이전 유효값 유지 — Req 2.10).
  addBaseUrlSetting(
    name: string,
    desc: string,
    placeholder: string,
    getCurrent: () => string,
    setValue: (v: string) => void,
    invalidMsg: string,
  ): SettingRow {
    return {
      name,
      desc,
      render: (setting) => {
        setting.addText((text) => {
          text.setPlaceholder(placeholder).setValue(getCurrent());
          // 입력을 마쳤을 때(포커스 이동·Enter) 한 번만 검사·저장한다. 글자마다 하면 입력 중인
          // 주소("https://api.open")로 모델 목록을 요청해 API 키가 그 주소로 가고, 형식이 틀린
          // 중간값마다 오류 알림이 뜬다.
          const commit = async (): Promise<void> => {
            const trimmed = text.getValue().trim();
            // 형식 검증 실패 시: 영속하지 않고 이전 유효값 유지 (Req 2.10)
            if (!isValidBaseUrl(trimmed)) {
              new Notice(invalidMsg);
              return;
            }
            setValue(trimmed);
            await this.plugin.saveSettings();
            // base URL 변경 시 모델 목록 재로드 예약
            this.scheduleModelReload();
          };
          text.inputEl.addEventListener("change", () => void commit());
        });
      },
    };
  }

  /**
   * 설정 탭이 닫힐 때 호출된다(Obsidian 라이프사이클).
   * 탭 오픈 시점 대비 임베딩 구성(백엔드 또는 임베딩 모델)이 바뀌었고 기존 인덱스가
   * 비어있지 않으면(=무력화될 벡터가 존재하면) 재인덱싱 안내 Notice를 1회 띄운다.
   * 드롭다운/텍스트 입력/백엔드 전환을 단일 지점에서 처리하여 타이핑 중 중복 알림을 방지한다.
   */
  hide(): void {
    if (this.credentialDebounceTimer !== null) {
      window.clearTimeout(this.credentialDebounceTimer);
      this.credentialDebounceTimer = null;
    }
    const snapshot = this.embeddingSignatureSnapshot;
    // 다음 오픈을 위해 스냅샷을 초기화한다.
    this.embeddingSignatureSnapshot = null;
    if (snapshot === null) return;

    const nextSignature = embeddingSignature(this.plugin.settings);
    if (snapshot === nextSignature) return;
    if ((this.plugin.indexer?.size ?? 0) === 0) return;

    const lang = this.plugin.settings.language;
    const localized = (I18N[lang] as Record<string, unknown>)?.reindexNeeded;
    const msg =
      typeof localized === "string" ? localized : I18N.en.reindexNeeded;
    new Notice(msg, 10000);
  }

  // 공급자 모델 드롭다운 추가 (채팅/임베딩 공용)
  // 기존 채팅 드롭다운 패턴 재사용: 현재값을 기본 옵션으로 추가 → listModels(kind) 결과로 채움
  // → 실패/빈 목록 시 현재값 유지(Req 7.9, 12.4), 정상 목록이나 현재 ID 미존재 시에도 현재값 유지(Req 7.9.1)
  /**
   * @param typedIdPlaceholder 주면 모델 ID 를 직접 입력하는 칸을 함께 그린다(목록에 없는 모델을 쓰는 호환 서버용)
   */
  addProviderModelDropdown(
    name: string,
    desc: string,
    getCurrent: () => string,
    setValue: (v: string) => void,
    kind: "chat" | "embedding",
    typedIdPlaceholder?: string,
  ): SettingRow {
    return {
      name,
      desc,
      render: (setting) => {
        let idInput: TextComponent | null = null;
        setting.addDropdown((dropdown) => {
          // 현재 설정값을 기본 옵션으로 추가
          const current = getCurrent();
          if (current) {
            dropdown.addOption(current, current);
          }
          dropdown.setValue(current);
          dropdown.onChange(async (value) => {
            idInput?.setValue(value);
            await this.saveModelId(kind, setValue, value);
            // effort 항목 노출/옵션이 모델에 따라 바뀌므로 탭을 다시 그린다.
            if (kind === "chat") this.update();
          });
          // 비동기로 모델 목록 로드 후 드롭다운 갱신
          void (async () => {
            try {
              const models = await this.plugin.aiClient.listModels(kind);
              // 빈 목록이면 현재값 유지 (Req 7.9, 12.4)
              if (!models || models.length === 0) {
                return;
              }
              dropdown.selectEl.empty();
              const cur = getCurrent();
              let hasCurrent = false;
              for (const m of models) {
                dropdown.addOption(m.modelId, m.modelName || m.modelId);
                if (m.modelId === cur) hasCurrent = true;
              }
              // 정상 목록이지만 현재 설정 ID가 목록에 없으면 현재값을 옵션으로 유지 (Req 7.9.1)
              if (cur && !hasCurrent) {
                dropdown.addOption(cur, cur);
              }
              dropdown.setValue(cur);
            } catch {
              // 모델 로드 실패 시 현재값 유지 (Req 7.9, 12.4)
            }
          })();
          if (typedIdPlaceholder === undefined) return;
          // 입력하는 동안에는 탭을 다시 그리지 않는다(입력칸 포커스가 사라진다). 목록에 없는 ID 면
          // 드롭다운은 빈 선택으로 보인다.
          setting.addText((text) => {
            idInput = text;
            text.setPlaceholder(typedIdPlaceholder).setValue(getCurrent()).onChange(async (value) => {
              const id = value.trim();
              if (id === "") return;
              dropdown.setValue(id);
              await this.saveModelId(kind, setValue, id);
            });
          });
        });
      },
    };
  }

  /** 모델 ID 를 저장한다. 채팅 모델이 바뀌면 effort 허용 집합이 달라지므로 저장값을 보정한다. */
  private async saveModelId(kind: "chat" | "embedding", setValue: (v: string) => void, id: string): Promise<void> {
    setValue(id);
    if (kind === "chat") {
      this.plugin.settings.effort = clampEffort(this.plugin.settings.aiBackend, id, this.plugin.settings.effort);
    }
    await this.plugin.saveSettings();
  }
}
