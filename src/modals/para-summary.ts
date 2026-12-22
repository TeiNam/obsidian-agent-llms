import type { ProtectionSource } from "../para/protection";
import type { ParaText } from "../para/i18n";
import { MAX_CONSECUTIVE_ERRORS, PARA_MAX_CLASSIFICATIONS, type ParaRunPlan } from "../para/planner";

export function sourceLabel(source: ProtectionSource, t: ParaText): string {
  switch (source.kind) {
    case "self":
      return t.sourceSelf;
    case "core":
      return t.sourceCore[source.feature];
    case "plugin":
      return source.name;
    case "plugin-name":
      return t.sourceNameMatch(source.name);
  }
}

/** 승인 화면과 진행 모달이 같이 쓰는 읽기 전용 요약. 제안 목록은 그리지 않는다. */
export function renderParaSummary(parent: HTMLElement, plan: ParaRunPlan, t: ParaText): void {
  const root = parent.createDiv({ cls: "ba-para-summary" });
  const { folders, files } = plan.protection;
  if (folders.length > 0) {
    const details = root.createEl("details");
    details.createEl("summary", { text: t.protectedHeading(folders.length) });
    const list = details.createEl("ul");
    for (const folder of folders) {
      list.createEl("li", { text: `${folder.path} · ${folder.sources.map((s) => sourceLabel(s, t)).join(", ")}` });
    }
  }
  for (const file of files) {
    root.createDiv({ text: t.protectedFiles(sourceLabel(file.source, t), file.count) });
  }
  const { skipped } = plan;
  const counts: [number, string][] = [
    [skipped.noVector, t.skipNoVector(skipped.noVector)],
    [skipped.smallGroup, t.skipSmallGroup(skipped.smallGroup)],
    [skipped.nameTaken, t.skipNameTaken(skipped.nameTaken)],
    [skipped.llmFailed, t.skipLlmFailed(skipped.llmFailed)],
    [skipped.overLimit, t.skipOverLimit(PARA_MAX_CLASSIFICATIONS, skipped.overLimit)],
    [plan.kept, t.kept(plan.kept)],
    [plan.unreadablePlugins, t.unreadablePlugins(plan.unreadablePlugins)],
  ];
  for (const [count, text] of counts) {
    if (count > 0) root.createDiv({ text });
  }
  if (plan.backendStop) {
    root.createDiv({ text: t.backendStopped(MAX_CONSECUTIVE_ERRORS, plan.backendStop.unchecked) });
  }
  if (plan.errors.length > 0) {
    const details = root.createEl("details");
    details.createEl("summary", { text: t.errorsHeading(plan.errors.length) });
    const list = details.createEl("ul");
    for (const error of plan.errors) list.createEl("li", { text: error });
  }
}
