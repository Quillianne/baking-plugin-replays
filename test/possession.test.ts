import assert from "node:assert/strict";
import { test } from "node:test";
import { add, held, neutralPart, type Held, type Team } from "../src/possession.ts";

/** The time of each side, from touches such as `[2, 0]`: the blue team after two seconds. */
function during(seconds: number, ...touches: [at: number, team: Team][]): number[] {
  const { blue, orange, neutral } = held(touches.map(([at, team]) => ({ at, team })), 0, seconds);
  return [blue, orange, neutral].map((value) => Math.round(value * 100) / 100);
}

test("a team has the ball from its first touch once it touches it again", () => {
  assert.deepEqual(during(4, [1, 0], [3, 0], [3.5, 0]), [3, 0, 1]);
  // Too late.
  assert.deepEqual(during(6, [1, 0], [4.5, 0]), [2, 0, 4]);
});

test("a single touch gives it for a second at most", () => {
  assert.deepEqual(during(5, [1, 1]), [0, 1, 4]);
  assert.deepEqual(during(5, [1, 1], [1.4, 0]), [1, 0.4, 3.6]);
  assert.deepEqual(during(2, [1.5, 1]), [0, 0.5, 1.5]);
});

test("a single touch of the other team only challenges", () => {
  assert.deepEqual(during(6, [0, 0], [2, 0], [3.5, 1], [6, 0]), [3, 1, 2]);
  assert.deepEqual(during(7, [0, 0], [2, 0], [3.5, 1], [6, 0], [6.5, 0]), [7, 0, 0]);
});

test("the other team takes it from its first touch", () => {
  // What came before is only held for a second.
  assert.deepEqual(during(6, [0, 0], [2, 0], [4, 1], [6, 1], [6.5, 1]), [3, 1, 2]);
  assert.deepEqual(during(7, [0, 0], [2, 0], [4, 1], [6, 1]), [3, 3, 1]);
});

test("nobody holds a ball that both touch at once", () => {
  assert.deepEqual(during(4, [1, 0], [1, 1]), [0, 0, 4]);
  // Unless one of them had it, and keeps it.
  assert.deepEqual(during(5, [0, 0], [1, 0], [2, 0], [2, 1], [4, 0]), [5, 0, 0]);
});

test("a touch told several times is one touch", () => {
  assert.deepEqual(during(5, [1, 0], [1.03, 0], [1.06, 1], [1.08, 0], [1.1, 1]), during(5, [1, 0], [1.06, 1]));
});

test("tells the neutral part of several stretches", () => {
  const one: Held = { blue: 2, orange: 1, neutral: 1 };
  assert.equal(neutralPart(add(one, { blue: 0, orange: 0, neutral: 4 })), 0.625);
  assert.equal(neutralPart(held([], 3, 3)), null);
});
