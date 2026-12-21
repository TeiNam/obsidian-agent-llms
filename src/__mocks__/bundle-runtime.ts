// 실제 배포 번들을 가짜 Obsidian 위에서 띄우는 테스트 틀. 여러 테스트 파일이 같은 런타임을 쓴다.
// tsconfig·eslint 가 __mocks__ 를 빼므로 테스트 전용 코드를 여기에 둔다.
import { vi } from "vitest";
import { build } from "esbuild";
import { createRequire } from "node:module";
// @ts-expect-error 빌드 스크립트(.mjs)는 타입 선언이 없다
import { AWS_NODE_PACKAGES, NODE_BUILTINS, nodeSubbundle } from "../../esbuild-node-subbundle.mjs";
import { runInNewContext } from "node:vm";
import * as obsidian from "./obsidian";
// 실제 배포 진입점을 실행한다. 모바일에서는 Node 전역과 네이티브 require를 제공하지 않는다.
const bundle = (await build({
  entryPoints: ["src/main.ts"], bundle: true, format: "cjs", target: "chrome106",
  external: ["obsidian", "electron", ...NODE_BUILTINS], minify: true, write: false,
  plugins: [nodeSubbundle(AWS_NODE_PACKAGES)],
})).outputFiles[0].text;
const nodeRequire = createRequire(import.meta.url);

export function element(): any {
  const el: any = { parentElement: null, textContent: "" };
  for (const method of ["createDiv", "createSpan", "createEl"]) el[method] = () => element();
  for (const method of ["setText", "setAttr", "setAttribute", "appendChild", "addClass", "removeClass", "empty", "remove", "addEventListener"]) el[method] = vi.fn();
  el.classList = { add: vi.fn(), remove: vi.fn() };
  // 옵시디언의 모든 노드는 자기가 속한 창의 문서를 `doc`으로 돌려준다.
  el.doc = { createElementNS: () => element() };
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  return el;
}

/**
 * @param native PC에서 require가 돌려줄 모듈 대역 (electron, fs 등). 없는 모듈은 실제 Node 모듈을 쓴다.
 */
export function runtime(mobile = true, initial: Record<string, unknown> = {}, native: Record<string, unknown> = {}) {
  // 확인 모달 없이 도구 루프를 돌리려고 확인을 끈 채, 1회 마이그레이션을 마친 설정으로 시작한다.
  let data = { aiBackend: "gemini", confirmToolExecution: false, settingsVersion: 1, ...initial };
  const nativeLoads: string[] = [];
  // Obsidian SecretStorage: 볼트별 키체인. 값이 바뀌면 "changed"를 알린다.
  const secrets = new Map<string, string>();
  const secretListeners: Array<() => void> = [];
  const secretStorage = {
    getSecret: vi.fn((id: string) => secrets.get(id) ?? null),
    setSecret: vi.fn((id: string, value: string) => {
      secrets.set(id, value);
      for (const listener of secretListeners) listener();
    }),
    on: (_name: string, listener: () => void) => { secretListeners.push(listener); return {}; },
  };
  // 앱을 떠나면 visibilityState 가 hidden 이 된다(모바일 백그라운드, 데스크톱 최소화).
  const doc = { visibilityState: "visible" };
  // 볼트·기기별 로컬 저장소 (app.loadLocalStorage / saveLocalStorage)
  const localStorage = new Map<string, unknown>();
  const file = Object.assign(new obsidian.TFile(), { path: "note.md", basename: "note", extension: "md" });
  let note = "# 제목\n\n원문";
  const app = {
    secretStorage,
    loadLocalStorage: (key: string) => localStorage.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => { localStorage.set(key, value); },
    vault: {
      configDir: ".obsidian",
      adapter: { exists: vi.fn(async () => false), read: vi.fn(), write: vi.fn() },
      on: vi.fn(), offref: vi.fn(), getMarkdownFiles: () => [file],
      getAbstractFileByPath: (path: string) => path === file.path ? file : null,
      read: async () => note, cachedRead: async () => note,
      readBinary: async () => new TextEncoder().encode(note).buffer,
      modify: vi.fn(async (_file: unknown, value: string) => { note = value; }),
      process: vi.fn(async (_file: unknown, update: (value: string) => string) => { note = update(note); return note; }),
    },
    metadataCache: { on: vi.fn(), getFileCache: () => null, resolvedLinks: {} },
    workspace: {
      on: vi.fn(), onLayoutReady: vi.fn(), getLeavesOfType: vi.fn(() => []),
      getLeaf: vi.fn(() => ({ setViewState: vi.fn() })),
      getRightLeaf: vi.fn(() => ({ setViewState: vi.fn() })),
      revealLeaf: vi.fn(),
    },
  };
  class Plugin {
    app = app;
    loadData = async () => data;
    saveData = async (next: typeof data) => { data = next; };
    registerView = vi.fn();
    addCommand = vi.fn();
    addSettingTab = vi.fn();
    addRibbonIcon = () => element();
    addStatusBarItem = () => element();
    registerEvent = vi.fn();
    registerDomEvent = vi.fn();
    registerInterval = vi.fn();
  }
  class ItemView { app = app; }
  // 번들은 require("obsidian") 를 한 번만 부른다. instanceof 검사가 통하도록 같은 클래스를 돌려준다.
  class MarkdownView {}
  const MarkdownRenderer = { render: vi.fn() };
  // Ollama 의 /api/ps 같은 비스트리밍 요청. 쓰는 테스트가 응답을 정한다.
  const requestUrl = vi.fn(async () => ({ status: 404, json: {} }));
  const module = { exports: {} as any };
  const require = (id: string) => {
    if (id === "obsidian") return {
      ...obsidian, Plugin, ItemView, Component: class {}, MarkdownView,
      WorkspaceLeaf: class {}, MarkdownRenderer, requestUrl,
      Platform: { isMobileApp: mobile, isDesktopApp: !mobile },
      addIcon: vi.fn(), getAllTags: () => [],
    };
    nativeLoads.push(id);
    if (mobile) throw new Error(`Unavailable on mobile: ${id}`);
    return id in native ? native[id] : nodeRequire(id);
  };
  runInNewContext(bundle, {
    module, exports: module.exports, require, console,
    TextEncoder, TextDecoder, AbortController, URL, URLSearchParams, Uint8Array, setTimeout, clearTimeout, queueMicrotask,
    TransformStream, ReadableStream, WritableStream, Blob, Request, Response, Headers,
    // Buffer는 PC(Electron)에만 있는 전역이다.
    ...(mobile ? {} : { Buffer }),
    window: {
      crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval: vi.fn(() => 1),
      requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn(),
    },
    activeDocument: doc,
  });
  const plugin = new module.exports.default();
  // 동기화가 data.json 을 바꾼 상황을 흉내 낸다.
  const setData = (next: Record<string, unknown>) => { data = next as typeof data; };
  return { plugin, app, nativeLoads, secretStorage, MarkdownView, MarkdownRenderer, requestUrl, doc, data: () => data, setData };
}
