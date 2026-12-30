/** The map: how long each one stayed where, or where the ball was touched. */

import { GRID, type Presence } from "../contract.ts";
import { LEVELS, SIDES, SPREAD, WIDE, levels, sides, smooth, spent, type Grid } from "../heat.ts";
import { create } from "./page.ts";
import { text } from "./text.ts";

export const BOTH = "both";
export type Period = [from: number, to: number];
export const WHOLE: Period = [0, Infinity];

function gridOf({ player, team, cells }: Presence, all: Presence[], period: Period, spread?: number): Grid {
  const paths = all
    .filter((other) => other.team === team && (player === "" || other.player === player))
    .flatMap(({ path }) => (path ? [path.slice(...period)] : []));
  if (paths.length) return smooth(spent(paths), spread);
  // Kept before, or from a PC that is not up to date. The cells were evened out.
  return smooth({ ...GRID, values: cells.map((cell) => (cell / 99) ** (1 / 0.65)) });
}

type Color = number[];

export function colorOf(name: string): Color {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
}

/** From the ground of the field to this color, then beyond when `end` is more than 1. */
function shades(name: string, count: number, end = 1.3): Color[] {
  const [ground, color, text] = [colorOf("--ground"), colorOf(name), colorOf("--text")];
  const mixed = (from: Color, to: Color, part: number) =>
    from.map((value, at) => Math.round(value + ((to[at] ?? 0) - value) * part));
  return Array.from({ length: count }, (_, level) => {
    const part = ((level + 1) / count) * end;
    return part <= 1 ? mixed(ground, color, part) : mixed(color, text, (part - 1) * 2);
  });
}

/** The colors of the map, with words on both sides. */
function scale(before: string, colors: Color[], after: string): HTMLElement {
  const steps = create("div");
  steps.append(
    ...(before ? [create("span", "", before)] : []),
    ...colors.map((color) => {
      const step = create("i");
      step.style.background = `rgb(${color.join(" ")})`;
      return step;
    }),
    create("span", "", after),
  );
  return steps;
}

export interface Drawing {
  presence: Presence[];
  /** The index of a presence, or `BOTH` teams. */
  of: string;
  period: Period;
  /** Smaller, to keep up with a cursor that moves. */
  quick?: boolean;
  isShort?: boolean;
}

export function drawHeat(
  canvas: HTMLCanvasElement,
  legend: HTMLElement | null,
  { presence, of, period, quick = false, isShort = false }: Drawing,
): void {
  const pen = canvas.getContext("2d");
  const [width, height] = quick ? [384, 262] : [960, 656];
  canvas.width = width;
  canvas.height = height;
  const [blue, orange] = [0, 1].map((team) =>
    presence.find((layer) => layer.team === team && layer.player === ""),
  );
  const layer = presence[Number(of)];
  let picture: Uint8Array;
  let colors: Color[];
  if (of === BOTH && blue && orange) {
    const [ofBlue, ofOrange, contested] = [shades("--blue", SIDES, 1), shades("--orange", SIDES, 1), colorOf("--contested")];
    colors = [...ofBlue, ...ofOrange, contested];
    picture = sides(gridOf(blue, presence, period, WIDE), gridOf(orange, presence, period, WIDE), width, height);
    legend?.replaceChildren(
      scale("", ofBlue, text.blue),
      scale("", ofOrange, text.orange),
      scale("", [contested], text.contested),
    );
  } else if (layer) {
    colors = shades(layer.team === null ? "--heat" : layer.team === 0 ? "--blue" : "--orange", LEVELS);
    picture = levels(gridOf(layer, presence, period, isShort ? WIDE : SPREAD), width, height);
    legend?.replaceChildren(scale(text.littleTime, colors, text.muchTime));
  } else return;
  const image = new ImageData(width, height);
  for (let at = 0; at < picture.length; at++) {
    const color = colors[(picture[at] ?? 0) - 1];
    if (!color) continue;
    const [red = 0, green = 0, blue = 0] = color;
    image.data[at * 4] = red;
    image.data[at * 4 + 1] = green;
    image.data[at * 4 + 2] = blue;
    image.data[at * 4 + 3] = 255;
  }
  pen?.putImageData(image, 0, 0);
}
