import assert from "node:assert/strict";
import { test } from "node:test";
import type { Car, Match, Missing, Player } from "@bakingcore/sdk";
import { Counter } from "../src/figures.ts";

const car = (changes: Partial<Car> = {}): Player["car"] => ({
  value: {
    speed: 60, boost: 33, boosting: false, onGround: true, onWall: false, powersliding: false,
    supersonic: false, demolished: false, demolishedBy: null, item: null, ...changes,
  },
});
const missing = (missing: Missing): Player["car"] => ({ missing });
const player = (shortcut: number, team: number, car: Player["car"]): Player => ({
  shortcut, team, car, id: "", name: `P${shortcut}`, loadout: [],
  stats: { score: 0, goals: 0, shots: 0, assists: 0, saves: 0, touches: 0, carTouches: 0, demos: 0 },
});
const match = (players: Player[], changes: Partial<Match> = {}): Match => ({
  key: "M", guid: null, startedAt: 0, joinedInProgress: false, phase: "playing", paused: false,
  perspective: "spectator", localPlayer: null, arena: "", playlist: null,
  clock: { seconds: 300, overtime: false }, teams: [], players, ball: { speed: 0, team: null },
  target: null, winner: null, savedReplay: null, replayPosition: null, ...changes,
});

test("adds up what the gauge loses, and not what happens to it otherwise", () => {
  const counter = new Counter();
  const see = (at: number, blue: Player["car"], changes: Partial<Match> = {}) =>
    counter.update(match([player(1, 0, blue)], changes), at);
  see(0, car({ boost: 100 }));
  see(500, car({ boost: 80, boosting: true }));
  // A pad taken while boosting for half a second.
  see(1000, car({ boost: 90, boosting: true }));
  assert.equal(counter.of(1).boost, 36.7);
  // Demolished, then back with another gauge.
  see(1500, car({ boost: 90, demolished: true, speed: 0 }));
  see(2000, missing("noCar"));
  see(2500, car());
  // A goal, then the kick-off.
  see(3000, car({ boost: 33 }));
  see(3500, car({ boost: 0 }), { phase: "goal" });
  see(4000, car({ boost: 33 }), { phase: "countdown" });
  see(4500, car({ boost: 23 }));
  assert.equal(counter.of(1).boost, 36.7);
  see(5000, car({ boost: 20 }));
  assert.equal(counter.of(1).boost, 39.7);
  // Neither the demolition nor the countdown slows the average down.
  assert.equal(counter.of(1).speed, 60);
});

test("knows only the user while they play", () => {
  const counter = new Counter();
  for (const at of [0, 500, 1000]) {
    counter.update(
      match([player(1, 0, car({ boost: 100 - at / 50 })), player(2, 0, missing("hidden")), player(5, 1, missing("hidden"))]),
      at,
    );
  }
  assert.deepEqual(counter.of(1), { boost: 20, speed: 60 });
  assert.deepEqual(counter.of(2), { boost: null, speed: null });
  assert.deepEqual(counter.teams.map(({ boost, speed }) => [boost, speed]), [[null, null], [null, null]]);
});

test("shares the ball between the teams from its first touch", () => {
  const counter = new Counter();
  const see = (at: number, team: number | null, changes: Partial<Match> = {}) =>
    counter.update(match([], { ball: { speed: 0, team }, ...changes }), at);
  see(0, 1, { phase: "countdown" });
  // The game still names the team of the last goal.
  see(100, 1);
  see(1000, 1);
  assert.equal(counter.teams[0].possession, null);
  counter.touch(200);
  see(1750, 0);
  counter.touch(-200);
  see(2000, 1);
  see(2100, 1, { paused: true });
  see(9000, 1);
  assert.deepEqual(counter.teams.map(({ possession, territory }) => [possession, territory]), [[0.75, 0.75], [0.25, 0.25]]);
});
