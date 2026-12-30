import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ReplayFolders, gameFolders, nameOf } from "../src/folders.ts";
import { parseHeader } from "../src/header.ts";
import { replayBytes } from "./replay-bytes.ts";

const root = await mkdtemp(join(tmpdir(), "replays-"));
after(() => rm(root, { recursive: true }));

test("reads the header of a replay", () => {
  const goals = [
    { frame: 600, player: "Brioche", team: 0 },
    { frame: 2700, player: "Größe ⚡", team: 1 },
  ];
  const highlights = [1200, 4000];
  const numbers = { score: 420, goals: 1, assists: 0, saves: 2, shots: 3 };
  const players = [
    { name: "Brioche", account: "Steam|7656", team: 0, bot: false, ...numbers },
    { name: "Éclair", account: "Epic|0123abcd", team: 0, bot: false, ...numbers },
    { name: "Flan", account: null, team: 1, bot: true, ...numbers },
  ];
  const guid = "0123456789ABCDEF0123456789ABCDEF";
  const date = "2026-12-28 21-14-05";
  const file = replayBytes({ title: "Finale é", guid, date, startedAt: 1_800_000_000_000, type: "Online", seconds: 300.5, winner: 1, score: [1, 1], goals, highlights, players });
  assert.deepEqual(parseHeader(file), {
    title: "Finale é",
    map: "Stadium_P",
    guid,
    playedAt: new Date(2026, 11, 28, 21, 14, 5).getTime(),
    startedAt: 1_800_000_000_000,
    type: "Online",
    secondsPlayed: 300.5,
    winner: 1,
    score: [1, 1],
    frames: 9000,
    framesPerSecond: 30,
    goals,
    highlights,
    players,
  });
});

test("tells who won, even without a goal of difference", () => {
  const winner = (sample: Parameters<typeof replayBytes>[0]) => parseHeader(replayBytes(sample)).winner;
  assert.equal(winner({ score: [2, 1] }), 0);
  assert.equal(winner({ score: [1, 1] }), null);
  assert.equal(winner({ score: [3, 1], winner: 1, forfeit: true }), 1);
  // The blue team is a zero, which the game leaves out.
  assert.equal(winner({ score: [1, 1], winner: 0, forfeit: true }), 0);
  assert.equal(winner({ score: [2, 1], winner: -1 }), null);
});

test("much of the header may be missing", () => {
  const { title, guid, playedAt, score } = parseHeader(replayBytes({ score: [0, 3] }));
  assert.deepEqual({ title, guid, playedAt, score }, { title: null, guid: null, playedAt: null, score: [0, 3] });
});

test("refuses a file that is cut short", () => {
  assert.throws(() => parseHeader(replayBytes({}).subarray(0, 100)), /cut short/);
});

test("finds the replays of every folder, and nothing else", async () => {
  const [steam, epic] = gameFolders([root]) as [string, string];
  await mkdir(steam, { recursive: true });
  await mkdir(epic, { recursive: true });
  const save = async (path: string, bytes: Buffer, seconds: number) => {
    await writeFile(path, bytes);
    await utimes(path, seconds, seconds);
  };
  await save(join(steam, "old.replay"), replayBytes({ title: "Old" }), 1000);
  await save(join(epic, "new.replay"), replayBytes({ title: "New" }), 3000);
  await save(join(steam, "broken.replay"), Buffer.from("not a replay at all"), 2000);
  await save(join(steam, "notes.txt"), Buffer.from("hello"), 4000);
  await save(join(root, "outside.replay"), replayBytes({ title: "Outside" }), 5000);

  const replays = new ReplayFolders([steam, epic, steam, join(root, "missing")]);
  assert.deepEqual(
    (await replays.list(10)).map(({ name, header }) => [name, header?.title]),
    [
      ["new", "New"],
      ["broken", undefined],
      ["old", "Old"],
    ],
  );
  assert.equal((await replays.list(1)).length, 1);
  assert.equal((await replays.find("OLD"))?.header?.title, "Old");
  assert.equal(await replays.find("nothing"), null);
  assert.equal(await replays.find("../../../../../outside"), null);

  // The same file saved again is read again.
  await save(join(steam, "old.replay"), replayBytes({ title: "Renamed" }), 5000);
  assert.equal((await replays.find("old"))?.header?.title, "Renamed");
});

test("trusts the date of the file for a downloaded replay", async () => {
  const [saved, downloaded] = [join(root, "saved"), join(root, "downloaded")];
  for (const folder of [saved, downloaded]) {
    await mkdir(folder);
    await writeFile(join(folder, "one.replay"), replayBytes({ date: "2026-12-28 21-14-05" }));
    await utimes(join(folder, "one.replay"), 3000, 3000);
  }
  const playedAt = async (folder: string) =>
    (await new ReplayFolders([folder], downloaded).find("one"))?.header?.playedAt;
  assert.equal(await playedAt(saved), new Date(2026, 11, 28, 21, 14, 5).getTime());
  assert.equal(await playedAt(downloaded), 3_000_000);
});

test("shows a match once when it was downloaded, then saved in the game", async () => {
  const [game, plugin] = [join(root, "game"), join(root, "plugin")];
  const save = async (folder: string, name: string, guid?: string) => {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, `${name}.replay`), replayBytes(guid ? { guid } : {}));
  };
  await save(game, "saved", "0A1B-2C3D");
  await save(game, "saved again", "0A1B-2C3D");
  await save(plugin, "double", "0a1b2c3d");
  await save(plugin, "only here", "FFFF");
  await save(plugin, "unknown");
  await save(game, "unknown too");
  const folders = new ReplayFolders([game, plugin], plugin);
  const names = (replays: { name: string }[]) => replays.map(({ name }) => name).sort();
  assert.deepEqual(names(await folders.list(10)), ["only here", "saved", "saved again", "unknown", "unknown too"]);
  assert.deepEqual(names(await folders.doubles(10)), ["double"]);
});

test("knows the name of a replay from its path", () => {
  assert.equal(nameOf("C:\\Users\\a\\Demos\\0A1B.replay"), "0A1B");
  assert.equal(nameOf("0A1B"), "0A1B");
});
