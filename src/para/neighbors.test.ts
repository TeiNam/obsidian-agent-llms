import { afterEach, expect, it, vi } from "vitest";
import { buildNeighborPool, findSuspects, neighborCandidates, type PoolInput } from "./neighbors";

afterEach(() => vi.restoreAllMocks());

// 3차원 벡터 대역. s 는 A/a 에 있지만 R/b 와 같은 방향이다.
const roots = { projects: "P", areas: "A", resources: "R", archives: "X" };
const V: Record<string, number[]> = {
  "A/a/a1.md": [1, 0, 0.01], "A/a/a2.md": [1, 0.01, 0], "A/a/a3.md": [1, 0, 0.02], "A/a/s.md": [0, 1, 0],
  "R/b/b1.md": [0, 1, 0.01], "R/b/b2.md": [0.01, 1, 0], "R/b/b3.md": [0, 1, 0.02], "R/b/b4.md": [0.02, 1, 0],
  "R/c/c1.md": [0.6, 0.8, 0], "R/c/c2.md": [0.6, 0.8, 0.01], "R/c/c3.md": [0.6, 0.79, 0],
};
const title = (path: string) => path.split("/").pop()!.replace(".md", "");
const entry = (path: string, embedding: number[], extra = {}) => ({ path, embedding, lastModified: 0, title: "", excerpt: "", ...extra });
const pool = (vectors = V, extra: Partial<PoolInput> = {}) =>
  buildNeighborPool({
    notes: Object.keys(vectors).map((path) => ({ path, title: title(path) })),
    entries: Object.entries(vectors).map(([path, v]) => entry(path, v)),
    roots, isLocked: () => false, newNoteFolder: null, ...extra,
  });
const open = { isCandidateGroup: () => true, isLocked: () => false };
const unit = (...xs: number[]) => Float32Array.from(xs.map((x) => x / Math.hypot(...xs)));

it("이웃 5개 중 자기 그룹이 0개이고 다른 그룹 하나에 3개 이상 몰린 노트를 의심한다", async () => {
  expect(await findSuspects(pool(), open)).toEqual({
    suspects: [{
      path: "A/a/s.md", group: "A/a",
      candidates: [
        { path: "R/b", votes: 4, nearestTitles: ["b1", "b2", "b3", "b4"] },
        { path: "R/c", votes: 1, nearestTitles: ["c1", "c2", "c3"] },
      ],
    }],
    smallGroup: 0,
  });
});

it("3표가 몰린 그룹이 후보가 될 수 없으면 의심하지 않는다", async () => {
  expect((await findSuspects(pool(), { ...open, isCandidateGroup: (g) => g !== "R/b" })).suspects).toEqual([]);
});

it("후보가 될 수 없는 그룹은 추가 후보에서도 뺀다", async () => {
  const { suspects } = await findSuspects(pool(), { ...open, isCandidateGroup: (g) => g !== "R/c" });
  expect(suspects[0].candidates.map((c) => c.path)).toEqual(["R/b"]);
});

it("보호된 노트는 의심하지 않는다", async () => {
  expect((await findSuspects(pool(), { ...open, isLocked: (p) => p === "A/a/s.md" })).suspects).toEqual([]);
});

it("보호된 하위 폴더의 노트도 근거로 쓴다", async () => {
  const moved = Object.fromEntries(Object.entries(V).map(([p, v]) => [p.replace(/^R\/b\/(b3|b4)/, "R/b/sub/$1"), v]));
  const isLocked = (p: string) => p.startsWith("R/b/sub/");
  const { suspects } = await findSuspects(pool(moved, { isLocked }), { ...open, isLocked });
  expect(suspects[0].candidates[0]).toMatchObject({ path: "R/b", votes: 4 });
});

it("풀 노트가 3개 미만인 그룹의 노트는 판단하지 않고 센다", async () => {
  const { suspects, smallGroup } = await findSuspects(pool({ ...V, "P/tiny/t1.md": [0, 1, 0.03], "P/tiny/t2.md": [1, 0, 0] }), open);
  expect(smallGroup).toBe(2);
  expect(suspects.map((s) => s.path)).not.toContain("P/tiny/t1.md");
});

it("Archives, 루트 바로 안, 새 노트 폴더 안, 볼트에 없는 색인 항목은 풀에 넣지 않는다", () => {
  const extra = { "X/old/o.md": [0, 1, 0], "A/direct.md": [0, 1, 0], "A/inbox/n.md": [0, 1, 0] };
  const p = buildNeighborPool({
    notes: Object.keys({ ...V, ...extra }).map((path) => ({ path, title: title(path) })),
    entries: [...Object.entries({ ...V, ...extra }).map(([path, v]) => entry(path, v)), entry("R/b/gone.md", [0, 1, 0])],
    roots, isLocked: () => false, newNoteFolder: "A/inbox",
  });
  expect(p.notes.map((n) => n.path).sort()).toEqual(Object.keys(V).sort());
});

it("벡터가 없거나 차원이 다른 노트는 풀에서 빼고 센다. 보호된 노트는 세지 않는다", () => {
  const p = buildNeighborPool({
    notes: [...Object.keys(V), "A/a/n1.md", "A/a/n2.md", "A/a/n3.md", "A/a/n4.md"].map((path) => ({ path, title: title(path) })),
    entries: [...Object.entries(V).map(([path, v]) => entry(path, v)), entry("A/a/n2.md", []), entry("A/a/n3.md", [1, 0])],
    roots, isLocked: (path) => path === "A/a/n4.md", newNoteFolder: null,
  });
  expect(p.noVector).toBe(3);
  expect(p.dimension).toBe(3);
});

it("needsReindex 가 켜져 있어도 벡터가 있으면 쓴다", () => {
  // 방금 옮긴 노트가 이렇다. 벡터는 멀쩡하다 (설계 §3 이동 뒤 색인).
  const p = buildNeighborPool({
    notes: [{ path: "A/a/a1.md", title: "a1" }],
    entries: [entry("A/a/a1.md", [1, 0, 0], { needsReindex: true })],
    roots, isLocked: () => false, newNoteFolder: null,
  });
  expect(p.notes).toHaveLength(1);
});

it("neighborCandidates 는 자기 그룹·3표 조건 없이 표 순서로 고른다", () => {
  expect(neighborCandidates(unit(0.6, 0.8, 0), pool(), () => true)).toEqual([
    { path: "R/c", votes: 3, nearestTitles: ["c1", "c3", "c2"] },
    { path: "R/b", votes: 2, nearestTitles: ["b4", "b2", "b1", "b3"] },
  ]);
});

it("시간을 쪼개 진행을 알리고, 중지하면 AbortError 로 멈춘다", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 100)); // 매 노트가 한 조각을 넘긴다
  const controller = new AbortController();
  const done: number[] = [];
  await expect(
    findSuspects(pool(), { ...open, signal: controller.signal, onProgress: (d) => { done.push(d); controller.abort(); } })
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(done.length).toBeGreaterThan(0);
});
