import { describe, it, expect } from "vitest";
import { CLIPPER_I18N } from "./web-clipper";

describe("CLIPPER_I18N: 볼트에 남는 요약 노트 라벨", () => {
  it("en 과 ko 의 절 제목·라벨이 다르다", () => {
    expect(CLIPPER_I18N.en.sectionKey).toBe("Key Takeaways");
    expect(CLIPPER_I18N.ko.sectionKey).toBe("핵심 요약");
    expect(CLIPPER_I18N.en.sourceLabel).not.toBe(CLIPPER_I18N.ko.sourceLabel);
    expect(CLIPPER_I18N.en.dateLabel).not.toBe(CLIPPER_I18N.ko.dateLabel);
  });
});
