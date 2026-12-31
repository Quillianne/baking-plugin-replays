import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventKind, GameState, Match } from "@bakingcore/sdk";
import type { Analysis, Answer } from "../src/contract.ts";
import { clockAt } from "../src/clock.ts";
import { Desk } from "../src/desk.ts";
import { keysOf, press } from "../src/keys.ts";
import { Live } from "../src/live.ts";

const brioche = { shortcut: 1, name: "Brioche", team: 0 };
const bagel = { shortcut: 5, name: "Bagel", team: 1 };

const match = (changes: Partial<Match> = {}): Match => ({
  key: "M", guid: null, startedAt: 0, joinedInProgress: false, phase: "playing", paused: false,
  perspective: "player", localPlayer: 1, arena: "Stadium_P", playlist: null,
  clock: { seconds: 300, overtime: false }, teams: [], players: [], ball: { speed: 0, team: null },
  target: null, winner: null, savedReplay: null, replayPosition: null, ...changes,
});
const state = (of: Match | null): GameState => ({ connection: "connected", match: of });
const event = (at: number, kind: EventKind, inReplay = false) => ({ at, matchKey: "M", inReplay, ...kind });
const stat = (stat: string, player: typeof brioche, other: typeof brioche | null = null): EventKind => ({
  type: "statEarned",
  data: { stat, label: stat, player, other },
});
const clock = (seconds: number): EventKind => ({ type: "clockChanged", data: { seconds, overtime: false } });

test("tells a match while it takes place", () => {
  const live = new Live("M");
  live.update(state(match()));
  live.add(event(0, { type: "roundStarted" }));
  for (let second = 1; second <= 10; second++) live.add(event(second * 1000, clock(300 - second)));
  live.add(event(10_100, stat("Shot", brioche)));
  const location = { x: 446, y: 4800, z: 321 };
  live.add(event(10_400, { type: "ballHit", data: { players: [bagel], speedBefore: 90, speedAfter: 40, location } }));
  live.add(event(10_500, stat("Save", bagel)));
  live.add(event(10_500, stat("EpicSave", bagel)));
  live.add(event(10_600, stat("Demolish", brioche, bagel)));
  // What a goal replay shows already took place.
  live.add(event(11_000, stat("Save", bagel), true));

  const { analysis } = live;
  assert.equal(analysis?.seconds, 10);
  assert.deepEqual(
    analysis?.events.map(({ kind, seconds, player, other, epic }) => [kind, seconds, player, other, epic]),
    [
      ["save", 10.5, "Bagel", "Brioche", true],
      ["demolition", 10.6, "Brioche", "Bagel", false],
    ],
  );
  assert.deepEqual(analysis?.events[0]?.spot, { net: 1, x: 0.25, y: 0.499, expected: false });
  assert.deepEqual(analysis?.touches, [[0.9, 0.446, 1]]);
});

test("keeps the clock of the match, overtime included", () => {
  const live = new Live("M");
  live.update(state(match({ clock: { seconds: 1, overtime: false } })));
  live.add(event(0, { type: "roundStarted" }));
  live.add(event(500, stat("Shot", brioche)));
  live.add(event(1_000, clock(0)));
  // The ball is still in the air.
  live.add(event(3_500, stat("Shot", brioche)));
  live.add(event(5_000, { type: "clockChanged", data: { seconds: 0, overtime: true } }));
  live.add(event(9_000, { type: "clockChanged", data: { seconds: 1, overtime: true } }));
  live.add(event(9_200, stat("Shot", brioche)));
  const { analysis } = live;
  assert.ok(analysis);
  assert.deepEqual(analysis.events.map(({ seconds }) => clockAt(analysis, seconds)), ["0:01", "0:00", "+0:01"]);
});

test("goes by the time since the start when the clock stands still", () => {
  const live = new Live("M");
  live.update(state(match({ clock: { seconds: 0, overtime: false } })));
  live.add(event(0, { type: "roundStarted" }));
  assert.equal(live.analysis?.clock, undefined);
  assert.equal(clockAt({}, 125), "2:05");
});

