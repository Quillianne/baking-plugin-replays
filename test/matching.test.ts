import assert from "node:assert/strict";
import { test } from "node:test";
import type { Clues } from "../src/contract.ts";
import type { SavedReplay } from "../src/folders.ts";
import { find } from "../src/matching.ts";

const START = new Date(2026, 11, 28, 21, 0).getTime();
const MINUTE = 60_000;
const match: Clues = {
  key: "K", guid: "0123456789abcdef0123456789abcdef", startedAt: START, endedAt: START + 6 * MINUTE,
  score: { blue: 3, orange: 2 }, finished: true,
  players: [
    { id: "Steam|1|0", name: "Brioche", team: 0 },
    { id: "Epic|ab|0", name: "Bagel", team: 1 },
  ],
};

function replay(name: string, { guid = null as string | null, minutes = 6, score = [3, 2] as [number, number], names = ["Brioche", "Bagel"], startedAt = null as number | null } = {}): SavedReplay {
  const numbers = { bot: false, score: 0, goals: 0, assists: 0, saves: 0, shots: 0 };
  const playedAt = START + minutes * MINUTE;
  return {
    name, path: name, savedAt: playedAt,
    header: {
      title: name, map: null, guid, playedAt, startedAt, type: null, secondsPlayed: null, winner: null, score, frames: 1, framesPerSecond: 30, goals: [], highlights: [],
      players: names.map((name, index) => ({ name, account: null, team: index % 2, ...numbers })),
    },
  };
}
const status = (replays: SavedReplay[], clues = match, answers = null as Parameters<typeof find>[2]) => {
  const found = find(clues, replays, answers);
  return [found.status, ...found.replays.map(({ name }) => name)];
};

test("the identifier of the match is enough", () => {
  const same = replay("same", { guid: "{01234567-89AB-CDEF-0123-456789ABCDEF}", minutes: 400, score: [0, 0], names: [] });
  assert.deepEqual(status([replay("other"), same]), ["found", "same"]);
});

test("without it, the players, the score and the time are", () => {
  const others = [
    replay("score", { score: [2, 2] }),
    replay("players", { names: ["Flan", "Pretzel"] }),
    replay("day before", { minutes: -1400 }),
    replay("day after", { minutes: 1400 }),
  ];
  assert.deepEqual(status([...others, replay("this")]), ["found", "this"]);
  assert.deepEqual(status(others), ["none"]);
  assert.deepEqual(status([]), ["none"]);
});

test("the time of the servers comes before the one of a PC", () => {
  assert.deepEqual(status([replay("this", { minutes: 126, startedAt: START })]), ["found", "this"]);
  assert.deepEqual(status([replay("other", { startedAt: START - 60 * MINUTE })]), ["none"]);
});

test("a name that changed does not hide an account", () => {
  const one = replay("one", { names: ["New name", "Bagel"] });
  const player = one.header?.players[0];
  if (player) player.account = "Steam|1";
  assert.deepEqual(status([one]), ["found", "one"]);
});

test("two that look the same are for the user to tell, once", () => {
  const both = [replay("first", { minutes: 5 }), replay("second", { minutes: 12 })];
  assert.deepEqual(status(both).toSorted(), ["first", "second", "unsure"]);
  assert.deepEqual(status(both, match, { yes: "second", no: [] }), ["found", "second"]);
  assert.deepEqual(status(both, match, { yes: null, no: ["second"] }), ["found", "first"]);
  assert.deepEqual(status(both, match, { yes: null, no: ["first", "second"] }), ["none"]);
});

test("a match left before its end is never sure", () => {
  const left = { ...match, finished: false, score: { blue: 1, orange: 0 } };
  assert.deepEqual(status([replay("this")], left), ["unsure", "this"]);
  assert.deepEqual(status([replay("less", { score: [0, 4] })], left), ["none"]);
});
