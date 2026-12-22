import { expect, it, vi } from "vitest";
import { type FakeVaultInput, makeFakeVault } from "../__mocks__/fake-vault";
import { DEFAULT_SETTINGS, type Locale } from "../types";
import { type ParaHost, type ParaPhase, type ParaProgress, planParaReorganize } from "./planner";

// Task 5 의 배치를 실제 루트 이름으로 옮긴 것
const VECTORS: Record<string, number[]> = {
  "02. Areas/a/a1.md": [1, 0, 0.01], "02. Areas/a/a2.md": [1, 0.01, 0], "02. Areas/a/a3.md": [1, 0, 0.02], "02. Areas/a/s.md": [0, 1, 0],
  "03. Resources/b/b1.md": [0, 1, 0.01], "03. Resources/b/b2.md": [0.01, 1, 0], "03. Resources/b/b3.md": [0, 1, 0.02], "03. Resources/b/b4.md": [0.02, 1, 0],
  "03. Resources/c/c1.md": [0.6, 0.8, 0], "03. Resources/c/c2.md": [0.6, 0.8, 0.01], "03. Resources/c/c3.md": [0.6, 0.79, 0],
};
const choose = (choice: string) => JSON.stringify({ choice, reason: "because" });
type Reply = (prompt: string, call: number) => string | Error;
function setup(input: FakeVaultInput & { vectors?: Record<string, number[]>; language?: Locale }, reply: Reply) {
  const vectors = input.vectors ?? {};
  const fake = makeFakeVault({ ...input, files: [...(input.files ?? []), ...Object.keys(vectors)] });
  let call = 0;
  const converseLight = vi.fn(async (prompt: string) => {
    const r = reply(prompt, call++);
    if (r instanceof Error) throw r;
    return { text: r };
  });
  const host = {
    app: fake.app,
    settings: { ...DEFAULT_SETTINGS, language: input.language ?? "en" },
    manifest: { id: "agent-llms" },
    indexer: { getEntries: () => Object.entries(vectors).map(([path, embedding]) => ({ path, embedding, lastModified: 0, title: "", excerpt: "" })) },
    aiClient: { converseLight },
  };
  return { fake, host, converseLight };
}
const run = (host: ParaHost, signal = new AbortController().signal, onProgress?: (p: ParaProgress) => void) =>
  planParaReorganize(host, { signal, onProgress });
const planOf = async (host: ParaHost) => {
  const result = await run(host);
  if (result.kind !== "plan") throw new Error(result.kind);
  return result.plan;
};
const notes = (n: number) => Array.from({ length: n }, (_, i) => `n${String(i).padStart(3, "0")}.md`);

it("한 분류에 맞는 폴더가 둘 이상이면 묻지 않고 알린다", async () => {
  const { host, converseLight } = setup({ files: ["Projects/a.md", "01. Projects/b.md"] }, () => choose("keep"));
  expect(await run(host)).toEqual({ kind: "duplicate-roots", duplicates: [{ category: "projects", folders: ["01. Projects", "Projects"] }] });
  expect(converseLight).not.toHaveBeenCalled();
});

it("처음 쓰는 볼트: 최상위 폴더와 루트 노트를 분류 루트로 보내고, 만들 루트를 알린다", async () => {
  const { host } = setup({ files: ["Inbox/a.md", "todo.md"] }, (p) => choose(p.includes("Folder: Inbox") ? "projects" : "areas"));
  const phases: ParaPhase[] = [];
  const result = await run(host, undefined, (p) => phases.push(p.phase));
  expect(result).toMatchObject({
    kind: "plan",
    plan: {
      proposals: [
        { kind: "folder", from: "Inbox", to: "01. Projects/Inbox", reason: "because" },
        { kind: "note", from: "todo.md", to: "02. Areas/todo.md", reason: "because" },
      ],
      missingRoots: ["01. Projects", "02. Areas", "03. Resources", "04. Archives"],
    },
  });
  expect(phases).toEqual(expect.arrayContaining(["folders", "notes"]));
});

it("의심 노트를 확인해 고른 그룹으로 옮기자고 한다", async () => {
  const { host, converseLight } = setup({ vectors: VECTORS }, () => choose("03. Resources/b"));
  const plan = await planOf(host);
  expect(plan.proposals).toEqual([{ kind: "note", from: "02. Areas/a/s.md", to: "03. Resources/b/s.md", reason: "because" }]);
  expect(converseLight).toHaveBeenCalledOnce();
  expect(converseLight.mock.calls[0][0]).toContain("- 03. Resources/c — nearest notes: c1; c2; c3");
});

it("keep 은 제안하지 않고 그대로 둔 수로, 허용 밖의 값(Archives 포함)은 LLM 실패로 센다", async () => {
  const { host } = setup({ files: ["a.md", "b.md"], folders: ["04. Archives"] }, (p) => choose(p.includes("Path: a.md") ? "keep" : "archives"));
  const plan = await planOf(host);
  expect(plan.proposals).toEqual([]);
  expect(plan.kept).toBe(1);
  expect(plan.skipped.llmFailed).toBe(1);
});

