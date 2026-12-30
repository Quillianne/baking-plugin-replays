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
import type { Analysis, Answer, ReplayInfo, Shown } from "../src/contract.ts";
import { replayBytes } from "./replay-bytes.ts";

const program = process.env.BAKING;
const options = { skip: program ? false : "set BAKING to the path of `baking`", timeout: 30_000 };
const plugin = fileURLToPath(new URL("..", import.meta.url));

test("follows the match, and reads the replays that the game saved", options, async (context) => {
  assert.ok(program);
  const home = await mkdtemp(join(tmpdir(), "replays-"));
  const demos = join(home, "Documents", "My Games", "Rocket League", "TAGame", "Demos");
  await mkdir(demos, { recursive: true });
  const goals = [{ frame: 1500, player: "Brioche", team: 0 }];
  await writeFile(join(demos, "ABC.replay"), replayBytes({ title: "Final", goals }));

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
    url = /Panel "Analysis": (\S+)/.exec(output)?.[1];
    if (url) break;
  }
  assert.ok(url, output);
  app.stdout.resume();
  const { host, hash } = new URL(url);
  const baking = await Baking.open(`ws://${host}/api`, hash.replace("#token=", ""));
  const shown = (suits: (shown: Shown) => boolean) =>
    new Promise<Shown>((resolve) => {
      const stop = baking.watch<Shown>("baking.replays@1/shown", (value) => {
        if (!suits(value)) return;
        stop();
        resolve(value);
      });
    });

  await shown(({ kind, analysis }) => kind === "live" && (analysis?.touches.length ?? 0) > 3);
  const list = await baking.call<Answer<ReplayInfo[]>>("baking.replays@1/list");
  assert.deepEqual(list.value?.map(({ name, title }) => [name, title]), [["ABC", "Final"]]);
  const read = await baking.call<Answer<Analysis>>("baking.replays@1/read", { name: "ABC" });
  assert.deepEqual(read.value?.events.map(({ kind, player }) => [kind, player]), [["goal", "Brioche"]]);
  // The player is in a match, which is not left without asking.
  const open = await baking.call("baking.replays@1/open", { name: "ABC" });
  assert.deepEqual(open, { opened: false, playing: true, problem: null });
  await baking.call("baking.replays@1/show", { name: "ABC", open: false });
  const replay = await shown(({ kind, loading }) => kind === "replay" && !loading);
  assert.deepEqual([replay.name, replay.chosen, replay.analysis?.title], ["ABC", true, "Final"]);
});
