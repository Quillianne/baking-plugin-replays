import assert from "node:assert/strict";
import { test } from "node:test";
import { PATH, type Presence } from "../src/contract.ts";
import { ROWS, front, fronts, furtherFor, held, type Front, type Place } from "../src/front.ts";

const middleRow = (PATH.rows - 1) / 2;
/** Where the front is on a row. */
const on = (row: number, line: Front | null) => line?.[Math.round((row / (PATH.rows - 1)) * (ROWS - 1))] ?? NaN;
const mirrored = (team: Place[]) => team.map(([column, row]): Place => [PATH.columns - column, row]);

test("stays in the middle for a kick-off", () => {
  const blue: Place[] = [[30, 20], [30, 88], [15, 54]];
  const line = front(blue, mirrored(blue));
  assert.ok(line?.every((column) => Math.abs(column - PATH.columns / 2) < 1e-6));
  assert.ok(Math.abs(held([line ?? []]) - 0.5) < 1e-6);
});

test("goes past each player, and leaves the others alone", () => {
  const line = front([[100, 20], [30, 80]], [[130, 50], [140, 90]]);
  assert.ok(on(20, line) > 100);
  // It stays ahead of who is far behind, without coming back to them.
  assert.ok(on(80, line) > 60 && on(80, line) < on(20, line));
});

test("opponents push it back", () => {
  const alone = on(20, front([[100, 20], [30, 80]], [[130, 50], [140, 90]]));
  const met = on(20, front([[100, 20], [30, 80]], [[130, 50], [85, 22]]));
  assert.ok(met < alone - 5);
  // Each one went past the other: it is between them.
  assert.ok(met > 85 && met < 100);
});

test("is the same from both ends", () => {
  const [blue, orange]: [Place[], Place[]] = [[[100, 20], [30, 80]], [[130, 50], [85, 22]]];
  const [one, other] = [front(blue, orange), front(mirrored(orange), mirrored(blue))];
  one?.forEach((column, at) => assert.ok(Math.abs(column + (other?.[at] ?? 0) - PATH.columns) < 0.5));
});

test("leaves out the time without a ball, and those without a car", () => {
  const cell = ([column, row]: Place) => row * PATH.columns + column;
  const one = (player: string, team: number | null, path: number[]): Presence => ({ player, team, cells: [], path });
  const all = fronts([
    one("", null, [cell([80, 54]), -1, cell([80, 54])]),
    { player: "", team: 0, cells: [] },
    one("a", 0, [cell([40, 54]), cell([40, 54]), -1]),
    one("b", 1, [cell([120, 54]), cell([120, 54]), cell([60, 54])]),
  ]);
  assert.equal(all[1], null);
  assert.ok(Math.abs(on(middleRow, all[0] ?? null) - 80) < 1);
  // Nobody is left to stop them.
  assert.ok(on(middleRow, all[2] ?? null) < 60);
  assert.equal(front([], []), null);
});

test("tells how far a team held the field, for a part of the time", () => {
  const all = [20, 40, 60, 80, 100].map((column) => new Array<number>(ROWS).fill(column));
  assert.deepEqual([1, 0.5, 0].map((part) => furtherFor(all, part)[0]), [20, 60, 100]);
  assert.deepEqual(furtherFor([], 0.5), []);
});
