// 색인 파일 읽기·쓰기 — 백업(.bak)으로 끊긴 쓰기와 손상된 파일을 견딘다
//
// 색인은 유료 임베딩 API로 만든 수십 MB 파일이다. 예전에는 읽기에 실패해도 빈 색인으로
// 시작해 종료할 때 그 빈 색인으로 파일을 덮어썼다. 여기서는 읽기 결과를 호출자에게
// 돌려줘 "failed" 이면 저장하지 않게 하고, 쓰기는 백업부터 해 언제나 한 벌은 온전하게 둔다.

import type { FileAdapter } from "./session-recovery";

/** 색인 파일 입출력에 쓰는 adapter 부분. `vault.adapter` 가 그대로 맞는다. */
export type IndexFileAdapter = Pick<FileAdapter, "exists" | "read" | "write">;

/**
 * - missing: 원본이 없다(처음 실행). 저장해도 된다.
 * - loaded: 원본을 읽었다.
 * - recovered: 원본이 깨져 백업을 읽고 원본을 백업 내용으로 되돌렸다.
 * - failed: 원본도 백업도 읽지 못했다. 저장하면 남은 데이터를 덮어쓴다.
 */
export type IndexLoadResult = "missing" | "loaded" | "recovered" | "failed";

/** 파일을 읽어 `apply` 에 넘긴다. 받아들여지면 읽은 내용을, 아니면 null 을 돌려준다. */
async function readAccepted(
  adapter: IndexFileAdapter,
  path: string,
  apply: (data: string) => boolean,
): Promise<string | null> {
  try {
    if (!(await adapter.exists(path))) return null;
    const data = await adapter.read(path);
    return apply(data) ? data : null;
  } catch (error) {
    console.error(`색인 파일을 읽지 못했습니다: ${path}`, error);
    return null;
  }
}

/**
 * 원본 → 백업 순서로 색인을 읽는다.
 *
 * 원본이 없으면 백업을 보지 않는다. 사용자가 원본을 지워 색인을 새로 시작하려 할 때
 * 지난 백업이 되살아나지 않게 하기 위해서다.
 *
 * @param apply 데이터를 색인에 적용하고, 적용했으면 true 를 돌려준다
 */
export async function loadIndexFile(
  adapter: IndexFileAdapter,
  path: string,
  backupPath: string,
  apply: (data: string) => boolean,
): Promise<IndexLoadResult> {
  if (!(await adapter.exists(path))) return "missing";
  if ((await readAccepted(adapter, path, apply)) !== null) return "loaded";

  const backup = await readAccepted(adapter, backupPath, apply);
  if (backup === null) return "failed";
  // 다음 저장은 백업부터 덮어쓴다. 그 사이 끊겨도 한 벌이 남도록 원본을 먼저 되돌려 둔다.
  try {
    await adapter.write(path, backup);
  } catch (error) {
    console.error(`색인 원본을 백업으로 되돌리지 못했습니다: ${path}`, error);
  }
  return "recovered";
}

/**
 * 같은 내용을 백업 → 원본 순서로 쓴다. 어느 쓰기에서 끊겨도 원본과 백업 중 하나는 온전하다.
 *
 * 백업 쓰기가 실패하면 원본은 건드리지 않고 예외를 그대로 던진다.
 */
export async function saveIndexFile(
  adapter: IndexFileAdapter,
  path: string,
  backupPath: string,
  data: string,
): Promise<void> {
  await adapter.write(backupPath, data);
  await adapter.write(path, data);
}
