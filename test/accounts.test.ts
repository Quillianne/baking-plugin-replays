import assert from "node:assert/strict";
import { test } from "node:test";
import { Accounts, type AccountsOutside } from "../src/accounts.ts";
import type { SavedReplay } from "../src/folders.ts";
import type { HeaderPlayer } from "../src/header.ts";

const player = (name: string, account: string | null, team = 0): HeaderPlayer => ({
  name, account, team, bot: account === null, score: 0, goals: 0, assists: 0, saves: 0, shots: 0,
});
const replay = (name: string, players: HeaderPlayer[]) => ({ name, header: { players } }) as unknown as SavedReplay;

function bench(own: string[] = [], changes: Partial<AccountsOutside> = {}) {
  const calls: unknown[] = [];
  const given: string[][] = [];
  const replays = [
    replay("NEW", [player("Quillianne", "PS4|12"), player("Flan", null), player("Brioche", "Steam|7"), player("Twin", "Steam|8", 1), player("Twin", "Steam|9", 1)]),
    replay("OLD", [player("Before", "PS4|12")]),
  ];
  const outside: AccountsOutside = {
    call: async (name, account) => void calls.push([name, account]),
    own: () => own.map((id) => ({ id })),
    replays: async () => replays,
    replay: async (name) => replays.find((replay) => replay.name === name) ?? null,
    changed: (mine) => void given.push(mine.map(({ id }) => id)),
    warn: () => {},
    ...changes,
  };
  return { accounts: new Accounts(outside), outside, calls, given };
}

test("gives BakingCore what it knew, once, before it takes its list", async () => {
  const order: string[] = [];
  const { accounts, outside, calls } = bench(["Epic|34|0"], { changed: () => void order.push("changed") });
  const call = outside.call;
  outside.call = async (...all) => {
    order.push("given");
    await call(...all);
  };
  await accounts.linked("abc");
  assert.deepEqual(calls, []);
  await accounts.receive({ mine: [] });
  await accounts.receive({ mine: [{ id: "Epic|34", name: null }] });
  assert.deepEqual(calls, [["add", { id: "Epic|34|0" }], ["add", { id: "Epic|abc" }]]);
  assert.deepEqual(order, ["given", "given", "changed", "changed"]);
});

test("an account that BakingCore refuses does not stop the others", async () => {
  const { accounts, given } = bench(["Steam|1|1"], { call: async () => Promise.reject(new Error("no")) });
  await accounts.receive({ mine: [{ id: "Epic|34", name: "A" }] });
  assert.deepEqual(given, [["Epic|34"]]);
});

test("finds who the user is among the players of a replay", async () => {
  const { accounts, calls } = bench();
  assert.equal(await accounts.playersOf("NEW"), null);
  await accounts.receive({ mine: [{ id: "steam|7", name: "Brioche" }] });
  // Nothing tells the twins apart, and a bot is nobody.
  assert.deepEqual(await accounts.playersOf("NEW"), [
    { name: "Quillianne", team: 0, isMe: false },
    { name: "Brioche", team: 0, isMe: true },
  ]);
  await accounts.propose("NEW", { name: "Quillianne", team: 0 });
  assert.deepEqual(calls, [["propose", { id: "PS4|12", name: "Quillianne" }]]);
  await assert.rejects(accounts.propose("NEW", { name: "Flan", team: 0 }));
});

test("gives a name to an account, from the last replay", async () => {
  const { accounts, calls } = bench();
  await accounts.receive({ mine: [{ id: "PS4|12", name: null }, { id: "Epic|1", name: null }] });
  await accounts.name();
  assert.deepEqual(calls, [["add", { id: "PS4|12", name: "Quillianne" }]]);
});
