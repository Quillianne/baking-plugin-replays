import assert from "node:assert/strict";
import { test } from "node:test";
import { analyse, cellOf } from "../src/analysis.ts";
import type { Decoded } from "../src/decode.ts";
import type { ReplayHeader } from "../src/header.ts";
import { aim, spot } from "../src/nets.ts";

const FRAMES = 900;
const header: ReplayHeader = {
  title: "Final", map: "Stadium_P", guid: null, playedAt: null,
  score: [1, 0], frames: FRAMES, framesPerSecond: 30, goals: [], highlights: [], players: [],
};
const players = [
  { name: "Brioche", team: 0 },
  { name: "Éclair", team: 0 },
  { name: "Bagel", team: 1 },
];

/** A ball that follows `at` during these frames. */
function decoded(events: Decoded["events"], at: (frame: number) => number[] | null): Decoded {
  const ball = new Float32Array(FRAMES * 6).fill(NaN);
  for (let frame = 0; frame < FRAMES; frame++) ball.set(at(frame) ?? [], frame * 6);
  const cars = players.map(() => new Float32Array(FRAMES * 3).fill(NaN));
  return { frames: FRAMES, players, events, ball, cars };
}

test("tells a goal with its pass, its shot and its place", () => {
  const goals = [{ frame: 300, player: "Brioche", team: 0 }];
  const events = [
    { frame: 280, kind: "shot", player: 0 },
    { frame: 300, kind: "goal", player: 0 },
    { frame: 303, kind: "assist", player: 1 },
  ];
  // Goes in halfway up, half a post to the left of someone who faces the orange net.
  const { events: told } = analyse(
    { ...header, goals, highlights: [290] },
    decoded(events, (frame) => [446, 5120 + (frame - 299) * 60, 321, 0, 1800, 0]),
  );
  assert.equal(told.length, 1);
  const [goal] = told;
  assert.deepEqual([goal?.kind, goal?.seconds, goal?.player, goal?.other], ["goal", 10, "Brioche", "Éclair"]);
  assert.equal(goal?.spot?.net, 1);
  assert.ok(Math.abs((goal?.spot?.x ?? 0) - 0.25) < 0.01);
  assert.ok(Math.abs((goal?.spot?.y ?? 0) - 0.5) < 0.01);
  assert.equal(goal?.spot?.expected, false);
});

test("a save shows where the ball was going, and takes the shot", () => {
  const events = [
    { frame: 300, kind: "save", player: 2 },
    { frame: 300, kind: "epicSave", player: 2 },
    { frame: 301, kind: "shot", player: 0 },
    { frame: 600, kind: "shot", player: 2 },
  ];
  const { events: told } = analyse(
    header,
    // Straight to the orange net, then away from it.
    decoded(events, (frame) =>
      frame < 300 ? [0, 3000 + (frame - 200) * 10, 300, 0, 3000, 200] : [0, 4000, 300, 2000, -800, 0],
    ),
  );
  assert.deepEqual(told.map(({ kind }) => kind), ["save", "shot"]);
  const [save] = told;
  assert.deepEqual([save?.player, save?.other, save?.epic, save?.spot?.net], ["Bagel", "Brioche", true, 1]);
  assert.equal(save?.spot?.expected, true);
  assert.equal(save?.spot?.x, 0.5);
});

test("a highlight that nothing explains stays one", () => {
  const { events } = analyse({ ...header, highlights: [100] }, decoded([], () => null));
  assert.deepEqual(events.map(({ kind }) => kind), ["highlight"]);
});

test("the start of the file is enough for the goals", () => {
  const goals = [{ frame: 300, player: "Brioche", team: 0 }];
  const analysis = analyse({ ...header, goals, highlights: [100] }, null);
  assert.deepEqual(analysis.events.map(({ kind }) => kind), ["highlight", "goal"]);
  assert.equal(analysis.complete, false);
  assert.deepEqual(analysis.presence, []);
});

test("counts the time spent in each part of the field", () => {
  const { presence } = analyse(header, decoded([], () => [0, -5000, 93, 0, 0, 0]));
  assert.deepEqual(presence.map(({ player, team }) => [player, team]), [
    ["", null], ["", 0], ["", 1], ["Brioche", 0], ["Éclair", 0], ["Bagel", 1],
  ]);
  // On the left, halfway down.
  const cell = cellOf(0, -5000) ?? -1;
  assert.deepEqual([cell % 40, Math.floor(cell / 40)], [3, 13]);
  assert.equal(presence[0]?.cells[cell], 99);
  assert.deepEqual(analyse({ ...header, map: "HoopsStadium_P" }, decoded([], () => null)).presence, []);
});

test("each net has its own left", () => {
  assert.ok(spot(1, { x: 800, z: 0 }).x < 0.1);
  assert.ok(spot(0, { x: 800, z: 0 }).x > 0.9);
});

test("a ball that goes wide has no place in the net", () => {
  assert.equal(aim({ x: 3000, y: 0, z: 93 }, { x: 0, y: 2000, z: 0 }, 1), null);
  assert.equal(aim({ x: 0, y: 0, z: 93 }, { x: 0, y: -2000, z: 0 }, 1), null);
});
