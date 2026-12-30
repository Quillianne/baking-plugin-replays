import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Downloader, type Tools } from "../src/download/downloader.ts";
import { Refused, type Link } from "../src/download/epic.ts";
import { NotAccepted, type PastMatch } from "../src/download/history.ts";
import { KNOWN } from "../src/download/version.ts";
import { NoSecrets } from "../src/secrets.ts";
import { replayBytes } from "./replay-bytes.ts";

const HOUR = 3_600_000;
const CODE = "0123456789abcdef";
const link = (name = "first", access = HOUR, kind: Link["kind"] = "lasting"): Link => ({
  kind, account: "abc",
  access: name, accessUntil: Date.now() + access, refresh: name, refreshUntil: Date.now() + 8 * HOUR,
});
const past = (id: string, replay: string | null = `https://example.org/${id}`): PastMatch => ({
  id, startedAt: Date.now() - HOUR, playlist: 13, score: [1, 0], replay,
});

async function bench(context: TestContext, changes: Partial<Tools> = {}) {
  const folder = join(await mkdtemp(join(tmpdir(), "download-")), "replays");
  context.after(() => rm(join(folder, ".."), { recursive: true }));
  const secrets = new Map<string, string>();
  const stored = new Map<string, unknown>();
  const asked: string[] = [];
  const tools: Tools = {
    epic: {
      invite: async () => ({ url: "https://www.epicgames.com/activate", code: "ABCD", secret: "hidden", until: Date.now() + HOUR, every: 1 }),
      wait: async () => link("first", HOUR, "limited"),
      link: async () => link(),
      renew: async () => (asked.push("renew"), link("second")),
      pass: async ({ access }) => ({ account: "abc", access: `pass of ${access}` }),
      end: async () => {},
      unlink: async ({ access }) => void asked.push(`unlink ${access}`),
    },
    matches: async () => (asked.push("matches"), [past("A"), past("B"), past("C", null)]),
    latest: async () => null,
    download: async (url) => (asked.push(url), replayBytes({ title: url })),
    isGameRunning: async () => false,
    secrets: {
      get: async (key) => secrets.get(key) ?? null,
      set: async (key, value) => void secrets.set(key, value),
      delete: async (key) => void secrets.delete(key),
    },
    storage: {
      get: async (key) => structuredClone(stored.get(key)) ?? null,
      set: async (key, value) => void stored.set(key, structuredClone(value)),
    },
    saved: async () => new Set(),
    doubles: async () => [],
    gameFolder: async () => null,
    placed: () => {},
    linked: () => {},
    changed: () => {},
    warn: () => {},
    pause: 0,
    ...changes,
  };
  const open = async () => {
    const downloader = new Downloader(folder, tools);
    await downloader.start();
    return downloader;
  };
  const linked = async () => {
    const downloader = await open();
    await downloader.configure({ enabled: true });
    await downloader.link(CODE);
    await downloader.run();
    return downloader;
  };
  return { tools, folder, secrets, stored, asked, open, linked };
}

test("asks nothing to anyone while it is off", async (context) => {
  const { open, asked, folder } = await bench(context);
  const downloader = await open();
  assert.equal(downloader.state.enabled, false);
  await downloader.link(CODE);
  await downloader.invite();
  await downloader.run();
  await downloader.look();
  assert.deepEqual(asked, []);
  await assert.rejects(readdir(folder));
});

test("gets what is new once the user signed in", async (context) => {
  const { linked, asked, folder, secrets, stored } = await bench(context, {
    saved: async () => new Set(["B"]),
  });
  const downloader = await linked();
  assert.deepEqual(asked, ["matches", "https://example.org/A"]);
  assert.deepEqual(await readdir(folder), ["A.replay"]);
  assert.deepEqual([downloader.state.added, downloader.state.files, downloader.state.problem], [1, 1, null]);
  assert.ok(secrets.has("epic"));
  assert.ok(!JSON.stringify([...stored]).includes("first"), "the link is only in the secrets");
  // A file that the user removed does not come back.
  await rm(join(folder, "A.replay"));
  await downloader.run();
  assert.deepEqual(await readdir(folder), []);
});

test("never while the game runs, nor when nobody knows", async (context) => {
  let running: boolean | null = false;
  const { linked, asked } = await bench(context, {
    isGameRunning: async () => {
      if (running === null) throw new Error("no answer");
      return running;
    },
  });
  const downloader = await linked();
  asked.length = 0;
  running = true;
  await downloader.run();
  assert.equal(downloader.state.problem, "playing");
  running = null;
  await downloader.run();
  await downloader.look(Date.now() + 10 * HOUR);
  assert.deepEqual(asked, []);
});

