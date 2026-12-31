import assert from "node:assert/strict";
import { test } from "node:test";
import { control, steady } from "../src/control.ts";
import type { Decoded } from "../src/decode.ts";

/** The ball stays in the middle, and `at` gives how far each player is, blue then orange. */
function decoded(frames: number, at: (frame: number) => [number, number], play: Decoded["play"] = [[0, frames]]): Decoded {
  const cars = [0, 1].map((index) =>
    Float32Array.from({ length: frames * 3 }, (_, i) => (i % 3 === 0 ? (at(Math.floor(i / 3))[index] ?? NaN) : 0)),
  );
  const players = [0, 1].map((team) => ({ name: `${team}`, team, boost: 0, seconds: 0, speeds: 0, demolitions: null, touches: null }));
  return {
    frames, players, events: [], clock: [], playlist: null, teams: [null, null], playSeconds: 0, play, possession: [0, 0], territory: [0, 0],
    ball: new Float32Array(frames * 6), cars, speeds: [], boosts: [],
  };
}

test("shares the time between the teams, both and nobody", () => {
  const parts: [number, number][] = [[200, 3000], [3000, 200], [300, 300], [2000, 2000]];
  const match = decoded(400, (frame) => parts[Math.floor(frame / 100)] ?? [NaN, NaN]);
  assert.deepEqual(control(match, 30), { blue: 0.25, orange: 0.25, contested: 0.25, free: 0.25 });
});

test("counts only while the ball is in play", () => {
  const match = decoded(300, (frame) => (frame < 100 ? [100, 5000] : [5000, 100]), [[100, 300]]);
  assert.equal(control(match, 30)?.orange, 1);
  assert.equal(control(decoded(30, () => [100, 100], []), 30), null);
});

test("an opponent who only follows does not contest", () => {
  assert.equal(control(decoded(100, () => [150, 450]), 30)?.blue, 1);
});

test("does not flicker at the edge, nor when someone drives by", () => {
  // It moves a little around the distance that takes the ball.
  const edge = decoded(100, (frame) => [frame % 2 ? 960 : 1080, 5000]);
  assert.equal(control(edge, 30)?.blue, 1);
  assert.deepEqual(steady([...Array(20).fill("blue"), "contested", "free", ...Array(20).fill("blue")], 9), [["blue", 42]]);
});

test("a player without a car is not at the ball", () => {
  assert.equal(control(decoded(60, () => [NaN, 100]), 30)?.orange, 1);
});
