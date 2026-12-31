import assert from "node:assert/strict";
import { test } from "node:test";
import { analyse, cellOf } from "../src/analysis.ts";
import { PATH } from "../src/contract.ts";
import type { Decoded } from "../src/decode.ts";
import type { ReplayHeader } from "../src/header.ts";
import { aim, spot } from "../src/nets.ts";

const FRAMES = 900;
const header: ReplayHeader = {
  title: "Final", map: "Stadium_P", guid: null, playedAt: null, startedAt: null, type: null, secondsPlayed: null, winner: null,
  score: [1, 0], frames: FRAMES, framesPerSecond: 30, goals: [], highlights: [], players: [],
};
const players = [
  { name: "Brioche", team: 0, boost: 300, seconds: 100, speeds: 6_000, demolitions: null, touches: null },
  { name: "Éclair", team: 0, boost: 100.04, seconds: 50, speeds: 1_500, demolitions: null, touches: null },
  { name: "Bagel", team: 1, boost: 250, seconds: 100, speeds: 5_000, demolitions: null, touches: null },
  { name: "Spectator", team: null, boost: 0, seconds: 0, speeds: 0, demolitions: null, touches: null },
];

/** A ball that follows `at` during these frames. */
function decoded(events: Decoded["events"], at: (frame: number) => number[] | null): Decoded {
  const ball = new Float32Array(FRAMES * 6).fill(NaN);
  for (let frame = 0; frame < FRAMES; frame++) ball.set(at(frame) ?? [], frame * 6);
  const cars = players.map(() => new Float32Array(FRAMES * 3).fill(NaN));
  const speeds = players.map(() => new Float32Array(FRAMES * 3));
  const boosts = players.map(() => new Float32Array(FRAMES).fill(NaN));
  return {
    frames: FRAMES, players, events, ball, cars, speeds, boosts, clock: [], playlist: null, teams: [null, null],
    playSeconds: 100, play: [], possession: [60, 20], territory: [0, 0],
  };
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

test("tells the clock of the match, unless it stands still", () => {
  const whole = decoded([], () => null);
  const clock: Decoded["clock"] = [[0, 300, false], [60, 299, false], [90, 0, true]];
  assert.deepEqual(analyse(header, { ...whole, clock }).clock, [[0, 300, false], [2, 299, false], [3, 0, true]]);
  assert.equal(analyse(header, { ...whole, clock: [[0, 300, false]] }).clock, undefined);
});

test("goes by the frames that were really recorded each second", () => {
  const whole = decoded([], () => null);
  const slow = analyse(header, { ...whole, play: [[0, 330], [400, 510]], playSeconds: 20 });
  assert.deepEqual([slow.framesPerSecond, slow.seconds], [22, FRAMES / 22]);
  assert.equal(slow.presence[0]?.path?.length, Math.floor((FRAMES / 22) * PATH.perSecond));
  assert.equal(analyse(header, whole).framesPerSecond, 30);
});

test("tells how fast each car goes on a field that lies on its side", () => {
  const whole = decoded([], () => null);
  // To the orange net, then to the right of who faces it.
  whole.speeds[0]?.set([0, 2_300, 0], 0);
  whole.speeds[0]?.set([1_040, 0, -310], 6 * 3);
  const [ball, team, , player] = analyse(header, whole).presence;
  assert.deepEqual([team?.speeds, team?.heights, ball?.boosts], [undefined, undefined, undefined]);
  assert.deepEqual(player?.speeds?.slice(0, 4), [23, 0, 0, -10]);
  assert.deepEqual(player?.climbs?.slice(0, 3), [0, -3, 0]);
  assert.equal(player?.speeds?.length, (player?.path?.length ?? 0) * 2);
});

test("tells how high everyone is, and what is left in each tank", () => {
  const whole = decoded([], (frame) => (frame === 0 ? [0, 0, 93.15, 500, -1_000, 720] : null));
  whole.cars[0]?.set([0, 0, 17], 6 * 3);
  whole.boosts[0]?.set([33.3], 6);
  const [ball, , , player] = analyse(header, whole).presence;
  assert.deepEqual([ball?.heights?.[0], ball?.climbs?.[0], ball?.speeds?.slice(0, 2)], [9, 7, [-10, -5]]);
  assert.deepEqual([player?.heights?.slice(0, 3), player?.boosts?.slice(0, 3)], [[0, 2, 0], [-1, 33, -1]]);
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
  const cell = cellOf(0, -5000);
  assert.deepEqual([cell % 40, Math.floor(cell / 40)], [3, 13]);
  assert.equal(presence[0]?.cells[cell], 99);
  // Five times a second, for thirty seconds.
  const place = cellOf(0, -5000, PATH);
  assert.deepEqual(presence.map(({ path }) => path?.length), [150, undefined, undefined, 150, 150, 150]);
  assert.ok(presence[0]?.path?.every((cell) => cell === place));
  assert.ok(presence[3]?.path?.every((cell) => cell === -1));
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

test("compares the teams, and leaves out what is not known", () => {
  const result = { bot: false, account: null, score: 0, goals: 0, assists: 0, saves: 0, shots: 0 };
  const known = { ...header, players: [{ ...result, name: "Éclair", team: 0 }, { ...result, name: "Late", team: 1 }] };
  const { teams, players: results } = analyse(known, decoded([], () => null));
  assert.deepEqual(teams, [
    { boost: 400, speed: 50, possession: 0.75, territory: null },
    { boost: 250, speed: 50, possession: 0.25, territory: null },
  ]);
  assert.deepEqual(results.map(({ boost, speed }) => [boost, speed]), [[100, 30], [null, null]]);
  assert.equal(analyse(known, null).teams, null);
});