test("starts a minute after the game closes", async (context) => {
  let running = true;
  const { linked, asked, tools } = await bench(context);
  const downloader = await linked();
  tools.isGameRunning = async () => running;
  asked.length = 0;
  const now = Date.now();
  await downloader.look(now);
  running = false;
  await downloader.look(now + 30_000);
  assert.deepEqual(asked, []);
  await downloader.look(now + 60_000);
  assert.deepEqual(asked, []);
  await downloader.look(now + 90_000);
  assert.deepEqual(asked, ["matches"]);
  await downloader.look(now + 120_000);
  assert.deepEqual(asked, ["matches"]);
});

test("warns before the first matches leave the history", async (context) => {
  const { linked } = await bench(context);
  const downloader = await linked();
  for (let count = 0; count < 16; count++) await downloader.played();
  assert.ok(downloader.state.almostFull);
  await downloader.run();
  assert.ok(!downloader.state.almostFull);
});

test("looks for a new version of the game once, then waits", async (context) => {
  const newer = { ...KNOWN, game: "9.9.9" };
  const tried: string[] = [];
  let accepted = "9.9.9";
  const { linked, tools } = await bench(context, {
    latest: async () => newer,
    matches: async (_, { game }) => {
      tried.push(game);
      if (game !== accepted) throw new NotAccepted("InvalidVersion");
      return [];
    },
  });
  const downloader = await linked();
  assert.deepEqual([tried, downloader.state.problem], [[KNOWN.game, "9.9.9"], null]);
  accepted = "10.0.0";
  await downloader.run();
  assert.equal(downloader.state.problem, "version");
  tried.length = 0;
  let running = true;
  tools.isGameRunning = async () => running;
  await downloader.look();
  running = false;
  await downloader.look(Date.now() + 1000);
  await downloader.look(Date.now() + 100_000);
  assert.deepEqual(tried, [], "it does not insist by itself");
});

test("asks once more after a refusal, even without a newer version", async (context) => {
  for (const latest of [KNOWN, null]) {
    let refusals = 1;
    let asked = 0;
    const { linked } = await bench(context, {
      latest: async () => latest,
      matches: async () => {
        asked++;
        if (refusals-- > 0) throw new NotAccepted("Busy");
        return [past("A")];
      },
    });
    const { state } = await linked();
    assert.deepEqual([asked, state.problem, state.added], [2, null, 1]);
  }
});

test("renews the link, and asks to sign in again when Epic refuses", async (context) => {
  const { linked, open, tools, secrets, asked } = await bench(context);
  await linked();
  secrets.set("epic", JSON.stringify(link("old", 0)));
  const later = await open();
  await later.run();
  assert.ok(asked.includes("renew"));
  assert.ok(secrets.get("epic")?.includes("second"));
  secrets.set("epic", JSON.stringify(link("old", 0)));
  tools.epic = { ...tools.epic, renew: () => Promise.reject(new Refused("invalid")) };
  const last = await open();
  await last.run();
  assert.equal(last.state.problem, "signIn");
});

