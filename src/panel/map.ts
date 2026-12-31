/** The map: how long each one stayed where, or where the ball was touched. */

import { GRID, type Presence } from "../contract.ts";
import type { Front, Sure } from "../front.ts";
import { LEVELS, SPREAD, WIDE, levels, smooth, spent, type Grid } from "../heat.ts";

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

export interface Drawing {
  presence: Presence[];
  /** One of the presences. */
  of: Presence;
  period: Period;
  /** Smaller, to keep up with a cursor that moves. */
  quick?: boolean;
  isShort?: boolean;
}

export function drawHeat(
  canvas: HTMLCanvasElement,
  { presence, of: layer, period, quick = false, isShort = false }: Drawing,
): void {
  const pen = canvas.getContext("2d");
  const [width, height] = quick ? [384, 262] : [960, 656];
  canvas.width = width;
  canvas.height = height;
  const colors = shades(layer.team === null ? "--heat" : layer.team === 0 ? "--blue" : "--orange", LEVELS);
  const picture = levels(gridOf(layer, presence, period, isShort ? WIDE : SPREAD), width, height);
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

/** How much of the color of a team its ground takes: the same everywhere, or the most. */
const FLAT = 0.38;
const SUREST = 0.62;
/** In cells. Only for the eye: the edges around the way of the ball are sharp, and look like stairs. */
const SOFT = 1.2;

/** One small picture for each team, which fades where nobody is sure to come first. */
export function drawSure(sure: Sure): HTMLCanvasElement[] {
  const { columns, rows, values } = smooth(sure, SOFT);
  return ([["--blue", 1], ["--orange", -1]] as const).map(([name, side]) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [columns, rows];
    const image = new ImageData(columns, rows);
    const [red = 0, green = 0, blue = 0] = colorOf(name);
    for (const [at, value] of values.entries()) {
      image.data.set([red, green, blue, Math.round(Math.max(value * side, 0) * SUREST * 255)], at * 4);
    }
    canvas.getContext("2d")?.putImageData(image, 0, 0);
    return canvas;
  });
}

/** The ground that each team holds, with the front between them. Without pictures, in flat colors. */
export function drawFront(canvas: HTMLCanvasElement, line: Front | null, pictures: HTMLCanvasElement[] | null): void {
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const [width, height] = [canvas.width, canvas.height] = [960, 656];
  if (!line) return;
  // From wall to wall, through the middle of each row.
  const points = [line[0] ?? 0, ...line, line.at(-1) ?? 0].map((x, at) => {
    const y = Math.min(Math.max((at - 0.5) / line.length, 0), 1);
    return [x * width, y * height] as const;
  });
  for (const [team, [name, end]] of ([["--blue", 0], ["--orange", width]] as const).entries()) {
    pen.save();
    pen.beginPath();
    pen.moveTo(end, 0);
    for (const [x, y] of points) pen.lineTo(x, y);
    pen.lineTo(end, height);
    const picture = pictures?.[team];
    if (picture) {
      pen.clip();
      pen.imageSmoothingQuality = "high";
      pen.drawImage(picture, 0, 0, width, height);
    } else {
      pen.fillStyle = `rgb(${shades(name, 1, FLAT)[0]?.join(" ")})`;
      pen.fill();
    }
    pen.restore();
  }
  pen.beginPath();
  for (const [x, y] of points) pen.lineTo(x, y);
  pen.strokeStyle = `rgb(${colorOf("--text").join(" ")})`;
  pen.lineWidth = 5;
  pen.stroke();
}
