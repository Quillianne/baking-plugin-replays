/** Turns the time spent in each cell into zones with sharp edges. */

import { PATH } from "./contract.ts";

/** A grid of any size, row by row. */
export interface Grid {
  columns: number;
  rows: number;
  values: number[];
}

/** Each cell holds two by two of those of a path. */
const FINE = { columns: PATH.columns / 2, rows: PATH.rows / 2 };
/** In cells of a path. A longer step is a new start and not a move. */
const LONGEST_STEP = 24;

/** The time that these paths spent in each cell, in steps. */
export function spent(paths: number[][]): Grid {
  const values = new Array<number>(FINE.columns * FINE.rows).fill(0);
  for (const path of paths) {
    for (const [step, cell] of path.entries()) {
      if (cell < 0) continue;
      const [x, y] = [cell % PATH.columns, Math.floor(cell / PATH.columns)];
      const next = path[step + 1] ?? -1;
      let [alongX, alongY] = [0, 0];
      if (next >= 0) {
        alongX = (next % PATH.columns) - x;
        alongY = Math.floor(next / PATH.columns) - y;
        if (Math.hypot(alongX, alongY) > LONGEST_STEP) [alongX, alongY] = [0, 0];
      }
      // A fast car crosses several cells before the next step.
      const parts = Math.max(Math.abs(alongX), Math.abs(alongY), 1);
      for (let part = 0; part < parts; part++) {
        const column = Math.floor((x + (alongX * part) / parts) / 2);
        const at = Math.floor((y + (alongY * part) / parts) / 2) * FINE.columns + column;
        values[at] = (values[at] ?? 0) + 1 / parts;
      }
    }
  }
  return { ...FINE, values };
}

/** In cells: areas, rather than the path of each car. */
export const SPREAD = 2.4;
/** For a short time that has few places. */
export const WIDE = 3.2;

/**
 * What each level leaves outside, as a part of all the time: the last level holds
 * the places that make up the first 17% of it. Going by time rather than by the
 * highest cell, a long wait at the kick-off does not fade the rest.
 */
const HELD = [0.92, 0.75, 0.55, 0.35, 0.17];
export const LEVELS = HELD.length;

export function smooth({ columns, rows, values }: Grid, spread = SPREAD): Grid {
  const reach = Math.ceil(spread * 3);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, at) => Math.exp(-((at - reach) ** 2) / (2 * spread ** 2)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const along = (from: number[], step: number, length: number, place: (index: number) => number) =>
    from.map((_, index) => {
      const at = place(index);
      let sum = 0;
      for (let shift = -reach; shift <= reach; shift++) {
        // The walls send back what would leave the field.
        let other = at + shift;
        if (other < 0) other = -1 - other;
        if (other >= length) other = 2 * length - 1 - other;
        sum += (from[index + (other - at) * step] ?? 0) * (weights[shift + reach] ?? 0);
      }
      return sum / total;
    });
  const across = along(values, 1, columns, (index) => index % columns);
  return { columns, rows, values: along(across, columns, rows, (index) => Math.floor(index / columns)) };
}

/** From which value each level starts, the lowest first. */
export function thresholds({ values }: Grid): number[] {
  const sorted = values.filter((value) => value > 0).sort((a, b) => b - a);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return HELD.map((part) => {
    let held = 0;
    return sorted.find((value) => (held += value) >= total * part) ?? Infinity;
  });
}

/** The level at each point of a picture, from 0 for nothing to `LEVELS`. */
export function levels(grid: Grid, width: number, height: number): Uint8Array {
  const starts = thresholds(grid);
  return plainer(drawn(grid, width, height, (value) => {
    let level = 0;
    while (level < LEVELS && value >= (starts[level] ?? Infinity)) level++;
    return level;
  }), width);
}

/** As a part of the picture. Smaller spots only make it harder to read. */
const SMALLEST = 0.0022;

/** Gives each small spot to the zone that surrounds it the most. */
export function plainer(picture: Uint8Array, width: number): Uint8Array {
  const smallest = picture.length * SMALLEST;
  const seen = new Uint8Array(picture.length);
  const spot = new Int32Array(picture.length);
  for (let start = 0; start < picture.length; start++) {
    if (seen[start]) continue;
    const level = picture[start] ?? 0;
    const around = new Array<number>(LEVELS + 1).fill(0);
    let size = 1;
    spot[0] = start;
    seen[start] = 1;
    const visit = (at: number) => {
      const other = picture[at] ?? 0;
      if (other !== level) around[other] = (around[other] ?? 0) + 1;
      else if (!seen[at]) {
        seen[at] = 1;
        spot[size++] = at;
      }
    };
    for (let next = 0; next < size; next++) {
      const at = spot[next] ?? 0;
      const x = at % width;
      if (x > 0) visit(at - 1);
      if (x < width - 1) visit(at + 1);
      if (at >= width) visit(at - width);
      if (at < picture.length - width) visit(at + width);
    }
    const most = Math.max(...around);
    if (size < smallest && most > 0) {
      const into = around.indexOf(most);
      for (let index = 0; index < size; index++) picture[spot[index] ?? 0] = into;
    }
  }
  return picture;
}

/** Finds the values between the cells, so that the edges are smooth. */
function drawn(
  { columns, rows, values }: Grid,
  width: number,
  height: number,
  choose: (value: number) => number,
): Uint8Array {
  const picture = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const down = Math.min(Math.max(((y + 0.5) / height) * rows - 0.5, 0), rows - 1);
    const top = Math.min(Math.floor(down), rows - 2);
    const b = down - top;
    for (let x = 0; x < width; x++) {
      const right = Math.min(Math.max(((x + 0.5) / width) * columns - 0.5, 0), columns - 1);
      const left = Math.min(Math.floor(right), columns - 2);
      const a = right - left;
      const at = top * columns + left;
      const between =
        ((values[at] ?? 0) * (1 - a) + (values[at + 1] ?? 0) * a) * (1 - b) +
        ((values[at + columns] ?? 0) * (1 - a) + (values[at + columns + 1] ?? 0) * a) * b;
      picture[y * width + x] = choose(between);
    }
  }
  return picture;
}
