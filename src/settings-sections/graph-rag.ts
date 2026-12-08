// 설정 탭 섹션: Graph RAG 검색 (settings-tab.ts에서 분리)
import { setTooltip } from "obsidian";
import type { GeminiSettingTab } from "../settings-tab";
// Graph RAG 설정 보정 함수 (Req 9.4~9.7): 저장 전 값 보정에 사용
import { normalizeChunkConfig } from "../graph-rag/chunker";
import { normalizeTraversalDepth } from "../graph-rag/graph-traversal";
import type { SectionContext } from "./types";

export function addGraphRagSettings(tab: GeminiSettingTab, ctx: SectionContext): void {
  const { t, addHeading, addSetting } = ctx;
  // === Graph RAG 검색 설정 (Req 9) ===
  addHeading(t.graphRagSearch);

  // 그래프 순회 깊이 (0~3 정수). 슬라이더 값은 항상 정수지만 normalizeTraversalDepth로 한 번 더 보정한다 (Req 9.2, 9.4, 9.5)
  addSetting(t.graphTraversalDepth, t.graphTraversalDepthDesc, (setting) => {
    setting
      .addSlider((slider) => {
        setTooltip(slider.sliderEl, String(tab.plugin.settings.graphTraversalDepth));
        slider
          .setLimits(0, 3, 1)
          .setValue(tab.plugin.settings.graphTraversalDepth)
          .onChange(async (value) => {
            // 유효 범위(0~3 정수)로 보정 후 저장 (Req 9.4, 9.5)
            const depth = normalizeTraversalDepth(value);
            setTooltip(slider.sliderEl, String(depth));
            tab.plugin.settings.graphTraversalDepth = depth;
            await tab.plugin.saveSettings();
            // 인덱서에 즉시 반영
            tab.plugin.indexer.setSearchOptions({ depth });
          });
      });
  });

  // 청크 최대 크기 (최소 1). 입력 변경 시 normalizeChunkConfig로 maxSize>=1, overlap<maxSize 보정 (Req 9.6, 9.7)
  addSetting(t.chunkMaxSize, t.chunkMaxSizeDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("2000")
          .setValue(String(tab.plugin.settings.chunkMaxSize))
          .onChange(async (value) => {
            const num = parseInt(value, 10);
            if (isNaN(num)) {
              return; // 숫자가 아니면 무시 (입력 도중 상태)
            }
            // maxSize<1→1, overlap>=maxSize→maxSize-1 보정 (Req 9.6, 9.7)
            const normalized = normalizeChunkConfig(num, tab.plugin.settings.chunkOverlap);
            tab.plugin.settings.chunkMaxSize = normalized.maxSize;
            tab.plugin.settings.chunkOverlap = normalized.overlap;
            await tab.plugin.saveSettings();
            // 인덱서에 즉시 반영
            tab.plugin.indexer.setSearchOptions({
              chunkMaxSize: normalized.maxSize,
              chunkOverlap: normalized.overlap,
            });
          })
      );
  });

  // 청크 겹침 크기 (청크 최대 크기보다 작아야 함). 입력 변경 시 normalizeChunkConfig로 보정 (Req 9.6)
  addSetting(t.chunkOverlap, t.chunkOverlapDesc, (setting) => {
    setting
      .addText((text) =>
        text
          .setPlaceholder("200")
          .setValue(String(tab.plugin.settings.chunkOverlap))
          .onChange(async (value) => {
            const num = parseInt(value, 10);
            if (isNaN(num)) {
              return; // 숫자가 아니면 무시 (입력 도중 상태)
            }
            // overlap>=maxSize→maxSize-1 보정 (Req 9.6)
            const normalized = normalizeChunkConfig(tab.plugin.settings.chunkMaxSize, num);
            tab.plugin.settings.chunkMaxSize = normalized.maxSize;
            tab.plugin.settings.chunkOverlap = normalized.overlap;
            await tab.plugin.saveSettings();
            // 인덱서에 즉시 반영
            tab.plugin.indexer.setSearchOptions({
              chunkMaxSize: normalized.maxSize,
              chunkOverlap: normalized.overlap,
            });
          })
      );
  });
}
