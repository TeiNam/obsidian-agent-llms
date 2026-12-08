// 설정 탭 섹션: AI 자격증명·모델·생성 설정 (settings-tab.ts에서 분리)
import { Platform } from "obsidian";
import type { GeminiSettingTab } from "../settings-tab";
import type { BedrockAuthMode, EffortLevel } from "../types";
import { resolveBedrockAuthMode } from "../bedrock-auth";
// clampMaxTokens: maxTokens 입력 범위 보정
import { activeChatModelId, clampEffort, clampMaxTokens, effortLevels } from "../provider-utils";
import { SystemPromptModal } from "../modals/system-prompt-modal";
import type { SectionContext } from "./types";

export function addCredentialSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, tk, addHeading, addDefinition, addSecret } = ctx;
  // 조건부 자격증명 필드: 백엔드에 따라 다른 필드 표시
  if (tab.plugin.settings.aiBackend === "gemini") {
    // Gemini API 설정
    addHeading(t.awsAuth);

    addSecret(t.apiKey, t.apiKeyDesc, "geminiApiKeySecret");
  } else if (tab.plugin.settings.aiBackend === "bedrock") {
    addBedrockCredentialSettings(tab, ctx);
  } else if (tab.plugin.settings.aiBackend === "openai") {
    // OpenAI 자격증명 설정 (Req 12.1): API 키(마스킹) + 선택적 base URL
    addHeading(tk("openaiAuth"));

    addSecret(tk("openaiApiKey"), tk("openaiApiKeyDesc"), "openaiApiKeySecret");

    // 선택적 base URL — onChange에서 형식 검증, 실패 시 Notice + 이전 유효값 유지 (Req 2.10)
    addDefinition(tab.addBaseUrlSetting(
      tk("openaiBaseUrl"),
      tk("openaiBaseUrlDesc"),
      tk("openaiBaseUrlPlaceholder"),
      () => tab.plugin.settings.openaiBaseUrl,
      (v) => { tab.plugin.settings.openaiBaseUrl = v; },
      tk("baseUrlInvalid")
    ));
  } else if (tab.plugin.settings.aiBackend === "ollama") {
    // Ollama 서버 설정 (Req 12.2): 서버 base URL (API 키 없음)
    addHeading(tk("ollamaServer"));

    // 서버 base URL — onChange에서 형식 검증, 실패 시 Notice + 이전 유효값 유지 (Req 2.10)
    addDefinition(tab.addBaseUrlSetting(
      tk("ollamaBaseUrl"),
      tk("ollamaBaseUrlDesc"),
      tk("ollamaBaseUrlPlaceholder"),
      () => tab.plugin.settings.ollamaBaseUrl,
      (v) => { tab.plugin.settings.ollamaBaseUrl = v; },
      tk("baseUrlInvalid")
    ));
  }
}

