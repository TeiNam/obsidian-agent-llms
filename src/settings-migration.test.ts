import { describe, it, expect } from "vitest";
import { dropRemovedSettings } from "./settings-migration";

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

  it("입력 객체는 바꾸지 않는다", () => {
    const loaded = { todoFolder: "ToDo" };
    dropRemovedSettings(loaded);
    expect(loaded).toEqual({ todoFolder: "ToDo" });
  });
});