const goal = (scorer: typeof brioche | null, x: number, y: number) => ({
  scorer, assister: null, lastTouch: scorer, speed: scorer ? 90 : 0, roundSeconds: 0, location: { x, y, z: 107 },
});

test("puts a goal where it went in, although the game first sends the place of the one before", () => {
  const live = new Live("M");
  live.update(state(match()));
  const spots = () => live.analysis?.events.map(({ team, spot }) => [team, spot && [spot.net, spot.x]]);

  // The place of a goal of the match before.
  live.add(event(1000, { type: "goalScored", data: goal(brioche, -158, -5237) }));
  assert.deepEqual(spots(), [[0, null]]);
  assert.equal(live.add(event(2000, { type: "goalReplayed", data: goal(null, -446, 5244) }, true)), true);
  assert.deepEqual(spots(), [[0, [1, 0.75]]]);

  // The one before again, in the wrong net, then in the right one.
  live.add(event(3000, { type: "goalScored", data: goal(bagel, -446, 5244) }));
  live.add(event(4000, { type: "goalReplayed", data: goal(null, 446, -5252) }, true));
  live.add(event(5000, { type: "goalScored", data: goal(bagel, 446, -5252) }));
  assert.deepEqual(spots(), [[0, [1, 0.75]], [1, [0, 0.75]], [1, null]]);
  live.add(event(6000, { type: "goalReplayed", data: goal(null, 0, -5269) }, true));

  // Its own place at once.
  live.add(event(7000, { type: "goalScored", data: goal(brioche, 446, 5391) }));
  assert.deepEqual(spots()?.slice(2), [[1, [0, 0.5]], [0, [1, 0.25]]]);

  // What the game shows after the end is any goal of the match.
  live.add(event(8000, { type: "goalScored", data: goal(bagel, 446, 5391) }));
  live.add(event(8100, { type: "matchEnded", data: { winner: 0 } }));
  assert.equal(live.add(event(9000, { type: "goalReplayed", data: goal(null, 0, -5269) }, true)), false);
  assert.deepEqual(spots()?.at(-1), [1, null]);
});

test("a goal without a scorer counts for the team of its true place", () => {
  const live = new Live("M");
  live.update(state(match()));
  live.add(event(1000, { type: "goalScored", data: { ...goal(null, 0, -5237), speed: 40 } }));
  assert.equal(live.analysis?.events[0]?.team, null);
  live.add(event(2000, { type: "goalReplayed", data: goal(null, 0, 5244) }, true));
  assert.equal(live.analysis?.events[0]?.team, 0);
});

/** A replay with a goal after 20 seconds and another after 60. */
const analysis = (): Analysis => ({
  title: "Final", map: null, score: [2, 0], seconds: 100, framesPerSecond: 30, players: [], touches: [], presence: [], complete: true,
  events: [20, 60].map((seconds, id) => ({ id, kind: "goal", seconds, player: "Brioche", team: 0, other: null, epic: false, spot: null })),
});

function desk(answer: () => Answer<Analysis> = () => ({ value: analysis(), problem: null })) {
  const sent: unknown[] = [];
  const read: string[] = [];
  const camera: unknown[] = [];
  const changes = { count: 0 };
  const desk = new Desk({
    send: async (command, source) => void sent.push([source, command]),
    read: async (source, name) => (read.push(`${source}/${name}`), answer()),
    changed: () => void changes.count++,
    opened: (source) => void camera.push(["opened", source]),
    moved: (source, player, team) => void camera.push(["moved", source, player, team]),
  });
  desk.follow([
    { id: "local", name: "", active: true, connection: "connected" },
    { id: "pc-1", name: "Salon", active: false, connection: "connected" },
  ]);
  return { desk, sent, read, camera, changes };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));
