/** The whole plugin, run by the real app against a simulated match. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Baking } from "@bakingcore/sdk";
import type { Analysis, Answer, Figures, MatchPlayer, Played, PlayedMatch, Progress, ReplayInfo, Shown } from "../src/contract.ts";
import { replayBytes } from "./replay-bytes.ts";

const program = process.env.BAKING;
const options = { skip: program ? false : "set BAKING to the path of `baking`", timeout: 30_000 };
const plugin = fileURLToPath(new URL("..", import.meta.url));

/** The user, on their console. */
const CONSOLE = { name: "Brioche", account: "PS4|123", team: 0, bot: false, score: 0, goals: 1, assists: 0, saves: 0, shots: 0 };
const BOT = { ...CONSOLE, name: "Baguette", account: null, team: 1, bot: true, goals: 0 };

test("follows the match, and reads the replays that the game saved", options, async (context) => {
  assert.ok(program);
  const home = await mkdtemp(join(tmpdir(), "replays-"));
  const demos = join(home, "Documents", "My Games", "Rocket League", "TAGame", "Demos");
  await mkdir(demos, { recursive: true });
  const goals = [{ frame: 1500, player: "Brioche", team: 0 }];
  await writeFile(join(demos, "ABC.replay"), replayBytes({ title: "Final", goals, score: [1, 0], players: [CONSOLE, BOT] }));

  const app = spawn(program, ["dev", plugin, "--scenario", "player", "--speed", "5", "--port", "4821"], {
    env: { ...process.env, HOME: home, USERPROFILE: home, OneDrive: "" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  context.after(async () => {
    if (app.exitCode === null) {
      app.kill("SIGINT");
      await once(app, "exit");
    }
    await rm(home, { recursive: true });
  });
  let output = "";
  let url: string | undefined;
  for await (const text of app.stdout.iterator({ destroyOnReturn: false })) {
    output += text;
    url = /Panel "Replays": (\S+)/.exec(output)?.[1];
    if (url) break;
  }
  assert.ok(url, output);
  app.stdout.resume();
  const { host, hash } = new URL(url);
  const baking = await Baking.open(`ws://${host}/api`, hash.replace("#token=", ""));
  const seen = <T>(item: string, suits: (value: T) => boolean) =>
    new Promise<T>((resolve) => {
      const stop = baking.watch<T>(`baking.replays@1/${item}`, (value) => {
        if (!suits(value)) return;
        stop();
        resolve(value);
      });
    });
  const shown = (suits: (shown: Shown) => boolean) => seen("shown", suits);

  await shown(({ kind, analysis }) => kind === "live" && (analysis?.touches.length ?? 0) > 3);
  const list = await baking.call<Answer<ReplayInfo[]>>("baking.replays@1/list");
  assert.deepEqual(list.value?.map(({ name, title }) => [name, title]), [["ABC", "Final"]]);
  const read = await baking.call<Answer<Analysis>>("baking.replays@1/read", { name: "ABC" });
  assert.deepEqual(read.value?.events.map(({ kind, player }) => [kind, player]), [["goal", "Brioche"]]);
  // As another PC asks. The simulated user has played no match that is saved here.
  const progress = await baking.call<Progress>("baking.replays@1/progressHere");
  assert.deepEqual(progress.matches, []);
  // Unless BakingCore is older, the user can say who they are. `baking dev` confirms it.
  const players = () => baking.call<MatchPlayer[] | null>("baking.replays@1/matchPlayers", { name: "ABC" });
  const before = await players();
  if (before !== null) {
    assert.deepEqual(before, [{ name: "Brioche", team: 0, isMe: false }]);
    await baking.call("baking.replays@1/thatIsMe", { name: "ABC", player: "Brioche", team: 0 });
    while (!(await players())?.[0]?.isMe) await new Promise((resolve) => setTimeout(resolve, 50));
    const { matches } = await baking.call<Progress>("baking.replays@1/progressHere");
    assert.deepEqual(matches.map(({ player }) => player.name), ["Brioche"]);
    // For a plugin that keeps a history, which is told that there is something new.
    const known = await baking.call<Played>("baking.replays@1/played");
    assert.deepEqual(known.matches.map(({ name }) => name), ["ABC"]);
    const match = await baking.call<PlayedMatch>("baking.replays@1/playedMatch", { name: "ABC" });
    assert.deepEqual([match.winner, match.complete, match.players.map(({ isMe }) => isMe)], [0, false, [true, false]]);
    assert.ok((await seen<number>("playedRevision", () => true)) > 0);
  }
  // The player is in a match, which is not left without asking.
  const open = await baking.call("baking.replays@1/open", { name: "ABC" });
  assert.deepEqual(open, { opened: false, playing: true, problem: null });
  await baking.call("baking.replays@1/show", { name: "ABC", open: false });
  const replay = await shown(({ kind, loading }) => kind === "replay" && !loading);
  assert.deepEqual([replay.name, replay.chosen, replay.analysis?.title], ["ABC", true, "Final"]);

  // Whatever the page shows, the figures are those of the match, without the other team.
  const figures = await seen<Figures | null>("figures", (value) => (value?.seconds ?? 0) > 3);
  assert.ok(figures?.players.every(({ team, boost }) => (team === 0) === (boost !== null)));
  assert.equal(figures?.teams[1].speed, null);
  assert.ok((figures?.teams[0].speed ?? 0) > 0);
  // The simulated user is the first blue player.
  const me = 1;

  // Another replay than the one of the match: the camera starts on the user.
  const settings = await seen<{ knowsMe: boolean }>("settings", ({ knowsMe }) => knowsMe);
  assert.deepEqual(settings, { startOnMe: true, viewOfMoment: false, lightField: false, showMoves: false, knowsMe: true });
  await baking.call("baking.replays@1/open", { name: "ABC", evenPlaying: true });
  await new Promise<void>((resolve) => {
    baking.game.onState(({ match }) => {
      if (match?.savedReplay && match.target?.shortcut === me) resolve();
    });
  });
  assert.equal(await seen("figures", (value) => value === null), null);
});
