import { describe, expect, it } from "vitest";
import { makeFakeVault } from "../__mocks__/fake-vault";
import { DEFAULT_SETTINGS } from "../types";
import {
  buildProtectionIndex,
  isWithinFolder,
  matchSettingValue,
  ownFolderSettings,
  protectionDisplay,
  settingStrings,
  vaultPathsOf,
} from "./protection";

const vault = (files: string[]) => vaultPathsOf(makeFakeVault({ files }).app as any);

describe("vaultPathsOf", () => {
  it("볼트 루트는 폴더로 맞추지 않는다", () => {
    const v = vault(["a.md", "Dir/b.md"]);
    expect(v.folder("")).toBeNull();
    expect(v.folder("/")).toBeNull();
    expect(v.folder("Dir")).toBe("Dir");
  });
});

describe("isWithinFolder", () => {
  it("경로 경계로 비교한다", () => {
    expect(isWithinFolder("A/b.md", "A")).toBe(true);
    expect(isWithinFolder("A", "A")).toBe(true);
    expect(isWithinFolder("AB/b.md", "A")).toBe(false);
  });
});

describe("matchSettingValue", () => {
  it("값 그대로, <값>.md, {{ 앞부분 순서로 볼트 경로에 맞춘다", () => {
    const v = vault(["Journal/2026-12-22.md", "Home.md", "Templates/Daily.md"]);
    expect(matchSettingValue(" /Journal/ ", v)).toEqual([{ path: "Journal", isFolder: true }]);
    expect(matchSettingValue("Home", v)).toEqual([{ path: "Home.md", isFolder: false }]);
    expect(matchSettingValue("Templates/Daily.md", v)).toEqual([{ path: "Templates/Daily.md", isFolder: false }]);
    expect(matchSettingValue("Journal/{{date:YYYY}}", v)).toEqual([{ path: "Journal", isFolder: true }]);
  });

  it("빈 값, 볼트 루트, 볼트에 없는 값은 맞추지 않는다", () => {
    const v = vault(["a.md"]);
    for (const raw of ["", "  ", "/", "{{date}}", "sk-secret-123"]) expect(matchSettingValue(raw, v)).toEqual([]);
  });

  it("대소문자는 구분한다", () => {
    expect(matchSettingValue("journal", vault(["Journal/a.md"]))).toEqual([]);
  });

  it("설정 값(NFC)과 볼트 경로(NFD)가 달라도 맞추고 볼트의 실제 경로를 돌려준다", () => {
    const nfd = "02. Areas/재테크".normalize("NFD");
    expect(matchSettingValue("02. Areas/재테크", vault([`${nfd}/a.md`]))).toEqual([{ path: nfd, isFolder: true }]);
  });

  it("폴더와 파일에 모두 맞으면 둘 다 돌려준다", () => {
    expect(matchSettingValue("Home", vault(["Home.md", "Home/a.md"]))).toEqual([
      { path: "Home", isFolder: true },
      { path: "Home.md", isFolder: false },
    ]);
  });
});

describe("settingStrings / ownFolderSettings", () => {
  it("중첩된 객체와 배열의 문자열을 모두 모은다", () => {
    expect(settingStrings({ a: "x", b: [1, "y", { c: "z" }], d: null })).toEqual(["x", "y", "z"]);
  });

  it("이 플러그인 설정에서는 키가 Folder 로 끝나는 문자열만 모은다 (API 키는 건드리지 않는다)", () => {
    expect(ownFolderSettings(DEFAULT_SETTINGS).sort()).toEqual(["Second Brain", "Templates", "WebClips"]);
  });
});

describe("buildProtectionIndex", () => {
  const yt = { kind: "plugin", name: "YouTube Summarizer" } as const;
  const index = buildProtectionIndex(
    [
      { path: "YouTube Summaries", isFolder: true, source: yt },
      { path: "02. Areas/재테크/소수몽키", isFolder: true, source: yt },
      { path: "Home.md", isFolder: false, source: { kind: "plugin", name: "Homepage" } },
      { path: "01. Projects", isFolder: true, source: { kind: "plugin", name: "Projects" } },
    ],
    ["01. Projects"]
  );

  it("보호 폴더 안의 노트와 보호 파일은 잠근다. 경로 경계로 비교한다", () => {
    expect(index.isLocked("YouTube Summaries/a.md")).toBe(true);
    expect(index.isLocked("Home.md")).toBe(true);
    expect(index.isLocked("YouTube Summaries 2/a.md")).toBe(false);
  });

  it("보호 경로를 품은 폴더는 폴더째 옮기지 못하지만, 그 폴더로 노트를 넣는 것은 막지 않는다", () => {
    expect(index.containsProtected("02. Areas/재테크")).toBe(true);
    expect(index.isLocked("02. Areas/재테크")).toBe(false);
  });

  it("무시할 경로(P.A.R.A 루트)를 가리키는 값은 보호로 치지 않는다", () => {
    expect(index.isLocked("01. Projects/x/a.md")).toBe(false);
    expect(index.entries.map((entry) => entry.path)).not.toContain("01. Projects");
  });
});

describe("protectionDisplay", () => {
  it("폴더는 경로마다 출처를 한 번씩 모으고, 파일은 출처마다 개수만 센다", () => {
    const recent = { kind: "plugin", name: "Recent Files" } as const;
    const notes = Array.from({ length: 300 }, (_, i) => ({ path: `n${i}.md`, isFolder: false, source: recent }));
    const display = protectionDisplay(
      buildProtectionIndex(
        [
          { path: "Templates", isFolder: true, source: { kind: "self" } },
          { path: "Templates", isFolder: true, source: { kind: "core", feature: "templates" } },
          { path: "Templates", isFolder: true, source: { kind: "self" } },
          ...notes,
        ],
        []
      )
    );
    expect(display).toEqual({
      folders: [{ path: "Templates", sources: [{ kind: "self" }, { kind: "core", feature: "templates" }] }],
      files: [{ source: recent, count: 300 }],
    });
  });
});