const replay = (frame: number, changes: Partial<Match> = {}) =>
  state(match({
    key: "R", perspective: "spectator", savedReplay: { fileName: "ABC", date: "" },
    replayPosition: { frame, seconds: frame / 30 }, ...changes,
  }));

test("shows the match, then the replay that the user opens, then their choice", async () => {
  const { desk: one, read } = desk();
  assert.equal(one.shown.kind, "nothing");
  one.update(state(match()), "local");
  assert.equal(one.shown.kind, "live");
  one.update(state(null), "local");
  assert.equal(one.shown.kind, "match");

  one.update(replay(0), "local");
  assert.equal(one.shown.loading, true);
  await settle();
  assert.deepEqual([one.shown.kind, one.shown.name, one.shown.inGame], ["replay", "ABC", true]);
  // The game opens it again after a move, first without a match, then without saying that it is one.
  one.update(state(null), "local");
  assert.deepEqual([one.shown.name, one.shown.inGame], ["ABC", true]);
  one.update(state(match({ key: "R2", perspective: "unknown" })), "local");
  assert.equal(one.shown.name, "ABC");
  one.update(replay(30, { key: "R2", savedReplay: null }), "local");
  assert.equal(one.shown.name, "ABC");

  one.choose({ source: "pc-1", name: "DEF" });
  await settle();
  assert.deepEqual([one.shown.name, one.shown.pc, one.shown.chosen, one.shown.inGame], ["DEF", "Salon", true, false]);
  assert.equal(one.shown.elsewhere, "replay");
  one.choose({ source: "local", name: "ABC" });
  assert.equal(one.shown.elsewhere, null);
  one.choose(null);
  one.update(state(match({ key: "M2" })), "local");
  assert.equal(one.shown.kind, "live");
  assert.equal(one.shown.elsewhere, null);

  // Only a match under way is worth going back to.
  one.choose({ source: "pc-1", name: "DEF" });
  await settle();
  assert.equal(one.shown.elsewhere, "live");
  one.update(state(null), "local");
  assert.equal(one.shown.elsewhere, null);
  assert.deepEqual(read, ["local/ABC", "pc-1/DEF", "local/ABC", "pc-1/DEF"]);
});

test("a replay that does not come back is no longer open in the game", async (context) => {
  const { desk: one, changes } = desk();
  one.update(replay(0), "local");
  await settle();
  context.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  one.update(state(null), "local");
  assert.equal(one.shown.inGame, true);
  const before = changes.count;
  context.mock.timers.tick(3000);
  assert.deepEqual([one.shown.name, one.shown.inGame, changes.count - before], ["ABC", false, 1]);
});

test("shows a replay before its players are measured", async () => {
  const answers = [{ ...analysis(), measuring: true }, { ...analysis(), title: "Measured" }];
  const { desk: one, read } = desk(() => ({ value: answers.shift() ?? null, problem: null }) as Answer<Analysis>);
  one.choose({ source: "local", name: "ABC" });
  await settle();
  assert.deepEqual(read, ["local/ABC", "local/ABC"]);
  assert.deepEqual([one.shown.analysis?.title, one.shown.analysis?.measuring], ["Measured", undefined]);
});

test("reads again once the other PC accepted", async () => {
  let problem: "refused" | null = "refused";
  const { desk: one } = desk(() => (problem ? { value: null, problem } : { value: analysis(), problem }));
  one.choose({ source: "pc-1", name: "DEF" });
  await settle();
  assert.equal(one.shown.problem, "refused");
  one.asked("pc-1");
  problem = null;
  await one.retry();
  assert.deepEqual([one.shown.problem, one.shown.asked, one.shown.analysis?.title], [null, false, "Final"]);
});

