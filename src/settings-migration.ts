// 저장된 설정(data.json)을 현재 버전에 맞추는 순수 함수 모음.
// DEFAULT_SETTINGS 와 병합하기 전의 원본에 적용한다.

import { SETTINGS_VERSION, UPDATE_NOTICE_VERSION } from "./types";

/**
 * 기능과 함께 없앤 설정 키.
 * 1.0.0: To-Do·아카이브·플래너 기능을 뺐고, 읽는 곳이 없던 webClipModel 을 지웠다.
 * 1.0.5: 최대 토큰 설정을 없앴다. 채팅은 모델의 최대 출력까지 답한다.
 */
const REMOVED_SETTING_KEYS: readonly string[] = [
  "todoFolder",
  "todoTemplateName",
  "todoArchiveFolder",
  "todoArchiveDays",
  "plannerFolder",
  "timeboxTemplateName",
  "archiveCleanDays",
  "archiveCleanFolder",
  "webClipModel",
  "maxTokens",
];

/**
 * 없앤 기능의 설정 키를 뺀 새 객체를 돌려준다.
 * 그대로 두면 저장할 때마다 data.json 에 다시 쓰여 영원히 남는다.
 */
export function dropRemovedSettings(loaded: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(loaded).filter(([key]) => !REMOVED_SETTING_KEYS.includes(key))
  );
}

export interface ToolConfirmationMigration {
  settings: Record<string, unknown>;
  /** 꺼져 있던 확인을 이번에 켰다. 사용자에게 알린다. */
  hasEnabledToolConfirmation: boolean;
}

/**
 * 버전 표시가 없는(1.0.0 이전) 설정이면 도구 실행 확인을 켠다.
 *
 * 예전 기본값 false 가 data.json 에 그대로 저장돼 있어, 사용자가 끈 것과 구별할 수 없다.
 * 그래서 한 번만 켜고 버전을 남긴다. 그 뒤에 사용자가 다시 끄면 그대로 둔다.
 */
export function enableToolConfirmationOnce(loaded: Record<string, unknown>): ToolConfirmationMigration {
  if (typeof loaded.settingsVersion === "number" && loaded.settingsVersion >= SETTINGS_VERSION) {
    return { settings: loaded, hasEnabledToolConfirmation: false };
  }
  return {
    settings: { ...loaded, confirmToolExecution: true, settingsVersion: SETTINGS_VERSION },
    hasEnabledToolConfirmation: loaded.confirmToolExecution === false,
  };
}

/**
 * 업데이트 안내 창을 띄울 사용자인지. 저장된 설정이 있는데 이번 안내 버전을 본 기록이 없으면 그렇다.
 * 처음 설치한 사용자(저장된 설정 없음)는 바뀐 것을 겪지 않았으므로 제외한다.
 */
export function isUpdateNoticeDue(loaded: Record<string, unknown> | null): boolean {
  return loaded !== null && loaded.lastUpdateNotice !== UPDATE_NOTICE_VERSION;
}

/** 종료된 임베딩 모델과 그 후속 모델. text-embedding-004 는 2026-01-14 에 종료됐다. */
const RETIRED_EMBEDDING_MODELS: Record<string, string> = { "text-embedding-004": "gemini-embedding-2" };

export interface EmbeddingModelMigration {
  settings: Record<string, unknown>;
  /** 모델을 바꿨다. 벡터가 달라지므로 저장하고 재색인 안내가 뜬다. */
  hasChanged: boolean;
}

/** 종료돼 더는 임베딩을 만들지 못하는 Gemini 임베딩 모델을 후속 모델로 바꾼 새 객체를 돌려준다. */
export function replaceRetiredEmbeddingModel(loaded: Record<string, unknown>): EmbeddingModelMigration {
  const current = loaded.embeddingModel;
  const replacement = typeof current === "string" ? RETIRED_EMBEDDING_MODELS[current] : undefined;
  if (!replacement) return { settings: loaded, hasChanged: false };
  return { settings: { ...loaded, embeddingModel: replacement }, hasChanged: true };
}
