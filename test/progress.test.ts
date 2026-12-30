import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProgressMatch } from "../src/contract.ts";
import type { SavedReplay } from "../src/folders.ts";
import type { HeaderPlayer } from "../src/header.ts";
import type { Measured } from "../src/measure.ts";
import { Progression, type Tools } from "../src/progress.ts";

const player = (name: string, account: string | null, team: number): HeaderPlayer => ({
  name, account, team, bot: false, score: 100, goals: 1, assists: 0, saves: 0, shots: 2,
});
const replay = (name: string, at: number, players: HeaderPlayer[], guid: string | null = name): SavedReplay => ({
  name, path: `/${name}`, savedAt: at + 5,
  header: { title: name, map: null, guid, playedAt: at, startedAt: null, type: null, secondsPlayed: null, winner: null, score: [1, 3], frames: 1, framesPerSecond: 30, goals: [], highlights: [], players },
});
const bagel = player("Bagel", "Epic|ab", 1);
const brioche = player("Brioche", "Steam|1", 0);
const measured = {
  players: [{ name: "Bagel", team: 1, boost: 900, speed: 50, seconds: 300, expected: 0 }],
  goals: [], plays: [], expected: null,
} as unknown as Measured;

function bench(replays: SavedReplay[], changes: Partial<Tools> = {}) {
  const kept = new Map<string, Measured>();
  const asked: string[] = [];
  const progression = new Progression({
    folders: { list: async () => replays, contents: async () => Buffer.alloc(0) },
    measurer: {
      known: async ({ name }) => kept.get(name) ?? null,
      measure: async ({ name }) => {
        asked.push(name);
        if (name === "broken") throw new Error("no");
        kept.set(name, measured);
        return measured;
      },
    },
    accounts: () => [{ id: "Epic|AB|0" }],
    isPlaying: () => false,
    warn: () => {},
    ...changes,
  });
  return { progression, asked };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

test("finds the matches of the user, once each, and tells them from their side", async () => {
  const { progression } = bench([
    replay("old", 1000, [bagel, brioche]),
    replay("other", 2000, [brioche]),
    replay("new", 3000, [brioche, bagel, player("Baba", null, 0)]),
    replay("again", 3000, [bagel], "new"),
  ]);
  const { knowsMe, matches } = await progression.read();
  assert.ok(knowsMe);
  const brief = ({ name, size, score, player }: ProgressMatch) => [name, size, score, player.name];
  assert.deepEqual(matches.map(brief), [["new", 2, [3, 1], "Bagel"], ["old", 1, [3, 1], "Bagel"]]);
  assert.ok(!("account" in matches[0]!.player));
});

test("works out what is missing aside, and does not insist", async () => {
  const { progression, asked } = bench([replay("broken", 2000, [bagel]), replay("fine", 1000, [bagel])]);
  assert.equal((await progression.read()).measuring, true);
  await settled();
  const { measuring, matches } = await progression.read();
  await settled();
  assert.equal(measuring, false);
  assert.deepEqual(asked, ["broken", "fine"]);
  assert.deepEqual(matches.map(({ player }) => player.boost ?? null), [null, 900]);
  assert.equal(matches[1]?.player.measures?.expected, null);
});

test("leaves the PC to the game during a match, and says when the user is not known", async () => {
  const replays = [replay("one", 1000, [bagel])];
  const playing = bench(replays, { isPlaying: () => true });
  assert.equal((await playing.progression.read()).measuring, false);
  await settled();
  assert.deepEqual(playing.asked, []);
  const { progression } = bench(replays, { accounts: () => [] });
  assert.deepEqual(await progression.read(), { knowsMe: false, measuring: false, matches: [] });
});

test("averages the figures, and compares the last matches with those before", async () => {
  // The texts of the page need to know its language.
  Object.assign(globalThis, { location: { search: "", hash: "" } });
  const { rowsOf, usualSize } = await import("../src/panel/progress.ts");
  const matches = Array.from({ length: 12 }, (_, index) => ({
    name: String(index), title: null, playedAt: -index, size: index < 7 ? 2 : 3, score: [1, 0] as [number, number],
    player: { ...bagel, score: index < 5 ? 300 : 100, measures: null },
  }));
  assert.equal(usualSize(matches), 2);
  const [score] = rowsOf(matches);
  assert.deepEqual([score?.last, score?.before, score?.points[0]?.at], [300, 100, -11]);
  assert.ok(Math.abs((score?.average ?? 0) - 183.33) < 0.01);
  assert.equal(rowsOf(matches.slice(0, 9))[0]?.last, null);
  assert.equal(rowsOf(matches).some(({ points }) => points.length === 0), false);
});
