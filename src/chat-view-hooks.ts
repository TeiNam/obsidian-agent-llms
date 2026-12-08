import type { App } from "obsidian";
import { BRANDING } from "./branding";

/**
 * 설정 변경을 반영하기 위해 채팅 뷰에서 호출하는 메서드들.
 *
 * ChatView 를 직접 import 하지 않는다 — 설정 탭이 뷰 모듈 전체를 끌어올 이유가 없고,
 * 필요한 건 이 네 개뿐이다. 옵시디언 1.7+ 는 백그라운드 leaf 의 뷰를 지연 생성하므로
 * 아직 실체가 없는 뷰도 있다. 그래서 전부 옵셔널이고 호출도 옵셔널 체이닝으로 한다.
 */
interface ChatViewHooks {
  rebuildUI?: () => Promise<void>;
  applyFontSize?: () => void;
  clearChat?: () => Promise<void>;
  updateMcpIndicator?: () => void;
}

/**
 * 열려 있는 채팅 뷰마다 콜백을 실행한다.
 *
 * 설정 변경(언어·폰트 크기·히스토리 삭제·MCP 연결)을 이미 떠 있는 뷰에 즉시 반영하는
 * 경로가 네 군데라 한곳으로 모았다. 뷰가 없으면 아무 일도 하지 않는다.
 */
export function forEachChatView(app: App, apply: (view: ChatViewHooks) => void): void {
  for (const leaf of app.workspace.getLeavesOfType(BRANDING.viewType)) {
    // 이 뷰 타입으로 등록되는 것은 ChatView 뿐이다.
    apply(leaf.view as unknown as ChatViewHooks);
  }
}