test("the keys go to the moments around", async () => {
  const { desk: one, sent, camera } = desk();
  one.update(state(null), "local");
  assert.equal(keysOf(one).next.disabled, true);
  await assert.rejects(press(one, "next"), /no moment/);
  one.update(replay(30 * 30), "local");
  await settle();
  const { previous, next } = keysOf(one);
  assert.deepEqual([previous.disabled, next.disabled, next.subtitle], [false, false, { en: "Goal", fr: "But" }]);
  await press(one, "next");
  assert.deepEqual(sent, [["local", { Command: "SeekReplay", Data: { Frame: 55 * 30 } }]]);
  assert.equal(keysOf(one).next.disabled, true);
  assert.deepEqual(camera, [["opened", "local"], ["moved", "local", "Brioche", 0]]);
});

test("the keys go to an attack once, from its first event", async () => {
  const value = analysis();
  const [goal, last] = value.events;
  assert.ok(goal && last);
  value.events = [
    { ...goal, id: 0, kind: "crossbar", player: "Éclair", seconds: 19 }, { ...goal, id: 1 }, { ...last, id: 2 },
  ];
  const { desk: one, sent, camera } = desk(() => ({ value, problem: null }));
  one.update(replay(0), "local");
  await settle();
  assert.deepEqual(keysOf(one).next.subtitle, { en: "Goal", fr: "But" });
  await press(one, "next");
  assert.deepEqual(sent, [["local", { Command: "SeekReplay", Data: { Frame: 14 * 30 } }]]);
  assert.deepEqual(camera.at(-1), ["moved", "local", "Brioche", 0]);
  one.update(replay(14 * 30), "local");
  await press(one, "next");
  assert.deepEqual(sent.at(-1), ["local", { Command: "SeekReplay", Data: { Frame: 55 * 30 } }]);
});

test("goes to a moment of the replay in the game while the page shows another", async () => {
  const { desk: one, sent, camera } = desk();
  // It was open before the plugin started, which leaves the camera alone.
  one.update(replay(0), "local");
  one.choose({ source: "pc-1", name: "DEF" });
  await settle();
  await assert.rejects(one.go(10), /not open/);
  await one.go(10, { source: "local", player: "Bagel", team: 1 });
  assert.deepEqual(sent, [["local", { Command: "SeekReplay", Data: { Frame: 300 } }]]);
  assert.deepEqual(camera, [["moved", "local", "Bagel", 1]]);
  await assert.rejects(one.go(10, { source: "pc-1" }), /not open/);
});

test("compares the match of the game, never a replay", () => {
  const { desk: one } = desk();
  one.update(state(match()), "local");
  one.update(state(null), "local");
  assert.equal(one.figures?.key, "M");
  one.update(replay(0), "local");
  assert.equal(one.figures, null);
});

test("knows when opening a replay would end a match", () => {
  const { desk: one } = desk();
  one.update(state(match()), "local");
  assert.equal(one.isPlaying("local"), true);
  one.update(state(match({ perspective: "spectator" })), "local");
  assert.equal(one.isPlaying("local"), false);
  one.update(state(match({ phase: "podium" })), "local");
  assert.equal(one.isPlaying("local"), false);
});

test("remembers the last matches for the plugins that keep them", () => {
  const { desk: one } = desk();
  one.update(state(match()), "local");
  one.update(state(match({ key: "M2" })), "local");
  assert.equal(one.seen("M2", "pc-1"), null);
  assert.equal(one.seen(match().key, "local")?.players.length, match().players.length);
  for (let index = 3; index < 12; index++) one.update(state(match({ key: `M${index}` })), "local");
  assert.equal(one.seen("M2", "local"), null);
});

test("tells the names and colors that the teams chose, and not the usual ones", () => {
  const live = new Live("M");
  const team = (number: number, name: string, primaryColor: string) =>
    ({ number, name, score: 0, primaryColor, secondaryColor: "#E5E5E5" });
  live.update(state(match({ teams: [team(1, "Orange", "#C26418"), team(0, "Fournil", "#0B7A55")] })));
  assert.deepEqual(live.analysis?.sides, [{ name: "Fournil", color: "#0b7a55" }, { name: null, color: null }]);
  live.update(state(match()));
  assert.deepEqual(live.analysis?.sides, [{ name: null, color: null }, { name: null, color: null }]);
});
