/** The decoder, on a real file given by whoever runs the tests. */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { analyse } from "../src/analysis.ts";
import { Decoder } from "../src/decode.ts";
import { parseHeader } from "../src/header.ts";

const code = new Uint8Array(await readFile(new URL("../dist/decoder.wasm", import.meta.url)));
const file = process.env.REPLAY;

test("refuses what is not a replay", async () => {
  const decoder = new Decoder(code);
  await assert.rejects(decoder.decode(new Uint8Array(1000)));
  await assert.rejects(decoder.decode(new Uint8Array(0)));
});

test("finds what the statistics of the game count", { skip: file ? false : "set REPLAY to a file" }, async () => {
  const bytes = await readFile(file ?? "");
  const header = parseHeader(bytes);
  const { events, complete, presence } = analyse(header, await new Decoder(code).decode(bytes));
  assert.ok(complete && presence.length === header.players.length + 3);
  const count = (kind: string, name: string) =>
    events.filter((event) => event.kind === kind && event.player === name).length;
  for (const { name, goals, saves } of header.players) {
    assert.deepEqual([name, count("goal", name), count("save", name)], [name, goals, saves]);
  }
  for (const { kind, spot } of events) {
    if (kind === "goal" || kind === "save") assert.ok(spot, `no place for this ${kind}`);
  }
});
