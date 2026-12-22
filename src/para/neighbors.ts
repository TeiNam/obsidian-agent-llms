// ============================================
// P.A.R.A 이웃 풀과 의심 노트 — 순수 계산
// ============================================
// 색인에 이미 있는 노트 벡터로 "이웃이 다른 하위 폴더에 몰려 있는 노트"를 찾는다. LLM 호출은 없다.

import { throwIfAborted } from "../abort-utils";
import { createSlicePause, dot, noteVector } from "../second-brain/link-suggestions";
import type { VaultIndexEntry } from "../types";
import { isWithinFolder } from "./protection";
import type { ParaRoots } from "./roots";

export const NEIGHBOR_K = 5;
export const SUSPECT_MIN_VOTES = 3;
export const MAX_CANDIDATE_GROUPS = 3;
export const MIN_GROUP_NOTES = 3;
export const NEAREST_TITLE_LIMIT = 5;

/** 이웃을 낼 수 있는 루트. Archives 는 근거로도 후보로도 쓰지 않는다. */
const POOL_ROOTS = ["projects", "areas", "resources"] as const;

/** "<P·A·R 루트>/<바로 아래 하위 폴더>". 루트 바로 안의 노트, Archives, P.A.R.A 밖이면 null. */
export function groupOf(path: string, roots: ParaRoots): string | null {
  for (const category of POOL_ROOTS) {
    const root = roots[category];
    if (root === null || !path.startsWith(`${root}/`)) continue;
    const parts = path.slice(root.length + 1).split("/");
    return parts.length < 2 ? null : `${root}/${parts[0]}`;
  }
  return null;
}

export interface PoolNote {
  path: string;
  group: string;
  title: string;
  vector: Float32Array;
}

export interface NeighborPool {
  notes: readonly PoolNote[];
  /** 가장 많은 벡터 차원. 같으면 큰 차원. 풀이 비면 0 */
  dimension: number;
  groupSizes: ReadonlyMap<string, number>;
  /** 보호되지 않은 그룹 노트 중 벡터를 쓸 수 없는 것 (§6.4) */
  noVector: number;
}

export interface PoolInput {
  /** 볼트의 마크다운 노트 */
  notes: readonly { path: string; title: string }[];
  entries: readonly VaultIndexEntry[];
  roots: ParaRoots;
  isLocked(path: string): boolean;
  newNoteFolder: string | null;
}

/** noteVector 가 null 이거나 차원이 다르면 null. */
export function noteVectorFor(entry: VaultIndexEntry | undefined, dimension: number): Float32Array | null {
  const vector = entry ? noteVector(entry) : null;
  return vector && vector.length === dimension ? vector : null;
}

/** 가장 많은 차원. 같으면 큰 차원. 없으면 0. */
function dominantDimension(vectors: readonly (Float32Array | null)[]): number {
  const counts = new Map<number, number>();
  for (const vector of vectors) if (vector) counts.set(vector.length, (counts.get(vector.length) ?? 0) + 1);
  let best = 0;
  for (const [dimension, count] of counts) {
    const bestCount = counts.get(best) ?? 0;
    if (count > bestCount || (count === bestCount && dimension > best)) best = dimension;
  }
  return best;
}

// shortcut: 풀을 만드는 반복을 한 번에 돌려 시간을 쪼개지 않는다. 1만 노트까지는 문제없고 그 이상에서 모바일이 잠깐 멈추면 createSlicePause 로 나눈다.
export function buildNeighborPool(input: PoolInput): NeighborPool {
  const entries = new Map(input.entries.map((entry) => [entry.path, entry]));
  const grouped = input.notes.flatMap((note) => {
    const group = groupOf(note.path, input.roots);
    const isInNewNoteFolder = input.newNoteFolder !== null && isWithinFolder(note.path, input.newNoteFolder);
    if (group === null || isInNewNoteFolder) return [];
    const own = entries.get(note.path);
    return [{ note, group, vector: own ? noteVector(own) : null }];
  });
  const dimension = dominantDimension(grouped.map((item) => item.vector));

  const notes: PoolNote[] = [];
  const groupSizes = new Map<string, number>();
  let noVector = 0;
  for (const { note, group, vector } of grouped) {
    if (vector && vector.length === dimension) {
      notes.push({ path: note.path, group, title: note.title, vector });
      groupSizes.set(group, (groupSizes.get(group) ?? 0) + 1);
    } else if (!input.isLocked(note.path)) {
      noVector += 1;
    }
  }
  return { notes, dimension, groupSizes, noVector };
}

export interface CandidateGroup {
  path: string;
  votes: number;
  nearestTitles: string[];
}

