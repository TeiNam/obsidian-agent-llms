// 후원 배너 — 설정의 정보 섹션과 1.0.0 업데이트 안내 창이 함께 쓴다.

export const SPONSOR_URL = "https://buymeacoffee.com/teinam";
const SPONSOR_BUTTON_IMAGE = "https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png";

/** container 에 안내 문구와 Buy Me a Coffee 버튼을 붙인다. 스타일은 ba-about-sponsor 를 쓴다. */
export function renderSponsorBanner(container: HTMLElement, label: string): void {
  container.addClass("ba-about-sponsor");
  container.createEl("span", { text: label });
  const link = container.createEl("a", { href: SPONSOR_URL, attr: { target: "_blank" } });
  link.createEl("img", {
    attr: { src: SPONSOR_BUTTON_IMAGE, alt: "Buy Me A Coffee", height: "36" },
    cls: "ba-sponsor-img",
  });
}
