import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Decoded } from "../src/decode.ts";
import { ReplayFolders } from "../src/folders.ts";
import type { HeaderPlayer } from "../src/header.ts";
import { PlayedMatches } from "../src/played.ts";
import { replayBytes, type Sample } from "./replay-bytes.ts";

const START = Date.UTC(2026, 11, 28, 18);
const FRAMES = 9000;
const player = (name: string, account: string | null, team: number): HeaderPlayer => ({
  name, account, team, bot: account === null, score: 100, goals: 1, assists: 0, saves: 0, shots: 2,
});
const me = player("Brioche", "PS4|123", 0);
const mate = player("Éclair", "Steam|7", 0);
const foe = player("Bagel", "Epic|ab", 1);
const match = (changes: Sample = {}): Sample => ({
  guid: "0123456789abcdef0123456789abcdef", startedAt: START, type: "Online", seconds: 312.4,
  score: [2, 1], frames: FRAMES, players: [me, foe], ...changes,
});

const root = await mkdtemp(join(tmpdir(), "played-"));
after(() => rm(root, { recursive: true }));

async function bench(samples: Record<string, Sample>, decode: () => Promise<Decoded> = async () => Promise.reject(new Error("too new"))) {
  const folder = await mkdtemp(join(root, "demos-"));
  for (const [name, sample] of Object.entries(samples)) {
    await writeFile(join(folder, `${name}.replay`), replayBytes(sample));
  }
  const warnings: string[] = [];
  const accounts = [{ id: "ps4|123|0" }];
  const folders = new ReplayFolders([folder]);
  const played = new PlayedMatches({ folders, decode, accounts: () => accounts, warn: (message) => warnings.push(message) });
  return { played, warnings, accounts };
}

test("lists the matches where the user plays, once each", async () => {
  const { played, accounts } = await bench({
    first: match({ guid: "A1" }),
    last: match({ guid: "B2", startedAt: START + 600_000 }),
    again: match({ guid: "A1" }),
    others: match({ guid: "C3", players: [mate, foe] }),
    watched: match({ guid: "D4", players: [{ ...me, team: -1 }, mate, foe] }),
    training: match({ guid: "E5", type: "Training" }),
    alone: match({ guid: "F6", players: [me] }),
  });
  const { knowsMe, matches } = await played.list();
  assert.equal(knowsMe, true);
  assert.deepEqual(matches.map(({ guid, startedAt }) => [guid, startedAt]), [["B2", START + 600_000], ["A1", START]]);
  assert.equal(matches[1]?.endedAt, START + 300_000);
  accounts.length = 0;
  assert.deepEqual(await played.list(), { knowsMe: false, matches: [] });
});

test("an old file only has the time of its end", async () => {
  const { played } = await bench({ old: match({ guid: undefined, startedAt: undefined, date: "2026-12-28 21-14-05" }) });
  const end = new Date(2026, 11, 28, 21, 14, 5).getTime();
  assert.deepEqual((await played.list()).matches, [{ name: "old", guid: null, startedAt: end - 300_000, endedAt: end }]);
});

test("tells a match from the whole file", async () => {
  const ball = new Float32Array(FRAMES * 6).fill(NaN);
  // In the net a little before the goal is counted.
  ball.set([0, 5100, 100, 0, 3000, 0], 2995 * 6);
  const everywhere = new Float32Array(FRAMES * 3);
  const gone = new Float32Array(FRAMES * 3).fill(NaN, 3000);
  const drive = { boost: 0, seconds: 1, speeds: 1 };
  const decoded: Decoded = {
    frames: FRAMES, playlist: 11, teams: [null, null], ball, cars: [everywhere, gone, everywhere], speeds: [], boosts: [],
    players: [
      { name: "Brioche", team: 0, ...drive, demolitions: 2, touches: 40 },
      { name: "Éclair", team: 0, ...drive, demolitions: null, touches: null },
      { name: "Bagel", team: 1, ...drive, demolitions: 0, touches: 0 },
    ],
    events: [
      { frame: 500, kind: "epicSave", player: 0 },
      { frame: 700, kind: "demolition", player: 1, other: 2 },
      { frame: 3002, kind: "assist", player: 1 },
    ],
    clock: [[0, 300, false], [2990, 200, false], [8000, 0, false], [8100, 12, true]],
    playSeconds: 0, play: [[0, 8900]], possession: [0, 0], territory: [0, 0],
  };
  const goals = [{ frame: 3000, player: "Brioche", team: 0 }, { frame: 8900, player: "", team: 1 }];
  const { played } = await bench({ one: match({ goals, players: [me, mate, foe] }) }, async () => decoded);
  const told = await played.read("one");
  assert.ok(told?.complete);
  assert.deepEqual(
    [told.guid, told.playlist, told.type, told.winner, told.overtime, told.seconds],
    ["0123456789ABCDEF0123456789ABCDEF", 11, "Online", 0, true, 312],
  );
  assert.deepEqual(
    told.players.map(({ id, isMe, left, demolitions, touches, epicSaves }) => [id, isMe, left, demolitions, touches, epicSaves]),
    [["PS4|123", true, false, 2, 40, 1], ["Steam|7", false, true, 1, null, 0], ["Epic|ab", false, false, 0, 0, 0]],
  );
  assert.deepEqual(told.goals, [
    { clock: 200, overtime: false, team: 0, scorer: "Brioche", assister: "Éclair", speed: 108 },
    { clock: 12, overtime: true, team: 1, scorer: null, assister: null, speed: null },
  ]);
});

test("still tells the start of a file that is too recent", async () => {
  const { played, warnings } = await bench({ one: match({ goals: [{ frame: 3000, player: "Bagel", team: 1 }] }) });
  const told = await played.read("one");
  assert.equal(warnings.length, 1);
  assert.equal(told?.complete, false);
  assert.deepEqual([told?.playlist, told?.overtime, told?.goals[0]?.clock, told?.players[0]?.demolitions], [null, null, null, null]);
  assert.deepEqual(told?.score, [2, 1]);
  assert.equal(await played.read("gone"), null);
});
