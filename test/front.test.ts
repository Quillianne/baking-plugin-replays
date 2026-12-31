import assert from "node:assert/strict";
import { test } from "node:test";
import { FIELD, PATH, type Presence } from "../src/contract.ts";
import { arrival, carOf, chance, ground, groundAt, held, wayOf, type Car, type Front, type Model } from "../src/front.ts";

/** Both from 0 to 1, and still unless told. */
const car = (x: number, y: number, speed: Car["speed"] = [0, 0]): Car => ({ x: x * FIELD.length, y: y * FIELD.width, speed });
/** Where the front is on a row. */
const on = (y: number, line: Front | null) => line?.[Math.min(Math.floor(y * line.length), line.length - 1)] ?? NaN;
const MODELS: Model[] = ["full", "light"];
const near = (value: number, expected: number, within = 0.03) =>
  assert.ok(Math.abs(value - expected) <= within, `${value} is not ${expected}`);

test("a car takes longer to go far, or to turn round, and less with speed", () => {
  const still = arrival(car(0.5, 0.5), 9_000, 4_096);
  assert.ok(still < arrival(car(0.5, 0.5), 11_000, 4_096));
  assert.ok(arrival(car(0.5, 0.5, [1_500, 0]), 9_000, 4_096) < still);
  assert.ok(arrival(car(0.5, 0.5, [-1_500, 0]), 9_000, 4_096) > still);
  // From a stop to the top speed takes 2300 / 1600 seconds, over 1653 units.
  near(arrival({ x: 0, y: 0, speed: [0, 0] }, 1_653.1, 0), 2_300 / 1_600, 1e-3);
  assert.equal(arrival(car(0.5, 0.5), 6_000, 4_096), 0);
});

test("tells how likely a team is to get the ball", () => {
  near(chance([1, 2], [2, 1], 0), 0.5, 1e-9);
  assert.ok(chance([1], [2], 0) > 0.8 && chance([1], [2], 0) < 1);
  // The lead is lost while the ball is on its way.
  near(chance([1], [2], 8), 0.5, 0.01);
  // Two cars are more than one.
  assert.ok(chance([1, 1], [1], 0) > 0.6);
  assert.deepEqual([chance([1], [], 0), chance([], [1], 0)], [1, 0]);
});

for (const model of MODELS) {
  const front = (blue: Car[], orange: Car[]) => ground(blue, orange, null, model)?.line ?? null;

  test(`${model}: stays in the middle for a kick-off`, () => {
    const line = front([car(0.2, 0.2), car(0.1, 0.5)], [car(0.8, 0.2), car(0.9, 0.5)]);
    assert.ok(line?.every((x) => Math.abs(x - 0.5) < 0.02));
    near(held(line ?? []), 0.5, 0.02);
  });

  test(`${model}: goes with the players who advance, and opponents push it back`, () => {
    const behind = [car(0.95, 0.5)];
    const alone = front([car(0.7, 0.2), car(0.3, 0.8)], behind);
    assert.ok(on(0.2, alone) > 0.7 && on(0.8, alone) < on(0.2, alone));
    assert.ok(on(0.2, front([car(0.7, 0.2), car(0.3, 0.8)], [...behind, car(0.75, 0.2)])) < on(0.2, alone));
    // A car that comes fast holds more than one that leaves.
    const speeds = ([1_500, -1_500] as const).map((speed) => on(0.5, front([car(0.4, 0.5, [speed, 0])], [car(0.6, 0.5)])));
    assert.ok((speeds[0] ?? 0) > (speeds[1] ?? 0) + 0.05);
  });

  test(`${model}: leaves to a team the ground behind its attack, even when nobody is there`, () => {
    // All in the corner of orange, who is a little closer to the rest of the field.
    const line = front([car(0.86, 0.15), car(0.88, 0.25)], [car(0.85, 0.2), car(0.9, 0.35)]);
    assert.ok(held(line ?? []) > 0.7);
  });

  test(`${model}: pushes back a team without a car`, () => {
    assert.ok(held(front([car(0.5, 0.5)], []) ?? []) > 0.7);
    assert.ok(held(front([], [car(0.5, 0.5)]) ?? []) < 0.3);
    assert.equal(front([], []), null);
  });
}

test("gives the place where the ball lands to the team that can be there", () => {
  // Orange is just below the ball, which flies over it to blue.
  const cars = [[car(0.75, 0.5)], [car(0.5, 0.5)]] as const;
  const at = (ball: Car) => {
    const { columns, rows, values } = ground([...cars[0]], [...cars[1]], ball, "full")?.sure ?? { columns: 0, rows: 0, values: [] };
    return values[Math.floor(rows / 2) * columns + Math.floor(columns * 0.53)] ?? NaN;
  };
  assert.ok(at({ ...car(0.5, 0.5), height: 92, climb: 0 }) < -0.5);
  const over = at({ ...car(0.35, 0.5, [2_000, 0]), height: 1_500, climb: 500 });
  assert.ok(over > at({ ...car(0.5, 0.5), height: 92, climb: 0 }), `${over}`);
  // It is known a little before it gets there, and stays on the field.
  const way = wayOf({ ...car(0.35, 0.5, [2_000, 0]), height: 1_500, climb: 500 });
  assert.ok((way[20]?.x ?? 0) > 6_000 && way.every(({ up }) => up > 90));
  assert.deepEqual(wayOf(car(0.5, 0.5)), [{ x: 6_000, y: 4_096, up: 0 }]);
});

test("finds the cars and their speed in the paths", () => {
  const cell = (column: number, row: number) => row * PATH.columns + column;
  const one = (player: string, team: number | null, path: number[]): Presence => ({ player, team, cells: [], path });
  const moving = one("a", 0, [cell(20, 54), cell(22, 54), cell(24, 54), -1, cell(150, 54)]);
  assert.deepEqual(carOf(moving, 2)?.speed.map(Math.round), [750, 0]);
  assert.equal(carOf(moving, 3), null);
  // Put somewhere else.
  assert.deepEqual(carOf(moving, 4)?.speed, [0, 0]);
  // What the replay says comes first.
  assert.deepEqual(carOf({ ...moving, speeds: [0, 0, 0, 0, 12, -5] }, 2)?.speed, [1_200, -500]);
  // How high it is and its boost too, when they are known.
  const known = { ...moving, speeds: [0, 0, 0, 0, 12, -5], heights: [0, 0, 25], climbs: [0, 0, -3], boosts: [0, 0, 50] };
  const { height, climb, boost } = carOf(known, 2) ?? {};
  assert.deepEqual([height, climb, boost], [250, -300, 1.5]);
  assert.equal(carOf({ ...known, boosts: [0, 0, -1] }, 2)?.boost, undefined);
  const all = [one("", null, [cell(80, 54)]), { player: "", team: 0, cells: [] }, moving, one("b", 1, Array(5).fill(cell(135, 54)))];
  const lineAt = (step: number) => groundAt(all, step, "light")?.line ?? null;
  assert.ok(on(0.5, lineAt(2)) < 0.6);
  assert.ok(held(lineAt(3) ?? []) < held(lineAt(2) ?? []));
});
