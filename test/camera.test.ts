import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameState, Match, Player } from "@bakingcore/sdk";
import { Camera } from "../src/camera.ts";
import type { Settings } from "../src/contract.ts";

const player = (shortcut: number, name: string, id: string): Player => ({
  shortcut, name, id, team: shortcut < 5 ? 0 : 1, loadout: [], car: { missing: "hidden" },
  stats: { score: 0, goals: 0, shots: 0, assists: 0, saves: 0, touches: 0, carTouches: 0, demos: 0 },
});
const players = [player(1, "Brioche", "Steam|12|0"), player(5, "Bagel", "Epic|34|0"), player(6, "Bot", "Unknown|0|0")];
const match = (changes: Partial<Match> = {}): Match => ({
  key: "R", guid: null, startedAt: 0, joinedInProgress: false, phase: "playing", paused: false,
  perspective: "spectator", localPlayer: null, arena: "", playlist: null,
  clock: { seconds: 300, overtime: false }, teams: [], players, ball: { speed: 0, team: null },
  target: null, winner: null, savedReplay: { fileName: "ABC", date: "" }, replayPosition: null, ...changes,
});

function camera(settings: Partial<Settings> = {}, me: string[] = ["Epic|34|0"]) {
  const sent: string[] = [];
  const remembered: unknown[] = [];
  const put: string[] = [];
  const camera = new Camera(
    {
      send: async (command, source) => {
        if (command.Command === "ChangePOV") sent.push(`${source} ${command.Data.Focus} ${command.Data.Perspective}`);
      },
      put: (source) => void put.push(source),
      remember: (accounts) => void remembered.push(accounts.map(({ id }) => id)),
    },
    settings,
    me.map((id) => ({ id })),
  );
  return { camera, sent, remembered, put };
}
const looking = (shortcut: number) => match({ target: { shortcut, name: "", team: null } });

test("starts a replay on the user, then leaves the camera alone", () => {
  const { camera: one, sent } = camera();
  one.opens("local", "abc", 0);
  // The replay before is still there.
  one.follow("local", match(), "OLD", 5_000);
  one.follow("local", match({ players: [] }), "ABC", 20_000);
  one.follow("local", match(), "ABC", 20_200);
  assert.deepEqual(sent, []);
  one.follow("local", match(), "ABC", 20_500);
  assert.deepEqual(sent, ["local 5 PlayerView"]);
  // The game did not take it.
  one.follow("local", looking(1), "ABC", 20_700);
  assert.equal(sent.length, 1);
  one.follow("local", looking(1), "ABC", 22_100);
  assert.equal(sent.length, 2);
  one.follow("local", looking(5), "ABC", 22_300);
  one.follow("local", looking(1), "ABC", 26_000);
  assert.equal(sent.length, 2);
});

test("does nothing without the user in the replay, or when they do not want it", () => {
  for (const [settings, me] of [[{}, ["Steam|99|0"]], [{}, []], [{ startOnMe: false }, ["Epic|34|0"]]] as const) {
    const { camera: one, sent } = camera(settings, [...me]);
    one.opens("local", null, 0);
    for (let now = 0; now < 30_000; now += 200) one.follow("local", match(), "ABC", now);
    assert.deepEqual(sent, []);
  }
});

test("says whether a replay starts on the user", () => {
  const { camera: one } = camera();
  assert.equal(one.startsOnMe("local", null, null), null);
  assert.equal(one.startsOnMe("local", match({ players: [] }), "ABC"), null);
  assert.equal(one.startsOnMe("local", match(), "ABC"), true);
  assert.equal(one.startsOnMe("pc-1", match(), "ABC"), false, "opened over there");
  one.opens("pc-1", "abc", 0);
  assert.equal(one.startsOnMe("pc-1", match(), "ABC"), true);
  assert.equal(camera({ startOnMe: false }).camera.startsOnMe("local", match(), "ABC"), false);
  assert.equal(camera({}, ["Steam|99|0"]).camera.startsOnMe("local", match(), "ABC"), false);
});

test("says when it put the camera on a player", async () => {
  const { camera: one, put } = camera({ viewOfMoment: true });
  one.moment("pc-1", "Brioche", 0, 0);
  assert.deepEqual(put, []);
  one.follow("pc-1", match(), "ABC", 1_000);
  await Promise.resolve();
  assert.deepEqual(put, ["pc-1"]);
});

test("gives up when the game never follows", () => {
  const { camera: one, sent } = camera();
  one.opens("local", null, 0);
  for (let now = 0; now < 30_000; now += 200) one.follow("local", match(), "ABC", now);
  assert.equal(sent.length, 4);
});

test("goes to the player of a moment, only if wanted", () => {
  const off = camera();
  off.camera.moment("local", "Brioche", 0, 0);
  off.camera.follow("local", match(), "ABC", 1_000);
  assert.deepEqual(off.sent, []);

  const { camera: one, sent } = camera({ viewOfMoment: true });
  one.moment("pc-1", "Brioche", 0, 0);
  one.follow("pc-1", match(), "ABC", 1_000);
  assert.deepEqual(sent, ["pc-1 1 PlayerView"]);
  // A highlight is about nobody.
  one.moment("pc-1", null, null, 2_000);
  one.follow("pc-1", match(), "ABC", 9_000);
  assert.equal(sent.length, 1);
});

test("takes the accounts that BakingCore keeps, and learns no other", () => {
  const { camera: one, remembered } = camera({}, ["Steam|12|0"]);
  one.give([{ id: "Epic|34" }]);
  one.learn({ connection: "connected", match: match({ perspective: "player", savedReplay: null, localPlayer: 1 }) });
  assert.deepEqual(one.accounts, [{ id: "Epic|34" }]);
  assert.deepEqual(remembered, [["Epic|34"]]);
});

test("remembers the accounts of the user, and no bot", () => {
  const { camera: one, remembered } = camera({}, []);
  const plays = (localPlayer: number, changes: Partial<Match> = {}): GameState => ({
    connection: "connected",
    match: match({ perspective: "player", savedReplay: null, localPlayer, ...changes }),
  });
  assert.equal(one.knowsMe, false);
  for (const shortcut of [6, 1, 1, 5, 1]) one.learn(plays(shortcut));
  one.learn(plays(5, { perspective: "spectator" }));
  assert.deepEqual(remembered, [["Steam|12|0"], ["Epic|34|0", "Steam|12|0"], ["Steam|12|0", "Epic|34|0"]]);
});
