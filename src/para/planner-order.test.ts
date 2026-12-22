import { expect, it, vi } from "vitest";
import { makeFakeVault } from "../__mocks__/fake-vault";
import { DEFAULT_SETTINGS } from "../types";
import { findSuspects, type Suspect } from "./neighbors";
import { PARA_MAX_CLASSIFICATIONS, planParaReorganize } from "./planner";

const GROUP = "03. Resources/b";
const suspectPaths = Array.from({ length: PARA_MAX_CLASSIFICATIONS }, (_, i) => `${GROUP}/s${String(i).padStart(3, "0")}.md`);
const suspectOf = (path: string, votes: number): Suspect => ({ path, group: GROUP, candidates: [{ path: "02. Areas", votes, nearestTitles: [] }] });
const suspects = suspectPaths.map((path) => suspectOf(path, 3));

vi.mock("./neighbors", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./neighbors")>()),
  findSuspects: vi.fn(async () => ({ suspects, smallGroup: 0 })),
}));

function hostOf(files: string[]) {
  const fake = makeFakeVault({ files, folders: ["02. Areas"] });
  const converseLight = vi.fn(async (_prompt: string) => ({ text: JSON.stringify({ choice: "keep", reason: "" }) }));
  const host = {
    app: fake.app,
    settings: { ...DEFAULT_SETTINGS, language: "en" as const },
    manifest: { id: "agent-llms" },
    indexer: { getEntries: () => [] },
    aiClient: { converseLight },
  };
  return { host, prompts: () => converseLight.mock.calls.map(([prompt]) => prompt) };
}

it("의심 노트는 표가 많은 순, 같으면 코드 단위 경로순으로 묻는다", async () => {
  const files = [`${GROUP}/b.md`, `${GROUP}/B.md`, `${GROUP}/a.md`, `${GROUP}/z.md`];
  vi.mocked(findSuspects).mockResolvedValueOnce({
    suspects: [suspectOf(files[0], 3), suspectOf(files[1], 3), suspectOf(files[2], 3), suspectOf(files[3], 5)],
    smallGroup: 0,
  });
  const { host, prompts } = hostOf(files);
  await planParaReorganize(host, { signal: new AbortController().signal });
  const asked = prompts().map((prompt) => files.find((file) => prompt.includes(`Path: ${file}\n`)));
  expect(asked).toEqual([files[3], files[1], files[2], files[0]]);
});

it("의심 노트가 한도를 채워도 자리 없는 노트는 먼저 판단한다", async () => {
  const { host, prompts } = hostOf([...suspectPaths, "root.md"]);
  const result = await planParaReorganize(host, { signal: new AbortController().signal });
  expect(result.kind).toBe("plan");
  expect(prompts()).toHaveLength(PARA_MAX_CLASSIFICATIONS);
  expect(prompts().some((prompt) => prompt.includes("Path: root.md"))).toBe(true);
});
