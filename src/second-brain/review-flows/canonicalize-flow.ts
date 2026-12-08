// 중복 후보 흐름: 같은 대상을 다룬 노트를 묶어 정본에 별칭과 후보 목록을 남긴다.

import { Notice, TFile } from "obsidian";
import { VIEW_I18N } from "../../chat-view-i18n";
import { CanonicalizeModal } from "../../modals/canonicalize-modal";
import { noticeI18n } from "../../notice-i18n";
import { findDuplicateClusters, buildCanonicalBlock, mergeAliases, normalizeAliases, CANONICAL_BLOCK_KEY } from "../canonicalize";
import { upsertGeneratedBlock, getGeneratedBlock } from "../sentinel-blocks";
import { processIfChanged } from "../vault-write";
import type { ReviewFlowHost } from "./flow-host";
import { syncIndexAfterApply, wikiLinkTargets } from "./index-sync";

/**
 * 같은 대상을 다루는 중복 노트 군집을 찾아 승인 화면을 띄운다.
 *
 * LLM 호출이 없다. 제목 버킷으로 후보를 좁히고 인덱스의 임베딩으로 확증한다.
 * 승인해도 노트를 지우거나 합치지 않는다 — 정본에 별칭과 후보 목록을 기록할 뿐이다.
 */
export async function openCanonicalize(host: ReviewFlowHost): Promise<void> {
  if (!host.settings.secondBrain.enabled) {
    new Notice(noticeI18n(host.settings.language).sbDisabled);
    return;
  }

  const t = VIEW_I18N[host.settings.language] || VIEW_I18N.en;
  const wikiFolder = host.settings.secondBrain.wikiFolder;
  const clusters = findDuplicateClusters(host.indexer.getEntries(), { wikiFolder });

  if (clusters.length === 0) {
    new Notice(t.canonicalNone, 8000);
    return;
  }

  new CanonicalizeModal(host.app, host, clusters, async (approved) => {
    return host.aiChangeLedger.run(
      "canonicalize",
      approved.map((cluster) => cluster.canonical.path),
      async () => {
    let notes = 0;
    let aliases = 0;
    /** 실제로 쓰기가 일어난 노트. 안 바뀐 노트를 재인덱싱할 이유가 없다. */
    const touched = new Set<string>();
    /** 정본이 링크한 중복 노트. 백링크가 바뀌므로 갱신 대상이다. */
    const linkedDuplicates = new Set<string>();

    for (const rawCluster of approved) {
      const file = host.app.vault.getAbstractFileByPath(rawCluster.canonical.path);
      if (!(file instanceof TFile)) continue;

      // 승인 화면이 열려 있는 동안 중복 노트가 지워지거나 이름이 바뀔 수 있다. 군집은
      // 인덱스 스냅샷에서 왔으므로 낡은 목록을 그대로 쓰면 존재하지 않는 노트의 별칭과
      // 깨진 링크가 정본에 기록된다 — 살아 있는 후보만으로 다시 구성한다.
      const liveDuplicates = rawCluster.duplicates.filter(
        (d) => host.app.vault.getAbstractFileByPath(d.path) instanceof TFile
      );
      if (liveDuplicates.length === 0) continue;
      const cluster = { ...rawCluster, duplicates: liveDuplicates };

      // 별칭은 프론트매터 전용 API로 고친다. YAML을 직접 파싱·재직렬화하면 주석과
      // 형식이 뭉개진다.
      let addedAliases = 0;
      await host.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        // 원시 배열 길이가 아니라 **정규화 후** 개수와 비교한다. `[1, null, "old"]`처럼
        // 잡음이 섞이면 정규화 후가 원시 길이보다 짧아, 별칭이 실제로 늘었는데도
        // 안 늘어난 것으로 보고 쓰기를 건너뛴다.
        const before = normalizeAliases(fm.aliases).length;
        const merged = mergeAliases(fm.aliases, cluster);
        if (merged.length > before) {
          fm.aliases = merged;
          // 전체 목록 길이가 아니라 실제로 늘어난 개수를 센다. 재실행 시 0개
          // 추가인데 "N개 추가"라고 보고하면 사용자가 무엇이 바뀌었는지 잘못 안다.
          addedAliases = merged.length - before;
        }
      });
      aliases += addedAliases;

      // 후보 목록은 Sentinel_Block으로 병합한다 — 사용자 텍스트 보존 + 재실행 멱등.
      // 내용이 그대로면 쓰지 않는다. 같은 군집을 다시 승인할 때 같은 바이트를 써서
      // mtime만 바뀌면 인덱서가 그 노트를 다시 임베딩한다(API 비용).
      // 이전 블록이 가리켰던 노트도 갱신 대상이다. 후보가 군집에서 빠지면 블록에서
      // 링크가 사라지는데, 그 노트의 파일은 바뀌지 않아 인덱스의 backlinks에 정본이
      // 계속 남는다 — 합집합으로 갱신해야 그래프가 맞는다.
      //
      // 대입은 transform이 두 번 불려도 같은 값이므로 안전하다.
      let previousTargets: string[] = [];
      const blockChanged = await processIfChanged(host.app, file, (content) => {
        previousTargets = wikiLinkTargets(
          host.app,
          getGeneratedBlock(content, CANONICAL_BLOCK_KEY) ?? "",
          cluster.canonical.path
        );
        return upsertGeneratedBlock(content, CANONICAL_BLOCK_KEY, buildCanonicalBlock(cluster, host.settings.language));
      });
      // 실제로 바뀐 노트만 센다.
      if (blockChanged || addedAliases > 0) {
        notes++;
        touched.add(cluster.canonical.path);
        for (const d of liveDuplicates) linkedDuplicates.add(d.path);
        for (const path of previousTargets) linkedDuplicates.add(path);
      }
    }

    // 중복 후보 블록은 각 중복 노트로 향하는 위키링크를 담는다 — 그 노트들의 백링크도
    // 갱신 대상이다. 실제로 기록된(살아 있는) 대상만 넘긴다.
    await syncIndexAfterApply(host, touched, linkedDuplicates);

    return { notes, aliases };
      }
    );
  }).open();
}
