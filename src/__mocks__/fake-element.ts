/** contentEl 대역. 만든 요소, 글자, 이벤트 핸들러를 기록한다. */
export function fakeElement(tag = "div", options: Record<string, unknown> = {}): any {
  const children: any[] = [];
  const listeners: Record<string, () => void> = {};
  const el: any = { tag, ...options, children, listeners, checked: false, disabled: false };
  const create = (childTag: string, childOptions: Record<string, unknown> = {}) => {
    const child = fakeElement(childTag, childOptions);
    children.push(child);
    return child;
  };
  el.createDiv = (childOptions?: Record<string, unknown>) => create("div", childOptions);
  el.createSpan = (childOptions?: Record<string, unknown>) => create("span", childOptions);
  el.createEl = (childTag: string, childOptions?: Record<string, unknown>) => create(childTag, childOptions);
  el.addEventListener = (type: string, listener: () => void) => {
    listeners[type] = listener;
  };
  el.setText = (text: string) => {
    el.text = text;
  };
  el.addClass = () => {};
  el.empty = () => {
    children.length = 0;
  };
  return el;
}

export const allElements = (el: any): any[] => [el, ...el.children.flatMap(allElements)];

/** 모든 요소의 text 중 빈 것을 뺀 목록 */
export const textsOf = (el: any): string[] => allElements(el).map((e) => e.text).filter((text) => !!text);
