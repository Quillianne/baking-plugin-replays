import assert from "node:assert/strict";
import { test } from "node:test";
import { FIELD } from "../src/contract.ts";
import { flight, type Vector } from "../src/flight.ts";

/** Its place at each tenth of a second. */
const follow = (from: Vector, speed: Vector, seconds: number) => flight(from, speed, seconds * 10 + 1, 6);

test("a ball falls, then bounces lower and lower", () => {
  const heights = follow([0, 0, 1_000], [0, 0, 0], 4).map(([, , up]) => up);
  assert.equal(heights[0], 1_000);
  // Half of the gravity after one second.
  assert.ok(Math.abs((heights[10] ?? 0) - 675) < 12);
  const least = heights.findIndex((up, at) => up < (heights[at + 1] ?? 0));
  const most = Math.max(...heights.slice(least));
  assert.ok(most > 300 && most < 500, `goes back up to ${most}`);
  assert.ok(heights.every((up) => up >= 91));
});

test("a ball stays between the walls, and goes in the net", () => {
  for (const [along, across] of [[0, 1], [1, 1], [-1, 1], [-1, -0.6]] as const) {
    for (const up of [0, 900]) {
      for (const place of follow([0, 0, 500], [along * 3_000, across * 3_000, up], 4)) {
        assert.ok(Math.abs(place[0]) < FIELD.goalLine && Math.abs(place[1]) < FIELD.width / 2 && place[2] < 2_044, `${place}`);
      }
    }
  }
  assert.ok((follow([3_000, 0, 100], [2_500, 0, 0], 2).at(-1)?.[0] ?? 0) > FIELD.goalLine);
  // Beside the net, it comes back.
  assert.ok((follow([3_000, 2_000, 300], [2_500, 0, 0], 2).at(-1)?.[0] ?? 0) < 4_500);
});

test("a ball that rolls into a wall climbs it", () => {
  const places = follow([0, 3_000, 93], [0, 2_000, 0], 1);
  assert.ok(Math.max(...places.map(([, , up]) => up)) > 250);
});