test("shows the page of Epic for a limited link, without its secret", async (context) => {
  let finish = (_: Link | null) => {};
  const { open, tools, asked } = await bench(context);
  tools.epic = { ...tools.epic, wait: () => new Promise((resolve) => (finish = resolve)) };
  const downloader = await open();
  await downloader.configure({ enabled: true });
  await downloader.invite();
  assert.equal(downloader.state.invitation?.code, "ABCD");
  assert.ok(!JSON.stringify(downloader.state).includes("hidden"));
  finish(link("first", HOUR, "limited"));
  for (let tries = 0; downloader.state.lastAt === null; tries++) {
    assert.ok(tries < 400);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.deepEqual([downloader.state.linked, downloader.state.invitation], ["limited", null]);
  // Signed in after having given up: nothing is kept.
  await downloader.unlink();
  asked.length = 0;
  await downloader.invite();
  await downloader.unlink();
  finish(link("late", HOUR, "limited"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(downloader.state.linked, null);
  assert.ok(asked.includes("unlink late"));
});

test("keeps a limited link alive, but not while the game runs", async (context) => {
  const { open, tools, secrets, stored, asked } = await bench(context);
  stored.set("download", { enabled: true, linked: "limited", lastAt: Date.now() });
  secrets.set("epic", JSON.stringify({ ...link("old", HOUR, "limited"), refreshUntil: Date.now() + 5 * HOUR }));
  const downloader = await open();
  tools.isGameRunning = async () => true;
  await downloader.look();
  assert.deepEqual(asked, []);
  tools.isGameRunning = async () => false;
  await downloader.look();
  await downloader.look();
  assert.deepEqual(asked, ["renew"]);
});

test("forgets the account, here and at Epic", async (context) => {
  const { linked, asked, secrets } = await bench(context);
  const downloader = await linked();
  await downloader.unlink();
  assert.ok(asked.includes("unlink first"));
  assert.equal(secrets.size, 0);
  assert.equal(downloader.state.linked, null);
});

test("says when the copied text is not a code of Epic", async (context) => {
  const { open } = await bench(context);
  const downloader = await open();
  await downloader.configure({ enabled: true });
  await downloader.link("not a code");
  assert.deepEqual([downloader.state.problem, downloader.state.linked], ["code", null]);
});

test("does not sign in when the secrets cannot be kept", async (context) => {
  const no = () => Promise.reject(new NoSecrets("noSecrets"));
  const { open } = await bench(context, { secrets: { get: no, set: no, delete: no } });
  const downloader = await open();
  await downloader.configure({ enabled: true });
  await downloader.link(CODE);
  assert.deepEqual([downloader.state.problem, downloader.state.linked], ["noSecrets", null]);
});

test("keeps what comes when one fails, and refuses what is not a replay", async (context) => {
  const { linked, folder } = await bench(context, {
    download: async (url) => {
      if (url.endsWith("A")) return Buffer.from("<html>");
      return replayBytes({ title: url });
    },
  });
  const downloader = await linked();
  assert.deepEqual(await readdir(folder), ["B.replay"]);
  assert.deepEqual([downloader.state.added, downloader.state.problem], [1, "network"]);
});

test("removes the oldest above the limit, and nothing else", async (context) => {
  const { open, folder } = await bench(context);
  await mkdir(folder, { recursive: true });
  const downloader = await open();
  await writeFile(join(folder, "notes.txt"), "mine");
  for (const name of ["1", "2", "3"]) {
    await writeFile(join(folder, `${name}.replay`), Buffer.alloc(45 * 1024 * 1024));
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  await downloader.configure({ limit: 1 });
  assert.equal(downloader.state.limit, 100);
  assert.deepEqual((await readdir(folder)).sort(), ["2.replay", "3.replay", "notes.txt"]);
});

test("puts the next ones in the folder of the game, and never removes nor replaces there", async (context) => {
  let names: string[] = [];
  const game = await mkdtemp(join(tmpdir(), "game-"));
  context.after(() => rm(game, { recursive: true }));
  const { open, folder } = await bench(context, { gameFolder: async () => game, placed: (next) => (names = next) });
  await writeFile(join(game, "B.replay"), "mine");
  await writeFile(join(game, "old.replay"), Buffer.alloc(110 * 1024 * 1024));
  const downloader = await open();
  await downloader.configure({ enabled: true, place: "game", limit: 100 });
  await downloader.link(CODE);
  await downloader.run();
  assert.deepEqual((await readdir(game)).sort(), ["A.replay", "B.replay", "old.replay"]);
  assert.equal(await readFile(join(game, "B.replay"), "utf8"), "mine");
  assert.deepEqual(await readdir(folder), []);
  assert.ok(names.includes("A"));
  assert.ok(Math.abs((await stat(join(game, "A.replay"))).mtimeMs - (Date.now() - HOUR)) < 10_000);
});

test("uses its own folder when the one of the game is not there", async (context) => {
  const { linked, folder } = await bench(context);
  const downloader = await linked();
  await rm(join(folder, "A.replay"));
  await downloader.configure({ place: "game" });
  assert.deepEqual([downloader.state.place, downloader.state.hasGame], ["game", false]);
  assert.deepEqual(await readdir(folder), ["B.replay"]);
  assert.equal(await downloader.canKeep("B"), false);
  assert.equal(await downloader.keepInGame("B"), false);
});

test("moves a chosen replay to the folder of the game, with its date", async (context) => {
  const game = await mkdtemp(join(tmpdir(), "game-"));
  context.after(() => rm(game, { recursive: true }));
  const { linked, folder } = await bench(context, { gameFolder: async () => game });
  const downloader = await linked();
  const { mtimeMs } = await stat(join(folder, "A.replay"));
  await writeFile(join(folder, "..", "secret.replay"), "no");
  assert.equal(await downloader.canKeep("../secret"), false);
  assert.equal(await downloader.keepInGame("../secret"), false);
  assert.equal(await downloader.canKeep("A"), true);
  assert.equal(await downloader.keepInGame("A"), true);
  assert.deepEqual([await readdir(folder), await readdir(game)], [["B.replay"], ["A.replay"]]);
  assert.ok(Math.abs((await stat(join(game, "A.replay"))).mtimeMs - mtimeMs) < 2);
  assert.equal(await downloader.canKeep("A"), false);
  assert.equal(downloader.state.files, 1);
});

test("removes its own copy once the user saved the match in the game", async (context) => {
  const { linked, folder, tools, asked } = await bench(context);
  const downloader = await linked();
  await downloader.tidy();
  assert.equal(downloader.state.files, 2);
  tools.doubles = async () => ["A", "../secret"];
  await writeFile(join(folder, "..", "secret.replay"), "no");
  await downloader.tidy();
  assert.deepEqual(await readdir(folder), ["B.replay"]);
  assert.ok((await readdir(join(folder, ".."))).includes("secret.replay"));
  // Nor does it come back.
  asked.length = 0;
  await downloader.run();
  assert.deepEqual(asked, ["matches"]);
});
