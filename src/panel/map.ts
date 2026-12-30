/** The map: how long each one stayed where, or where the ball was touched. */

import { GRID, PATH, type Presence } from "../contract.ts";
import { fronts, furtherFor, held, type Front } from "../front.ts";
import { LEVELS, SPREAD, WIDE, levels, smooth, spent, type Grid } from "../heat.ts";
import { create } from "./page.ts";
import { text } from "./text.ts";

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
  /** The index of a presence. */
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
  const layer = presence[Number(of)];
  if (!layer) return;
  const colors = shades(layer.team === null ? "--heat" : layer.team === 0 ? "--blue" : "--orange", LEVELS);
  const picture = levels(gridOf(layer, presence, period, isShort ? WIDE : SPREAD), width, height);
  legend?.replaceChildren(scale(text.littleTime, colors, text.muchTime));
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

/** For how much of the time a team held a place: each part has its color. */
const HELD = [0.8, 0.6];

/** Worked out once for each match, since the cursor may move through it. */
const known = new WeakMap<Presence[], (Front | null)[]>();

/**
 * The ground that each team holds, with the front between them: at the last step of the
 * period when it is an `instant`, or else over all of it.
 */
export function drawFront(
  canvas: HTMLCanvasElement,
  legend: HTMLElement,
  { presence, period, instant }: { presence: Presence[]; period: Period; instant: boolean },
): void {
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const [width, height] = [canvas.width, canvas.height] = [960, 656];
  const all = known.get(presence) ?? fronts(presence);
  known.set(presence, all);
  const [from, to] = period;
  // Between a goal and the next kick-off, the last one stays.
  const last = instant ? all.slice(0, to + 1).findLast((one) => one) : null;
  const seen = instant ? (last ? [last] : []) : all.slice(from, to).filter((one) => one !== null);
  if (seen.length === 0) return legend.replaceChildren();

  // Light enough to leave the players and the nets in front.
  const [ofBlue, ofOrange] = [shades("--blue", HELD.length, 0.7), shades("--orange", HELD.length, 0.7)];
  const trace = (front: Front) => {
    for (const [index, column] of front.entries()) {
      pen.lineTo(((column + 0.5) / PATH.columns) * width, (index / (front.length - 1)) * height);
    }
  };
  const fill = (front: Front, end: number, color: Color = []) => {
    pen.beginPath();
    pen.moveTo(end, 0);
    trace(front);
    pen.lineTo(end, height);
    pen.fillStyle = `rgb(${color.join(" ")})`;
    pen.fill();
  };
  // The widest first, with the lightest color.
  for (const [index, part] of (instant ? [1] : HELD.toReversed()).entries()) {
    fill(furtherFor(seen, part), 0, ofBlue[index]);
    fill(furtherFor(seen, 1 - part), width, ofOrange[index]);
  }
  pen.beginPath();
  trace(furtherFor(seen, 0.5));
  pen.strokeStyle = `rgb(${colorOf("--text").join(" ")})`;
  pen.lineWidth = 6;
  pen.stroke();

  const blue = Math.round(held(seen) * 100);
  const shown = instant ? 1 : HELD.length;
  legend.replaceChildren(
    scale("", ofBlue.slice(0, shown), text.holds(text.blue, blue)),
    scale("", ofOrange.slice(0, shown), text.holds(text.orange, 100 - blue)),
  );
}
