import assert from "node:assert/strict";
import { test } from "node:test";
import { PATH } from "../src/contract.ts";
import { CONTESTED, LEVELS, SIDES, levels, plainer, sides, smooth, spent, thresholds, type Grid } from "../src/heat.ts";

const grid = (columns: number, rows: number, filled: Record<number, number>): Grid => ({
  columns, rows, values: Array.from({ length: columns * rows }, (_, at) => filled[at] ?? 0),
});
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

test("spreads the time around without losing any, even along a wall", () => {
  const { values } = smooth(grid(20, 12, { 0: 50, 130: 50 }));
  assert.ok(Math.abs(sum(values) - 100) < 1e-6);
  assert.ok((values[130] ?? 0) > (values[131] ?? 0) && (values[131] ?? 0) > (values[133] ?? 0));
});

test("a long wait in one place does not fade the rest", () => {
  const path = Object.fromEntries(Array.from({ length: 200 }, (_, at) => [at, 10]));
  const picture = levels(grid(20, 12, { ...path, 210: 300 }), 20, 12);
  assert.equal(picture[210], LEVELS);
  assert.ok((picture[45] ?? 0) >= 3);
  assert.equal(picture[239], 0);
});

test("shows nothing where nobody went", () => {
  const empty = grid(4, 3, {});
  assert.deepEqual(thresholds(empty), Array(LEVELS).fill(Infinity));
  assert.ok(levels(empty, 8, 6).every((level) => level === 0));
});

test("follows a path between its steps, but not a new start", () => {
  const { columns } = PATH;
  // Ten cells to the right, away, then back at the other end.
  const { values, ...size } = spent([[0, 10, -1, columns - 1]]);
  assert.deepEqual(size, { columns: 80, rows: 54 });
  assert.ok(Math.abs(sum(values) - 3) < 1e-9);
  assert.deepEqual(values.flatMap((value, at) => (value > 0 ? [at] : [])), [0, 1, 2, 3, 4, 5, 79]);
  assert.equal(sum(spent([[0, columns - 1]]).values.slice(1, 79)), 0);
});

test("tells which team was there more, and where both were often", () => {
  const blue = grid(4, 3, { 0: 10, 1: 6, 2: 5, 9: 0.2 });
  const orange = grid(4, 3, { 1: 3, 2: 5, 3: 13, 10: 0.2 });
  const picture = sides(blue, orange, 4, 3);
  assert.deepEqual([...picture.slice(0, 4)], [SIDES, 1, CONTESTED, SIDES * 2]);
  // Hardly anyone.
  assert.deepEqual([picture[9], picture[10]], [0, 0]);
});

test("a small spot joins the zone around it, and a large one stays", () => {
  const [width, height] = [100, 60];
  const picture = new Uint8Array(width * height).fill(2);
  const fill = (x: number, y: number, size: number, level: number) => {
    for (let row = y; row < y + size; row++) picture.fill(level, row * width + x, row * width + x + size);
  };
  fill(10, 10, 3, 4);
  fill(50, 20, 12, 1);
  // In the corner, without going round to the other side.
  fill(97, 0, 3, 5);
  plainer(picture, width);
  assert.deepEqual([picture[11 * width + 11], picture[25 * width + 55], picture[99]], [2, 1, 2]);
  assert.equal(picture.filter((level) => level !== 2).length, 144);
});