export interface Suspect {
  path: string;
  group: string;
  candidates: CandidateGroup[];
}

export interface SuspectOptions {
  isCandidateGroup(group: string): boolean;
  isLocked(path: string): boolean;
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

interface Scored {
  note: PoolNote;
  score: number;
}

/** 내적 내림차순, 같으면 경로 오름차순 — 실행마다 같은 결과를 내려고 순서를 고정한다. */
function compareScored(a: Scored, b: Scored): number {
  return b.score - a.score || (a.note.path < b.note.path ? -1 : a.note.path > b.note.path ? 1 : 0);
}

/** 풀에서 vector 와 가까운 노트 상위 limit 개. skipPath 는 제외한다. */
function nearest(vector: Float32Array, notes: readonly PoolNote[], limit: number, skipPath?: string): PoolNote[] {
  const top: Scored[] = [];
  for (const note of notes) {
    if (note.path === skipPath) continue;
    const scored = { note, score: dot(vector, note.vector) };
    // 상위 limit 개만 정렬된 채로 유지한다
    if (top.length === limit && compareScored(scored, top[limit - 1]) >= 0) continue;
    top.push(scored);
    top.sort(compareScored);
    if (top.length > limit) top.pop();
  }
  return top.map((item) => item.note);
}

/** 그룹별 표. 표 내림차순, 같으면 그룹 경로 오름차순. */
function votesByGroup(neighbors: readonly PoolNote[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const { group } of neighbors) counts.set(group, (counts.get(group) ?? 0) + 1);
  return [...counts].sort(([ga, ca], [gb, cb]) => cb - ca || (ga < gb ? -1 : ga > gb ? 1 : 0));
}

function toCandidate(group: string, votes: number, vector: Float32Array, pool: NeighborPool, skipPath?: string): CandidateGroup {
  const members = pool.notes.filter((note) => note.group === group);
  const nearestTitles = nearest(vector, members, NEAREST_TITLE_LIMIT, skipPath).map((note) => note.title);
  return { path: group, votes, nearestTitles };
}

/** 이웃 5개의 그룹 중 후보가 될 수 있는 것을 표 순서로 최대 3개. 자기 그룹·3표 조건 없음(§6.6 자리 없는 노트용). */
export function neighborCandidates(
  vector: Float32Array,
  pool: NeighborPool,
  isCandidateGroup: (group: string) => boolean
): CandidateGroup[] {
  return votesByGroup(nearest(vector, pool.notes, NEIGHBOR_K))
    .filter(([group]) => isCandidateGroup(group))
    .slice(0, MAX_CANDIDATE_GROUPS)
    .map(([group, votes]) => toCandidate(group, votes, vector, pool));
}

/** 설계 §6.4. 이웃 5개 중 자기 그룹이 0개이고 후보 그룹 하나에 3표 이상 몰린 노트. */
export async function findSuspects(
  pool: NeighborPool,
  options: SuspectOptions
): Promise<{ suspects: Suspect[]; smallGroup: number }> {
  const { signal } = options;
  throwIfAborted(signal);
  const pause = createSlicePause(signal);
  const suspects: Suspect[] = [];
  let smallGroup = 0;
  // shortcut: 노트 쌍마다 내적을 구한다(O(n²·d)). 노트 1만 개·512차원이면 곱셈 약 500억 번, 수십 초다.
  //           시간을 쪼개고 중지할 수 있어 화면은 멈추지 않는다. 이보다 큰 볼트에서 기다림이 문제가 되면 근사 이웃 색인으로 바꾼다.
  for (const [done, note] of pool.notes.entries()) {
    if (await pause()) options.onProgress?.(done, pool.notes.length);
    if (options.isLocked(note.path)) continue;
    if ((pool.groupSizes.get(note.group) ?? 0) < MIN_GROUP_NOTES) {
      smallGroup += 1;
      continue;
    }
    const votes = votesByGroup(nearest(note.vector, pool.notes, NEIGHBOR_K, note.path));
    if (votes.length === 0 || votes.some(([group]) => group === note.group)) continue;
    const [top, topVotes] = votes[0];
    if (topVotes < SUSPECT_MIN_VOTES || !options.isCandidateGroup(top)) continue;
    const others = votes.slice(1).filter(([group]) => options.isCandidateGroup(group)).slice(0, MAX_CANDIDATE_GROUPS - 1);
    const candidates = [[top, topVotes] as const, ...others].map(([group, count]) =>
      toCandidate(group, count, note.vector, pool, note.path)
    );
    suspects.push({ path: note.path, group: note.group, candidates });
  }
  return { suspects, smallGroup };
}
