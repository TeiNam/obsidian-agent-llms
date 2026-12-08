// 옵시디언 app.metadataCache를 감싸는 MetadataSource 어댑터.
// GraphExtractor가 옵시디언 API에 직접 의존하지 않도록 추상화 계층을 제공한다.

import { TFile, getAllTags, type App } from "obsidian";
import type { MetadataSource } from "./graph-rag/graph-extractor";

export function createMetadataSource(app: App): MetadataSource {
  return {
    // 해석된 아웃링크 맵: app.metadataCache.resolvedLinks를 그대로 노출
    get resolvedLinks(): Record<string, Record<string, number>> {
      return app.metadataCache.resolvedLinks;
    },
    // 백링크: 비공식 getBacklinksForFile() 대신 resolvedLinks 역산으로 구현 (타입 안정성 우선)
    // 다른 노트(source)의 아웃링크 맵에 path가 키로 존재하면 그 source를 백링크로 간주
    getBacklinks: (path: string): string[] => {
      const resolved = app.metadataCache.resolvedLinks;
      const seen = new Set<string>();
      for (const sourcePath of Object.keys(resolved)) {
        // 자기 자신은 백링크에서 제외
        if (sourcePath === path) continue;
        const linkMap = resolved[sourcePath];
        if (linkMap && Object.prototype.hasOwnProperty.call(linkMap, path)) {
          seen.add(sourcePath);
        }
      }
      return Array.from(seen);
    },
    // 노트 캐시 조회: 인라인+프론트매터 태그 통합(getAllTags)과 frontmatter, frontmatterEndOffset 노출
    getFileCache: (path: string) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return null;
      const cache = app.metadataCache.getFileCache(file);
      if (!cache) return null;
      // getAllTags는 인라인 태그와 프론트매터 태그를 '#' 접두사 포함 형태로 통합 반환한다
      // ('#' 제거는 extractMetadata 내부 stripTagHash가 담당)
      const tags = getAllTags(cache) ?? undefined;
      return {
        tags: tags ?? undefined,
        frontmatter: cache.frontmatter,
        // frontmatter 끝 오프셋(본문 분리용). 캐시에 위치 정보가 없으면 undefined
        frontmatterEndOffset: cache.frontmatterPosition?.end?.offset,
      };
    },
    // dangling 판정: 해당 경로의 노트가 볼트에 실제 존재하는지 여부
    fileExists: (path: string): boolean => {
      return app.vault.getAbstractFileByPath(path) instanceof TFile;
    },
  };
}
