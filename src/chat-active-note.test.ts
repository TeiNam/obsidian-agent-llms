import { describe, expect, it } from "vitest";
import { activeNotePath, leafActiveTime } from "./chat-active-note";

const leaf = (path: string, activeTime?: unknown) => ({ activeTime, view: { file: { path } } });
const appWith = (leaves: unknown[]) => ({ workspace: { getLeavesOfType: () => leaves } }) as never;

describe("activeNotePath", () => {
  it("가장 최근에 활성화된 마크다운 탭의 노트를 고르고, 열린 노트가 없으면 null", () => {
    // activeTime 이 없는 탭은 가장 오래된 것으로 본다.
    expect(activeNotePath(appWith([leaf("a.md"), leaf("b.md", 20), leaf("c.md", 10)]))).toBe("b.md");
    expect(activeNotePath(appWith([]))).toBeNull();
    expect(activeNotePath(appWith([{ view: {} }]))).toBeNull();
  });

  it("activeTime 이 숫자가 아니면 0으로 본다", () => {
    expect(leafActiveTime(leaf("a.md", 5) as never)).toBe(5);
    expect(leafActiveTime(leaf("a.md", "5") as never)).toBe(0);
  });
});