export function addModelSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, tk, addHeading, addDefinition, addSetting } = ctx;
  // 조건부 모델 설정: 백엔드별 모델 드롭다운 표시
  addHeading(t.modelSettings);

  if (tab.plugin.settings.aiBackend === "gemini") {
    // Gemini 채팅 모델 드롭다운
    addSetting(t.chatModel, t.chatModelDesc, (setting) => {
      setting
        .addDropdown((dropdown) => {
          // 현재 설정값을 기본 옵션으로 추가
          const current = tab.plugin.settings.chatModel;
          dropdown.addOption(current, current);
          dropdown.setValue(current);
          dropdown.onChange(async (value) => {
            tab.plugin.settings.chatModel = value;
            // 모델이 바뀌면 effort 허용 집합이 달라지므로 저장값을 보정한다.
            tab.plugin.settings.effort = clampEffort(
              "gemini",
              value,
              tab.plugin.settings.effort
            );
            await tab.plugin.saveSettings();
            // effort 항목 노출/옵션이 모델에 따라 바뀌므로 탭을 다시 그린다.
            tab.update();
          });
          // 비동기로 모델 목록 로드 후 드롭다운 갱신
          void (async () => {
            try {
              const models = await tab.plugin.aiClient.listModels();
              dropdown.selectEl.empty();
              for (const m of models) {
                dropdown.addOption(m.modelId, m.modelName || m.modelId);
              }
              dropdown.setValue(tab.plugin.settings.chatModel);
            } catch {
              // 모델 로드 실패 시 현재값 유지
            }
          })();
        });
    });

    // Gemini 임베딩 모델
    addSetting(t.embeddingModel, t.embeddingModelDesc, (setting) => {
      setting
        .addText((text) =>
          text
            .setPlaceholder("text-embedding-004")
            .setValue(tab.plugin.settings.embeddingModel)
            .onChange(async (value) => {
              tab.plugin.settings.embeddingModel = value;
              await tab.plugin.saveSettings();
            })
        );
    });
  } else if (tab.plugin.settings.aiBackend === "bedrock") {
    // Bedrock 채팅 모델 드롭다운
    addSetting(t.bedrockChatModelLabel, t.bedrockChatModelDesc, (setting) => {
      setting
        .addDropdown((dropdown) => {
          const current = tab.plugin.settings.bedrockChatModel;
          if (current) {
            dropdown.addOption(current, current);
          }
          dropdown.setValue(current);
          dropdown.onChange(async (value) => {
            tab.plugin.settings.bedrockChatModel = value;
            // 모델이 바뀌면 effort 허용 집합이 달라지므로 저장값을 보정한다.
            tab.plugin.settings.effort = clampEffort(
              "bedrock",
              value,
              tab.plugin.settings.effort
            );
            await tab.plugin.saveSettings();
            // effort 항목 노출/옵션이 모델에 따라 바뀌므로 탭을 다시 그린다.
            tab.update();
          });
          // 비동기로 모델 목록 로드 후 드롭다운 갱신
          void (async () => {
            try {
              const models = await tab.plugin.aiClient.listModels();
              // 빈 목록이면 기존 옵션을 지우지 않는다. 목록 조회는 컨트롤 플레인
              // 권한을 요구하므로(API 키 인증 등에서 실패 가능) 지워버리면 이미
              // 설정된 모델까지 선택 불가가 된다.
              if (models.length === 0) return;
              dropdown.selectEl.empty();
              for (const m of models) {
                dropdown.addOption(m.modelId, m.modelName || m.modelId);
              }
              // 저장된 모델이 목록에 없으면 옵션으로 추가해 선택을 유지한다.
              const saved = tab.plugin.settings.bedrockChatModel;
              if (saved && !models.some((m) => m.modelId === saved)) {
                dropdown.addOption(saved, saved);
              }
              dropdown.setValue(saved);
            } catch {
              // 모델 로드 실패 시 현재값 유지
            }
          })();
        });
    });

    // Bedrock 임베딩 모델 드롭다운
    addSetting(t.bedrockEmbeddingModelLabel, t.bedrockEmbeddingModelDesc, (setting) => {
      setting
        .addDropdown((dropdown) => {
          const current = tab.plugin.settings.bedrockEmbeddingModel;
          if (current) {
            dropdown.addOption(current, current);
          }
          dropdown.setValue(current);
          dropdown.onChange(async (value) => {
            tab.plugin.settings.bedrockEmbeddingModel = value;
            await tab.plugin.saveSettings();
          });
          // 비동기로 임베딩 모델 목록 로드 후 드롭다운 갱신 (kind="embedding")
          void (async () => {
            try {
              const models = await tab.plugin.aiClient.listModels("embedding");
              // 빈 목록/오류 시 현재값 유지 (Req 7.9)
              if (!models || models.length === 0) return;
              const cur = tab.plugin.settings.bedrockEmbeddingModel;
              dropdown.selectEl.empty();
              for (const m of models) {
                dropdown.addOption(m.modelId, m.modelName || m.modelId);
              }
              // 현재 설정 ID가 목록에 없으면 현재값을 옵션으로 추가하여 선택 유지 (Req 7.9.1)
              if (cur && !models.some((m) => m.modelId === cur)) {
                dropdown.addOption(cur, cur);
              }
              dropdown.setValue(cur);
            } catch {
              // 모델 로드 실패 시 현재값 유지
            }
          })();
        });
    });
  } else if (tab.plugin.settings.aiBackend === "openai") {
    // OpenAI 채팅/임베딩 모델 드롭다운 (Req 12.1, 12.3)
    addDefinition(tab.addProviderModelDropdown(
      tk("openaiChatModel"),
      tk("openaiChatModelDesc"),
      () => tab.plugin.settings.openaiChatModel,
      (v) => { tab.plugin.settings.openaiChatModel = v; },
      "chat",
      tk("modelIdPlaceholder")
    ));
    addDefinition(tab.addProviderModelDropdown(
      tk("openaiEmbeddingModel"),
      tk("openaiEmbeddingModelDesc"),
      () => tab.plugin.settings.openaiEmbeddingModel,
      (v) => { tab.plugin.settings.openaiEmbeddingModel = v; },
      "embedding",
      tk("modelIdPlaceholder")
    ));
  } else if (tab.plugin.settings.aiBackend === "ollama") {
    // Ollama 채팅/임베딩 모델 드롭다운 (Req 12.2, 12.3)
    addDefinition(tab.addProviderModelDropdown(
      tk("ollamaChatModel"),
      tk("ollamaChatModelDesc"),
      () => tab.plugin.settings.ollamaChatModel,
      (v) => { tab.plugin.settings.ollamaChatModel = v; },
      "chat"
    ));
    addDefinition(tab.addProviderModelDropdown(
      tk("ollamaEmbeddingModel"),
      tk("ollamaEmbeddingModelDesc"),
      () => tab.plugin.settings.ollamaEmbeddingModel,
      (v) => { tab.plugin.settings.ollamaEmbeddingModel = v; },
      "embedding"
    ));
  }
}

