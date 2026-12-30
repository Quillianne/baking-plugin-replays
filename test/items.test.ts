import assert from "node:assert/strict";
import { test } from "node:test";
import type { Analysis, Happening, Play } from "../src/contract.ts";
import type { ItemKind } from "../src/panel/items.ts";

// The page reads its language from its address.
Object.assign(globalThis, { location: { search: "?language=en" } });
const { highlights, items } = await import("../src/panel/items.ts");

const event = (id: number, kind: Happening["kind"], seconds: number, more: Partial<Happening> = {}): Happening => ({
  id, kind, seconds, player: "Brioche", team: 0, other: null, epic: false, spot: null, ...more,
} as Happening);
const play = (id: number, kind: Play["kind"], seconds: number, more: Partial<Play> = {}): Play => ({
  id, kind, seconds, player: "Brioche", team: 0, other: null, ...more,
});
const analysis: Pick<Analysis, "events" | "plays"> = {
  events: [
    event(0, "goal", 20, { tags: ["pressure"] }),
    event(1, "save", 60, { player: "Croissant", team: 1, other: "Brioche" }),
    event(2, "goal", 90, { player: "Croissant", team: 1 }),
    event(3, "save", 120, { epic: true }),
  ],
  plays: [play(10, "kickoff", 2), play(11, "duel", 70, { player: "Croissant", team: 1, other: "Éclair" })],
};

test("puts the plays between the moments, in the order of time", () => {
  assert.deepEqual(items(analysis, new Set()).map(({ kind }) => kind), [
    "kickoff", "goal", "save", "duel", "goal", "save",
  ]);
  assert.deepEqual(items(analysis, new Set<ItemKind>(["duel", "save"])).map(({ id }) => id), [10, 0, 2]);
});

test("keeps what a player took part in, on either side", () => {
  assert.deepEqual(items(analysis, new Set(), "Éclair").map(({ id }) => id), [11]);
  assert.deepEqual(items(analysis, new Set(), "Brioche").map(({ id }) => id), [10, 0, 1, 3]);
});

test("tells the score after each goal, and the epic saves", () => {
  assert.deepEqual(
    highlights(analysis).map(({ id, score, tags }) => [id, score, tags]),
    [[0, "1 - 0", ["pressure"]], [2, "1 - 1", []], [3, "", []]],
  );
});