it("대상에 같은 이름이 있거나 이번 실행에서 이미 제안한 대상이면 건너뛴다", async () => {
  const { host } = setup(
    {
      files: ["Inbox2/a.md", "01. Projects/Inbox2/b.md", "todo.md", "Inbox/todo.md"],
      config: { "app.json": JSON.stringify({ newFileLocation: "folder", newFileFolderPath: "Inbox" }) },
    },
    (p) => choose(p.includes("Item: folder") ? "projects" : "areas")
  );
  const plan = await planOf(host);
  expect(plan.proposals.map((p) => p.from)).toEqual(["Inbox/todo.md"]);
  expect(plan.skipped.nameTaken).toBe(2);
});

it("대소문자로만 다른 이름이 대상에 있으면 이름 충돌로 센다", async () => {
  const { host } = setup({ files: ["todo.md", "02. Areas/TODO.md"] }, (p) => (p.includes("Path: todo.md") ? choose("areas") : choose("keep")));
  const plan = await planOf(host);
  expect(plan.proposals).toEqual([]);
  expect(plan.skipped.nameTaken).toBe(1);
});

it("보호된 폴더와 노트는 묻지 않는다", async () => {
  const { host, converseLight } = setup(
    { files: ["Templates/t.md", "Home.md"], config: { "plugins/homepage/data.json": JSON.stringify({ file: "Home" }) } },
    () => choose("areas")
  );
  const plan = await planOf(host);
  expect(converseLight).not.toHaveBeenCalled();
  expect(plan.protection.folders.map((f) => f.path)).toEqual(["Templates"]);
});

it("호출은 실행당 200번까지 하고, 남은 것은 한도 초과로 센다", async () => {
  const { host, converseLight } = setup({ files: notes(205) }, () => choose("keep"));
  const plan = await planOf(host);
  expect(converseLight).toHaveBeenCalledTimes(200);
  expect(plan.skipped.overLimit).toBe(5);
});

it("예외가 10번 연속 나면 멈추고, 확인하지 못한 수와 오류를 알린다", async () => {
  const { host, converseLight } = setup({ files: notes(15) }, () => new Error("503"));
  const plan = await planOf(host);
  expect(converseLight).toHaveBeenCalledTimes(10);
  expect(plan.backendStop).toEqual({ unchecked: 5 });
  expect(plan.errors).toHaveLength(10);
  expect(plan.errors[0]).toBe("n000.md: 503");
});

it("형식이 어긋난 응답은 실패로 세지만 멈추지 않는다", async () => {
  const { host, converseLight } = setup({ files: notes(15) }, (_p, call) => (call < 12 ? "not json" : choose("areas")));
  const plan = await planOf(host);
  expect(converseLight).toHaveBeenCalledTimes(15);
  expect(plan.skipped.llmFailed).toBe(12);
  expect(plan.proposals).toHaveLength(3);
  expect(plan.backendStop).toBeNull();
});

it("중지하면 제안 없이 AbortError 로 끝난다", async () => {
  const controller = new AbortController();
  const { host, converseLight } = setup({ files: notes(5) }, (_p, call) => {
    if (call === 1) controller.abort();
    return choose("keep");
  });
  await expect(run(host, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(converseLight).toHaveBeenCalledTimes(2);
});

it("루트 바로 안의 노트에는 자기 루트를 값으로 주지 않는다", async () => {
  const { host, converseLight } = setup({ files: ["02. Areas/direct.md"] }, () => choose("keep"));
  await planOf(host);
  const prompt = converseLight.mock.calls[0][0];
  expect(prompt).toContain("- projects");
  expect(prompt).toContain("- resources");
  expect(prompt).not.toContain("- areas");
});

it("벡터가 있는 자리 없는 노트는 이웃 그룹과 루트 중에서 고른다", async () => {
  const { host, converseLight } = setup({ vectors: { ...VECTORS, "todo.md": [0, 1, 0.005] } }, () => choose("keep"));
  await planOf(host);
  const prompt = converseLight.mock.calls.map(([p]) => p).find((p) => p.includes("Path: todo.md"))!;
  expect(prompt).toContain("- 03. Resources/b — nearest notes:");
  expect(prompt).toContain("- 02. Areas — areas root");
});

it("이유를 UI 언어로 쓰게 한다", async () => {
  const { host, converseLight } = setup({ files: ["todo.md"], language: "ko" }, () => choose("keep"));
  await planOf(host);
  expect(converseLight.mock.calls[0][1]).toContain("Korean");
});

it("벡터 없는 노트 수와 작은 폴더 노트 수를 넘겨준다", async () => {
  const { host } = setup(
    { files: ["02. Areas/a/nv.md"], vectors: { ...VECTORS, "03. Resources/tiny/t1.md": [1, 0, 0], "03. Resources/tiny/t2.md": [1, 0, 0.1] } },
    () => choose("keep")
  );
  const plan = await planOf(host);
  expect(plan.skipped).toMatchObject({ noVector: 1, smallGroup: 2 });
});

it("노트를 읽는 동안 중지하면 LLM 을 부르지 않고 AbortError 로 끝난다", async () => {
  const controller = new AbortController();
  const { fake, host, converseLight } = setup({ files: notes(3) }, () => choose("keep"));
  (fake.app.vault as any).cachedRead = async () => {
    controller.abort();
    return "";
  };
  await expect(run(host, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(converseLight).not.toHaveBeenCalled();
});

it("중지한 뒤 백엔드 오류가 나도 AbortError 로 끝난다", async () => {
  const controller = new AbortController();
  const { host } = setup({ files: notes(3) }, () => {
    controller.abort();
    return new Error("503");
  });
  await expect(run(host, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});