export function addGenerationSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // 생성 설정
  addHeading(t.genSettings);

  addSetting(t.maxTokens, t.maxTokensDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("4096")
          .setValue(String(tab.plugin.settings.maxTokens))
          .onChange(async (value) => {
            const num = parseInt(value, 10);
            if (Number.isNaN(num)) return;
            // 허용 범위([1, 200000])로 보정한다. 비정상적으로 큰 값이 API에
            // 그대로 전달돼 비용/오류가 발생하는 것을 방지한다.
            const clamped = clampMaxTokens(num);
            tab.plugin.settings.maxTokens = clamped;
            await tab.plugin.saveSettings();
            // 입력값이 보정됐으면 표시값도 보정 결과로 동기화한다.
            if (clamped !== num) {
              text.setValue(String(clamped));
            }
          })
      );
  });

  // 추론 강도(effort). temperature를 대체하는 파라미터로, 현재 백엔드·모델이
  // 허용하는 값만 노출한다. 지원 모델이 없으면(예: Ollama) 항목 자체를 숨긴다.
  const effortProvider = tab.plugin.settings.aiBackend;
  const effortModelId = activeChatModelId(tab.plugin.settings);
  const allowedEfforts = effortLevels(effortProvider, effortModelId);
  if (allowedEfforts.length > 0) {
    // 저장값이 허용 집합을 벗어나면 먼저 보정해 확정한다. 표시값만 보정하면
    // 사용자가 드롭다운을 건드리지 않는 한 허용 밖 값이 요청에 실린다.
    const effort = clampEffort(effortProvider, effortModelId, tab.plugin.settings.effort);
    addSetting(t.effortLabel, t.effortDesc, (setting) => {
      if (effort !== tab.plugin.settings.effort) {
        tab.plugin.settings.effort = effort;
        void tab.plugin.saveSettings();
      }
      setting.addDropdown((dropdown) => {
        for (const level of allowedEfforts) dropdown.addOption(level, level);
        dropdown.setValue(effort);
        dropdown.onChange(async (value) => {
          tab.plugin.settings.effort = value as EffortLevel;
          await tab.plugin.saveSettings();
        });
      });
    });
  }

  addSetting(t.systemPrompt, t.systemPromptDesc, (setting) => {
    setting
      .addButton((btn) =>
        btn.setButtonText(t.systemPromptEdit).onClick(() => {
          new SystemPromptModal(tab.app, tab.plugin, t).open();
        })
      );
  });
}

