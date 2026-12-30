import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventKind, GameState, Match } from "@bakingcore/sdk";
import type { Analysis, Answer } from "../src/contract.ts";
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

/** A replay with a goal after 20 seconds and another after 60. */
const analysis = (): Analysis => ({
  title: "Final", map: null, score: [2, 0], seconds: 100, framesPerSecond: 30, players: [], touches: [], presence: [], complete: true,
  events: [20, 60].map((seconds, id) => ({ id, kind: "goal", seconds, player: "Brioche", team: 0, other: null, epic: false, spot: null })),
});

function desk(answer: () => Answer<Analysis> = () => ({ value: analysis(), problem: null })) {
  const sent: unknown[] = [];
  const read: string[] = [];
  const desk = new Desk({
    send: async (command, source) => void sent.push([source, command]),
    read: async (source, name) => (read.push(`${source}/${name}`), answer()),
    changed: () => {},
  });
  desk.follow([
    { id: "local", name: "", active: true, connection: "connected" },
    { id: "pc-1", name: "Salon", active: false, connection: "connected" },
  ]);
  return { desk, sent, read };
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
  // The game opens it again after a move, and does not say that it is one.
  one.update(state(match({ key: "R2", perspective: "unknown" })), "local");
  assert.equal(one.shown.name, "ABC");
  one.update(replay(30, { key: "R2", savedReplay: null }), "local");
  assert.equal(one.shown.name, "ABC");

  one.choose({ source: "pc-1", name: "DEF" });
  await settle();
  assert.deepEqual([one.shown.name, one.shown.pc, one.shown.chosen, one.shown.inGame], ["DEF", "Salon", true, false]);
  one.choose(null);
  one.update(state(match({ key: "M2" })), "local");
  assert.equal(one.shown.kind, "live");
  assert.deepEqual(read, ["local/ABC", "pc-1/DEF", "local/ABC"]);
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
  const { desk: one, sent } = desk();
  assert.equal(keysOf(one).next.disabled, true);
  await assert.rejects(press(one, "next"), /no moment/);
  one.update(replay(30 * 30), "local");
  await settle();
  const { previous, next } = keysOf(one);
  assert.deepEqual([previous.disabled, next.disabled, next.subtitle], [false, false, { en: "Goal", fr: "But" }]);
  await press(one, "next");
  assert.deepEqual(sent, [["local", { Command: "SeekReplay", Data: { Frame: 55 * 30 } }]]);
  assert.equal(keysOf(one).next.disabled, true);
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
