import { expect, it, vi } from "vitest";
import { type FakeVaultInput, makeFakeVault } from "../__mocks__/fake-vault";
import { DEFAULT_SETTINGS } from "../types";
import { type ProtectionDisplay, protectionDisplay } from "./protection";
import { scanProtectedPaths } from "./protection-scan";

const roots = { projects: "01. Projects", areas: "02. Areas", resources: null, archives: null };
const json = (value: unknown) => JSON.stringify(value);
async function scan(input: FakeVaultInput) {
  const fake = makeFakeVault(input);
  const result = await scanProtectedPaths(fake.app, { ownSettings: DEFAULT_SETTINGS, selfPluginId: "agent-llms", roots });
  return { fake, result, display: protectionDisplay(result.index) };
}
const folderSources = (display: ProtectionDisplay) =>
  display.folders.map((f) => [f.path, f.sources.map((s) => (s.kind === "core" ? s.feature : s.kind))]);

it("이 플러그인의 폴더 설정을 보호한다", async () => {
  const { result } = await scan({ files: ["Templates/t.md", "WebClips/w.md", "Second Brain/s.md", "Notes/n.md"] });
  expect(["Templates/t.md", "WebClips/w.md", "Second Brain/s.md"].every((p) => result.index.isLocked(p))).toBe(true);
  expect(result.index.isLocked("Notes/n.md")).toBe(false);
});

it("핵심 기능 설정의 폴더와 템플릿 노트를 보호한다", async () => {
  const { display } = await scan({
    files: ["Tpl/Daily.md", "Tpl/ZK.md", "Daily/a.md", "ZK/b.md", "Attachments/c.png"],
    config: {
      "templates.json": json({ folder: "Tpl" }),
      "daily-notes.json": json({ folder: "Daily", template: "Tpl/Daily" }),
      "zk-prefixer.json": json({ folder: "ZK", template: "Tpl/ZK" }),
      "app.json": json({ attachmentFolderPath: "Attachments" }),
    },
  });
  expect(folderSources(display)).toEqual([
    ["Attachments", ["attachments"]], ["Daily", ["daily-notes"]], ["Tpl", ["templates"]], ["ZK", ["zk-prefixer"]],
  ]);
  expect(display.files.map((f) => f.count)).toEqual([1, 1]);
});

it("첨부 파일 위치가 / 이거나 ./ 로 시작하면 보호하지 않는다", async () => {
  for (const attachmentFolderPath of ["/", "./assets", ""]) {
    const { result } = await scan({ files: ["assets/a.png"], config: { "app.json": json({ attachmentFolderPath }) } });
    expect(result.index.isLocked("assets/a.png")).toBe(false);
  }
});

it("설치된 플러그인(꺼진 것 포함)의 data.json 문자열을 모두 맞춰 본다", async () => {
  const { result } = await scan({
    files: ["YouTube Summaries/v.md", "02. Areas/재테크/소수몽키/a.md", "02. Areas/재테크/b.md"],
    config: {
      "plugins/yt/manifest.json": json({ id: "yt", name: "YouTube Summarizer" }),
      "plugins/yt/data.json": json({ output: { folder: "YouTube Summaries" }, channels: [{ dir: "02. Areas/재테크/소수몽키" }] }),
    },
  });
  expect(result.index.isLocked("YouTube Summaries/v.md")).toBe(true);
  expect(result.index.isLocked("02. Areas/재테크/소수몽키/a.md")).toBe(true);
  expect(result.index.isLocked("02. Areas/재테크/b.md")).toBe(false);
});

it("플러그인 이름과 같은 최상위 폴더를 보호하고 출처를 이름 일치로 남긴다", async () => {
  const { display } = await scan({
    files: ["excalidraw/d.md", "Excalidraw notes/x.md"],
    config: { "plugins/obsidian-excalidraw-plugin/manifest.json": json({ name: "Excalidraw" }) },
  });
  expect(display.folders).toEqual([{ path: "excalidraw", sources: [{ kind: "plugin-name", name: "Excalidraw" }] }]);
});

it("P.A.R.A 루트와 볼트 루트를 가리키는 값은 보호하지 않는다", async () => {
  const { result } = await scan({
    files: ["01. Projects/p/a.md"],
    config: { "plugins/projects/data.json": json({ projects: [{ path: "01. Projects" }], root: "/" }) },
  });
  expect(result.index.isLocked("01. Projects/p/a.md")).toBe(false);
});

it("읽지 못한 플러그인은 건너뛰고, 로그에는 id 만 남긴다", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { result } = await scan({
    files: ["Inbox/a.md"],
    config: {
      "plugins/broken/data.json": '{"apiKey": "sk-secret-123", ',
      "plugins/ok/data.json": json({ folder: "Inbox" }),
    },
  });
  expect(result.unreadablePlugins).toBe(1);
  expect(result.index.isLocked("Inbox/a.md")).toBe(true);
  const output = JSON.stringify(logged.mock.calls.map((args) => args.map(String)));
  expect(output).toContain("broken");
  expect(output).not.toContain("sk-secret");
  logged.mockRestore();
});

it("정해진 설정 파일만 읽는다 (workspace.json, 플러그인의 다른 파일, 이 플러그인의 data.json 은 읽지 않는다)", async () => {
  const { fake, result } = await scan({
    files: ["Notes/a.md"],
    config: {
      "workspace.json": json({ main: { folder: "Notes" } }),
      "plugins/x/cache.json": json({ folder: "Notes" }),
      "plugins/x/data.json": json({}),
      "plugins/agent-llms/data.json": json({ lastFolder: "Notes" }),
    },
  });
  expect(result.index.isLocked("Notes/a.md")).toBe(false);
  expect(fake.readConfigPaths).toContain("plugins/x/data.json");
  for (const path of fake.readConfigPaths) {
    expect(path).toMatch(/^(app|templates|daily-notes|zk-prefixer)\.json$|^plugins\/(?!agent-llms\/)[^/]+\/(manifest|data)\.json$/);
  }
});

it("새 노트 폴더를 찾는다. 볼트 루트나 P.A.R.A 루트면 없는 것으로 본다", async () => {
  const run = async (app: Record<string, string>) =>
    (await scan({ files: ["Inbox/a.md", "02. Areas/b.md"], config: { "app.json": json(app) } })).result.newNoteFolder;
  expect(await run({ newFileLocation: "folder", newFileFolderPath: "Inbox" })).toBe("Inbox");
  expect(await run({ newFileLocation: "folder", newFileFolderPath: "02. Areas" })).toBeNull();
  expect(await run({ newFileLocation: "folder", newFileFolderPath: "/" })).toBeNull();
  expect(await run({ newFileLocation: "folder", newFileFolderPath: "Missing" })).toBeNull();
  expect(await run({ newFileLocation: "current", newFileFolderPath: "Inbox" })).toBeNull();
});

it("data.json 을 읽지 못한 플러그인도 이름이 같은 폴더는 보호한다", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { result, display } = await scan({
    files: ["Fancy Tool/a.md"],
    config: {
      "plugins/fancy/manifest.json": json({ id: "fancy", name: "Fancy Tool" }),
      "plugins/fancy/data.json": '{"apiKey": "sk-secret-456", ',
    },
  });
  expect(display.folders).toEqual([{ path: "Fancy Tool", sources: [{ kind: "plugin-name", name: "Fancy Tool" }] }]);
  expect(result.unreadablePlugins).toBe(1);
  const output = JSON.stringify(logged.mock.calls.map((args) => args.map(String)));
  expect(output).toContain("fancy");
  expect(output).not.toContain("sk-secret");
  logged.mockRestore();
});