/**
 * Bedrock 자격증명: 인증 방식 탭(PC) + 고른 방식의 입력 칸 + 리전.
 * 탭이 실제 인증 방식을 정한다(BedrockClient 는 고른 방식으로만 인증). 모바일은 API 키만 보인다.
 */
function addBedrockCredentialSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting, addSecret } = ctx;
  const settings = tab.plugin.settings;
  addHeading("AWS Bedrock");

  const mode = resolveBedrockAuthMode(settings, Platform.isDesktopApp);
  if (Platform.isDesktopApp) {
    addBedrockAuthTabs(tab, ctx, mode);
  } else {
    addSetting(t.bedrockAuthModeLabel, t.bedrockMobileApiKeyOnly, () => {});
  }

  if (mode === "profile") {
    addBedrockProfileFields(tab, ctx);
  } else {
    addSecret(t.bedrockApiKeyLabel, t.bedrockApiKeyDesc, "bedrockApiKeySecret");
  }

  addSetting(t.awsRegionLabel, t.awsRegionDesc, (setting) => {
    setting.addText((text) =>
      text
        .setPlaceholder(t.awsRegionPlaceholder)
        .setValue(settings.awsRegion)
        .onChange(async (value) => {
          settings.awsRegion = value.trim() || "us-east-1";
          await tab.plugin.saveSettings();
          // 리전 변경 시 모델 목록 재로드 예약
          tab.scheduleModelReload();
        })
    );
  });
}

/** 인증 방식 탭. 누른 탭을 저장하고 화면을 다시 그려 그 방식의 입력 칸만 보인다. */
function addBedrockAuthTabs(tab: GeminiSettingTab, ctx: SectionContext, mode: BedrockAuthMode): void {
  const { t, addSetting } = ctx;
  const tabs: [BedrockAuthMode, string][] = [
    ["profile", t.bedrockAuthTabProfile],
    ["apiKey", t.bedrockAuthTabApiKey],
  ];
  addSetting(t.bedrockAuthModeLabel, t.bedrockAuthModeDesc, (setting) => {
    for (const [value, label] of tabs) {
      setting.addButton((button) => {
        button.setButtonText(label);
        if (value === mode) button.setCta();
        button.onClick(async () => {
          if (value === mode) return;
          tab.plugin.settings.bedrockAuthMode = value;
          await tab.plugin.saveSettings();
          tab.update();
          tab.scheduleModelReload();
        });
      });
    }
  });
}

/** 프로필 탭의 입력 칸: Roles Anywhere → SSO 순서로 시도한다(PC 전용). */
function addBedrockProfileFields(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addSetting } = ctx;
  const profileFields = [
    ["bedrockRolesAnywhereProfile", t.bedrockRolesAnywhereProfileLabel, t.bedrockRolesAnywhereProfileDesc],
    ["bedrockSsoProfile", t.bedrockSsoProfileLabel, t.bedrockSsoProfileDesc],
  ] as const;
  for (const [field, label, desc] of profileFields) {
    addSetting(label, desc, (setting) => {
      setting.addText((text) =>
        text
          .setPlaceholder(t.bedrockProfilePlaceholder)
          .setValue(tab.plugin.settings[field])
          .onChange(async (value) => {
            tab.plugin.settings[field] = value.trim();
            await tab.plugin.saveSettings();
            tab.scheduleModelReload();
          })
      );
    });
  }
}
