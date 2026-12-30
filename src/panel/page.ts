/** Small helpers on the page. */

export function find<T extends Element = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`the page has no #${id}`);
  return element as unknown as T;
}

export function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  content = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
  return element;
}

export function option(value: string, content: string): HTMLOptionElement {
  const element = create("option", "", content);
  element.value = value;
  return element;
}

export function clockText(seconds: number): string {
  const whole = Math.max(Math.floor(seconds), 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The colour of a team, or the one of the text. */
export function teamColor(team: number | null): string {
  return team === 0 ? "var(--blue)" : team === 1 ? "var(--orange)" : "var(--soft)";
}

const drawn = new WeakMap<Element, string>();

/** Fills an element again only when this changed, which keeps the focus and the scrolling. */
export function update(element: Element, from: unknown, build: () => (Node | string)[]): void {
  const key = JSON.stringify(from);
  if (drawn.get(element) === key) return;
  drawn.set(element, key);
  element.replaceChildren(...build());
}
