import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { Analysis, Measures } from "../src/contract.ts";
import { Measurer, waiting, withMeasures, type Measured } from "../src/measure.ts";

const measures: Measures = {
  seconds: 100, boost: 900, collected: 800, stolen: 100, bigPads: 5, smallPads: 20, empty: 10, full: 5,
  speed: 60, distance: 1_600, supersonic: 0.2, ground: 0.5, lowAir: 0.4, highAir: 0.1, behindBall: 0.7,
  first: 0.3, second: 0.3, third: 0.4, duels: 4, duelsWon: 3, passes: 2, expected: 0,
};
const measured: Measured = {
  players: [
    { name: "Brioche", team: 0, ...measures },
    { name: "Éclair", team: 0, ...measures, seconds: 300, boost: 100, speed: 40 },
  ],
  goals: [{ frame: 604, tags: ["counterAttack"] }],
  plays: [
    { kind: "duel", frame: 900, player: "Brioche", team: 0, other: "Bagel" },
    { kind: "kickoff", frame: 60, player: "Bagel", team: null },
  ],
  expected: null,
  fieldHeld: [0.55, 0.45],
  ballHeld: { blue: 45, orange: 30, neutral: 25 },
};
const player = (name: string, team: number) =>
  ({ name, team, bot: false, score: 0, goals: 0, assists: 0, saves: 0, shots: 0, boost: 1, speed: 2 });
const figures = { boost: 1, speed: 2, possession: null, territory: 0.4 };
const analysis: Analysis = {
  title: null, map: null, score: [1, 0], seconds: 100, framesPerSecond: 30, touches: [], presence: [], complete: true,
  events: [{ id: 0, kind: "goal", seconds: 20, player: "Brioche", team: 0, other: null, epic: false, spot: null }],
  players: [player("Brioche", 0), player("Bagel", 1)],
  teams: [figures, figures],
};

test("adds the measures to what the decoder said", () => {
  const { events, plays, players, teams, expected, fieldHeld, neutral } = withMeasures(analysis, measured);
  assert.deepEqual(events[0]?.tags, ["counterAttack"]);
  assert.deepEqual(plays?.map(({ id, kind, seconds, other }) => [id, kind, seconds, other]), [
    [1, "kickoff", 2, null],
    [2, "duel", 30, "Bagel"],
  ]);
  assert.deepEqual([players[0]?.boost, players[0]?.speed, players[0]?.measures?.duelsWon], [900, 60, 3]);
  // Without a model for this match, zero would be a lie.
  assert.deepEqual([players[0]?.measures?.expected, expected], [null, null]);
  assert.deepEqual(fieldHeld, [0.55, 0.45]);
  // Nothing is known of this one: what the decoder said stays.
  assert.deepEqual([players[1]?.boost, players[1]?.measures], [1, null]);
  assert.deepEqual([teams?.[0].boost, teams?.[0].speed, teams?.[0].possession], [1_000, 45, 0.6]);
  assert.deepEqual([teams?.[1].possession, neutral], [0.4, 0.25]);
});

test("shows no figure that is about to change", () => {
  const { players, teams, measuring } = waiting(analysis);
  assert.deepEqual([players[0]?.boost, teams?.[0].speed, teams?.[0].territory, measuring], [null, null, 0.4, true]);
});

test("measures each replay once, one at a time, and survives a failure", async (context) => {
  const folder = await mkdtemp(join(tmpdir(), "measures-"));
  context.after(() => rm(folder, { recursive: true }));
  const script = join(folder, "worker.mjs");
  await writeFile(
    script,
    `import { parentPort, workerData } from "node:worker_threads";
     if (workerData.file.length === 0) throw new Error("no file");
     parentPort.postMessage(${JSON.stringify(measured)});`,
  );
  // The smallest module there is.
  const module = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  const measurer = new Measurer(module, pathToFileURL(script), join(folder, "kept"));
  const replay = { name: "ABC", savedAt: 5 };
  const failed = measurer.measure({ name: "DEF", savedAt: 1 }, new Uint8Array(0));
  const done = measurer.measure(replay, new Uint8Array(1));
  await assert.rejects(failed, /no file/);
  assert.deepEqual(await done, measured);
  assert.deepEqual(await measurer.known(replay), measured);
  assert.equal(await measurer.known({ ...replay, savedAt: 6 }), null);
  assert.equal(await measurer.known({ name: "DEF", savedAt: 1 }), null);
});
