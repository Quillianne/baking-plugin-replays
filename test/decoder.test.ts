/** The decoder, on a real file given by whoever runs the tests. */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { analyse } from "../src/analysis.ts";
import { decode } from "../src/decode.ts";
import { parseHeader } from "../src/header.ts";
import { Measurer, withMeasures } from "../src/measure.ts";

const dist = new URL("../dist/", import.meta.url);
const decoder = await WebAssembly.compile(await readFile(new URL("decoder.wasm", dist)));
const file = process.env.REPLAY;

test("refuses what is not a replay", async () => {
  await assert.rejects(decode(decoder, new Uint8Array(1000)));
  await assert.rejects(decode(decoder, new Uint8Array(0)));
  const measurer = new Measurer(decoder, new URL("measurer.js", dist), null);
  await assert.rejects(measurer.measure({ name: "", savedAt: 0 }, new Uint8Array(1000)));
});

test("finds what the statistics of the game count", { skip: file ? false : "set REPLAY to a file" }, async () => {
  const bytes = await readFile(file ?? "");
  const header = parseHeader(bytes);
  const measurer = new Measurer(decoder, new URL("measurer.js", dist), null);
  const measured = await measurer.measure({ name: "", savedAt: 0 }, bytes);
  const decoded = await decode(decoder, bytes);
  const { events, complete, presence, players } = withMeasures(analyse(header, decoded), measured);
  assert.ok(players.every(({ measures }) => measures));
  assert.ok(events.every(({ kind, tags }) => kind !== "goal" || tags));
  assert.ok(complete && presence.length === header.players.length + 3);
  const count = (kind: string, name: string) =>
    events.filter((event) => event.kind === kind && event.player === name).length;
  for (const { name, goals, saves } of header.players) {
    assert.deepEqual([name, count("goal", name), count("save", name)], [name, goals, saves]);
  }
  for (const { kind, spot } of events) {
    if (kind === "goal" || kind === "save") assert.ok(spot, `no place for this ${kind}`);
  }
  // Gone from the field, until the game gives them a new car.
  for (const { frame, kind, other } of decoded.events) {
    if (kind !== "demolition" || other === undefined) continue;
    const wreck = decoded.cars[other]?.subarray(frame * 3, (frame + 20) * 3);
    assert.ok(wreck?.every(Number.isNaN));
  }
});
