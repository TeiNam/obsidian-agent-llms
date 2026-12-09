import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { I18N } from "./settings-tab-i18n";
import { repoFileUrl } from "./branding";

// 설정 화면의 문서 링크가 레포에 실제로 있는 파일을 가리키는지 확인한다 (파일 이름을 바꾸면 링크가 깨진다).
describe("설정 문서 링크", () => {
  for (const [locale, t] of Object.entries(I18N)) {
    it(`${locale}: 사용 가이드와 Second Brain 문서가 있다`, () => {
      expect(existsSync(t.readmeFile)).toBe(true);
      expect(existsSync(t.secondBrainGuideFile)).toBe(true);
    });
  }

  it("repoFileUrl 은 main 브랜치 파일 주소를 만든다", () => {
    expect(repoFileUrl("CHANGELOG.md")).toBe("https://github.com/TeiNam/obsidian-agent-llms/blob/main/CHANGELOG.md");
  });
});
