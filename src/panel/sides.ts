/** The names and the colors of both teams, which a club or a tournament may choose. */

import type { Side } from "../contract.ts";
import { colorOf } from "./map.ts";
import { text } from "./text.ts";

const COLORS = ["blue", "orange"] as const;
let names: (string | null)[] = [];

export const nameOf = (team: 0 | 1): string => names[team] ?? text[COLORS[team]];

export function showSides(sides?: [Side, Side]): void {
  names = sides?.map(({ name }) => name) ?? [];
  for (const [team, color] of COLORS.entries()) {
    const own = sides?.[team]?.color ?? null;
    const { style } = document.documentElement;
    for (const name of [`--${color}`, `--on-${color}`, `--${color}-text`]) style.removeProperty(name);
    if (own === null) continue;
    const [ground, words] = [colorOf("--ground"), colorOf("--text")];
    const channels = [1, 3, 5].map((at) => parseInt(own.slice(at, at + 2), 16));
    // A black car would not show on a dark page.
    const seen = until(channels, words, ground, 2);
    style.setProperty(`--${color}`, hex(seen));
    style.setProperty(`--on-${color}`, light(seen) > 0.18 ? "var(--ink)" : "var(--paper)");
    style.setProperty(`--${color}-text`, hex(until(channels, words, ground, 4.5)));
  }
  for (const element of document.querySelectorAll<HTMLElement>("[data-side]")) {
    element.textContent = nameOf(element.dataset.side === "0" ? 0 : 1);
  }
  for (const element of document.querySelectorAll<HTMLElement>("[data-net]")) {
    const team = element.dataset.net === "0" ? 0 : 1;
    const known = sides?.[team];
    // "Blue goal" would be wrong in another color.
    element.textContent = known?.name || known?.color ? text.goalOf(nameOf(team)) : [text.blueNet, text.orangeNet][team] ?? "";
  }
}

/** Closer to the color of the words, until it is this easy to tell from the ground, as WCAG counts it. */
function until(color: number[], words: number[], ground: number[], contrast: number): number[] {
  for (let part = 0; part < 1; part += 0.05) {
    const mixed = color.map((value, at) => Math.round(value + ((words[at] ?? 0) - value) * part));
    const [one, other] = [light(mixed), light(ground)];
    if ((Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05) >= contrast) return mixed;
  }
  return words;
}

function light(color: number[]): number {
  const [red = 0, green = 0, blue = 0] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

const hex = (color: number[]) => `#${color.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
