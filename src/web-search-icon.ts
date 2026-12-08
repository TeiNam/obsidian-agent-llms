// 웹 검색 버튼 아이콘 — Lucide 에 지구본+돋보기가 없어 직접 그린다.
//
// addIcon 은 0 0 100 100 좌표계를 쓴다. Lucide 와 같은 24 단위로 그리고 100/24 배로 키워
// 선 굵기(Obsidian 의 --icon-stroke 를 물려받음)와 둥근 끝이 다른 Lucide 아이콘과 같게 보이게 한다.
// 지구본 윤곽은 돋보기가 놓이는 오른쪽 아래를 비워 선이 겹치지 않게 한다.

export const WEB_SEARCH_ICON_ID = "agent-llms-web-search";

export const WEB_SEARCH_ICON_SVG =
  '<g transform="scale(4.1667)" fill="none" stroke="currentColor" ' +
  'stroke-linecap="round" stroke-linejoin="round">' +
  // 지구본: 윤곽(오른쪽 아래 50° 비움), 경선, 적도
  '<path d="M17.52 12.74A8 8 0 1 0 12.74 17.52"/>' +
  '<path d="M10 2a11.6 11.6 0 0 0 0 16 11.6 11.6 0 0 0 0-16"/>' +
  '<path d="M2 10h16"/>' +
  // 돋보기: 렌즈와 손잡이
  '<circle cx="18" cy="18" r="3"/>' +
  '<path d="m22.5 22.5-2.4-2.4"/>' +
  "</g>";
