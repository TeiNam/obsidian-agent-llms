import { describe, it, expect } from "vitest";
import {
  dropRemovedSettings,
  enableToolConfirmationOnce,
  isUpdateNoticeDue,
  replaceRetiredEmbeddingModel,
} from "./settings-migration";
import { SETTINGS_VERSION, UPDATE_NOTICE_VERSION } from "./types";

describe("dropRemovedSettings: 없앤 기능의 설정 키", () => {
  it("To-Do·아카이브 설정과 읽지 않던 키를 버리고 나머지는 그대로 둔다", () => {
    // 지우지 않으면 저장할 때마다 data.json 에 다시 쓰여 영원히 남는다.
    const loaded = {
      language: "ko",
      todoFolder: "ToDo",
      todoTemplateName: "Daily To-Do",
      todoArchiveFolder: "ToDo/Archive",
      todoArchiveDays: 7,
      plannerFolder: "Daily Planner",
      timeboxTemplateName: "TimeBox Daily",
      archiveCleanDays: 90,
      archiveCleanFolder: "ToDo/Archive",
      webClipModel: "gemini-3.1-flash-lite",
    };

    expect(dropRemovedSettings(loaded)).toEqual({ language: "ko" });
  });

  it("1.0.5 에 없앤 최대 토큰 설정도 버린다", () => {
    expect(dropRemovedSettings({ language: "ko", maxTokens: 32000 })).toEqual({ language: "ko" });
  });

  it("입력 객체는 바꾸지 않는다", () => {
    const loaded = { todoFolder: "ToDo" };
    dropRemovedSettings(loaded);
    expect(loaded).toEqual({ todoFolder: "ToDo" });
  });
});

describe("enableToolConfirmationOnce: 노트를 바꾸는 도구의 실행 확인", () => {
  // 예전 기본값 false 가 data.json 에 저장돼 있어, 사용자가 끈 것과 구별할 수 없다.
  it("버전 표시가 없는 설정의 false 를 한 번 켜고 안내 대상으로 알린다", () => {
    const result = enableToolConfirmationOnce({ language: "ko", confirmToolExecution: false });

    expect(result.settings).toEqual({ language: "ko", confirmToolExecution: true, settingsVersion: SETTINGS_VERSION });
    expect(result.hasEnabledToolConfirmation).toBe(true);
  });

  it("이미 켜져 있으면 버전만 남기고 안내하지 않는다", () => {
    const result = enableToolConfirmationOnce({ confirmToolExecution: true });

    expect(result.settings).toEqual({ confirmToolExecution: true, settingsVersion: SETTINGS_VERSION });
    expect(result.hasEnabledToolConfirmation).toBe(false);
  });

  it("새로 설치한 볼트(빈 설정)는 켜진 상태로 시작하고 안내하지 않는다", () => {
    const result = enableToolConfirmationOnce({});

    expect(result.settings.confirmToolExecution).toBe(true);
    expect(result.hasEnabledToolConfirmation).toBe(false);
  });

  it("한 번 옮긴 뒤 사용자가 끈 값은 그대로 둔다", () => {
    const loaded = { confirmToolExecution: false, settingsVersion: SETTINGS_VERSION };
    const result = enableToolConfirmationOnce(loaded);

    expect(result.settings).toBe(loaded);
    expect(result.hasEnabledToolConfirmation).toBe(false);
  });

  it("입력 객체는 바꾸지 않는다", () => {
    const loaded = { confirmToolExecution: false };
    enableToolConfirmationOnce(loaded);
    expect(loaded).toEqual({ confirmToolExecution: false });
  });
});

describe("isUpdateNoticeDue: 업데이트 안내 창을 띄울 사용자", () => {
  it("1.0.0 이전에서 올라온 설정(버전 표시 없음)에는 띄운다", () => {
    expect(isUpdateNoticeDue({ language: "ko" })).toBe(true);
  });

  it("1.0.0 에서 올라온 설정(안내 버전 기록 없음)에도 띄운다", () => {
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION })).toBe(true);
  });

  it("1.0.1 안내를 본 설정에는 1.0.2 안내를 한 번 더 띄운다", () => {
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION, lastUpdateNotice: "1.0.1" })).toBe(true);
  });

  it("1.0.2 안내를 본 설정에는 1.0.5 안내를 한 번 더 띄운다", () => {
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION, lastUpdateNotice: "1.0.2" })).toBe(true);
  });

  it("1.0.5 안내를 본 설정에는 1.0.6 안내를 한 번 더 띄운다", () => {
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION, lastUpdateNotice: "1.0.5" })).toBe(true);
  });

  it("1.0.6 안내를 본 설정에는 1.1.0 안내를 한 번 더 띄운다", () => {
    expect(UPDATE_NOTICE_VERSION).toBe("1.1.0");
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION, lastUpdateNotice: "1.0.6" })).toBe(true);
  });

  it("이미 이번 안내를 본 설정에는 띄우지 않는다", () => {
    expect(isUpdateNoticeDue({ settingsVersion: SETTINGS_VERSION, lastUpdateNotice: UPDATE_NOTICE_VERSION })).toBe(false);
  });

  it("처음 설치해 저장된 설정이 없으면 띄우지 않는다", () => {
    expect(isUpdateNoticeDue(null)).toBe(false);
  });
});

describe("replaceRetiredEmbeddingModel: 종료된 Gemini 임베딩 모델", () => {
  it("text-embedding-004 는 gemini-embedding-2 로 바꾸고 바꿨다고 알린다", () => {
    const result = replaceRetiredEmbeddingModel({ embeddingModel: "text-embedding-004", language: "ko" });
    expect(result.settings).toEqual({ embeddingModel: "gemini-embedding-2", language: "ko" });
    expect(result.hasChanged).toBe(true);
  });

  it("다른 모델이나 값이 없으면 그대로 둔다", () => {
    const loaded = { embeddingModel: "gemini-embedding-001" };
    expect(replaceRetiredEmbeddingModel(loaded)).toEqual({ settings: loaded, hasChanged: false });
    expect(replaceRetiredEmbeddingModel({})).toEqual({ settings: {}, hasChanged: false });
  });
});
