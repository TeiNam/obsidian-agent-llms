// 승인한 변경을 볼트에 쓴 뒤 색인을 따라잡게 하는 도우미. 모든 승인 흐름이 같이 쓴다.

import { TFile, type App } from "obsidian";
import { parseNoteLinks } from "../wiki-link";
import type { ReviewFlowHost } from "./flow-host";

/**
 * 텍스트에 든 위키링크가 **실제로 가리키는** 노트 경로.
 *
 * 생성된 블록이 다른 노트로 링크하면 그 노트의 백링크가 바뀐다. mtime은 그대로이므로
 * 인덱서가 스스로 알아채지 못해 대상을 명시적으로 넘겨야 한다.
 *
 * 링크 텍스트에 `.md`를 붙여 경로로 쓰면 안 된다. `[[Note]]`가 실제로는
 * `Folder/Note.md`를 가리킬 수 있고, 그러면 존재하지 않는 `Note.md`만 갱신해 실제 대상의
 * 백링크가 영구히 낡는다. 옵시디언의 해석기(getFirstLinkpathDest)에 맡긴다.
 *
 * @param sourcePath 링크가 적힌 노트. 상대 해석의 기준이다.
 */
export function wikiLinkTargets(app: App, text: string, sourcePath: string): string[] {
  const out: string[] = [];
  // 위키링크와 마크다운 링크를 모두 모은다. 파일명에 `#`·`|`가 있는 대상은 마크다운
  // 링크로 기록되므로, 한 형태만 모으면 그 노트의 백링크가 갱신 대상에서 빠진다.
  for (const link of parseNoteLinks(text)) {
    const dest = app.metadataCache.getFirstLinkpathDest(link.target, sourcePath);
    if (dest) out.push(dest.path);
  }
  return out;
}

/**
 * 승인 반영 후 인덱스를 볼트 상태에 맞춘다.
 *
 * 세 가지를 한다:
 *  1. 본문이 바뀐 노트를 다시 색인한다(청크·임베딩이 달라진다).
 *  2. 링크가 새로 향한 노트의 링크 정보만 갱신한다. 그 노트의 본문은 그대로이므로
 *     재임베딩은 순수한 낭비이고, mtime도 안 바뀌어 indexFile은 즉시 반환한다.
 *  3. metadataCache 해석이 끝난 뒤 링크 정보를 한 번 더 읽어 수렴시킨다. 쓰기 직후의
 *     `resolvedLinks`는 아직 이전 상태일 수 있고, 그 값이 최신 mtime과 함께 굳으면
 *     이후 증분 색인이 건너뛰어 그래프가 영구히 낡는다. 리스너는 (1)보다 먼저 등록한다 —
 *     임베딩을 기다리는 동안 이벤트가 지나가면 놓친다.
 *
 * @param changed 본문이 바뀐 노트 경로
 * @param linkedTo 링크가 새로 향한 노트 경로(생성된 블록의 위키링크 대상 등)
 */
export async function syncIndexAfterApply(
  host: ReviewFlowHost,
  changed: Iterable<string>,
  linkedTo: Iterable<string> = []
): Promise<void> {
  const changedPaths = [...changed];
  const linkedPaths = [...linkedTo];

  const refreshAll = (): void => {
    for (const path of changedPaths) host.indexer.refreshGraphMetadata(path);
    for (const path of linkedPaths) host.indexer.refreshGraphMetadata(path);
  };

  // 리스너는 재색인보다 **먼저 등록**하되 실행은 재색인이 끝난 **뒤**로 미룬다.
  //  - 먼저 등록해야 하는 이유: indexFile은 임베딩 호출까지 기다리므로 그 사이에
  //    resolved 이벤트가 지나가면 나중에 등록한 리스너는 그것을 놓친다.
  //  - 실행을 미뤄야 하는 이유: indexFile의 commitEntry는 **캡처된 낡은 메타데이터로
  //    엔트리를 통째로 교체**한다. 갱신이 먼저 일어나면 그 결과가 덮어써지고, 짧은 노트는
  //    이후 디바운스 색인도 mtime 검사로 건너뛰어 링크·태그가 영구히 누락된다.
  let reindexDone = false;
  let resolvedSeen = false;
  onceMetadataResolved(host, () => {
    resolvedSeen = true;
    if (reindexDone) refreshAll();
  });

  // 재색인을 **경로 키 큐**에 넣는다. 직접 실행하면 create/modify 이벤트로 예약된
  // 작업과 같은 파일에서 겹쳐 앞 작업이 나중에 끝나 낡은 내용으로 덮을 수 있다.
  const reindexTasks: Promise<void>[] = [];
  for (const path of changedPaths) {
    reindexTasks.push(host.indexQueue
      .add(path, async () => {
        const current = host.app.vault.getAbstractFileByPath(path);
        if (current instanceof TFile) await host.indexer.indexFile(current);
      })
      .catch((error) => {
        console.error(`인덱스 갱신 실패: ${path}`, error);
      }));
  }
  // 이 적용 작업들이 끝난 뒤에 수렴 갱신을 해야 커밋에 덮어써지지 않는다.
  await Promise.all(reindexTasks);
  reindexDone = true;

  const changedSet = new Set(changedPaths);
  for (const path of linkedPaths) {
    if (!changedSet.has(path)) host.indexer.refreshGraphMetadata(path);
  }

  // 이벤트가 재색인 도중에 지나갔으면 지금 실행한다.
  if (resolvedSeen) refreshAll();
}

/**
 * metadataCache의 링크 해석이 끝난 다음 시점에 콜백을 **한 번** 실행한다.
 *
 * 볼트에 쓴 직후 `resolvedLinks`는 아직 이전 상태일 수 있다. 그 상태로 그래프 정보를
 * 읽으면 낡은 링크가 인덱스에 굳는다. `resolved` 이벤트는 옵시디언이 해석을 마쳤을 때
 * 발생하므로 그 뒤에 다시 읽는다.
 */
export function onceMetadataResolved(host: ReviewFlowHost, fn: () => void): void {
  const ref = host.app.metadataCache.on("resolved", () => {
    host.app.metadataCache.offref(ref);
    try {
      fn();
    } catch (error) {
      // 인덱스 갱신 실패가 승인 결과 보고를 막아선 안 된다.
      console.error("메타데이터 해석 후 그래프 갱신 실패:", error);
    }
  });
  // 이벤트가 오기 전에 플러그인이 내려가도 리스너가 남지 않게 한다.
  host.registerEvent(ref);
}
