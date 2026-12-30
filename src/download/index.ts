/** Connects the download to the app. Without this call, nothing of this folder runs. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, THIS_PC } from "../contract.ts";
import { ownHandler } from "../own.ts";
import { secretsOf } from "../secrets.ts";
import { Downloader, type Tools } from "./downloader.ts";
import { Epic } from "./epic.ts";
import { download, lastMatches } from "./history.ts";
import { isGameRunning } from "./running.ts";
import { latest } from "./version.ts";

const LOOK_EVERY = 30_000;

export async function downloads(
  baking: Baking,
  folder: string,
  shared: Pick<Tools, "saved" | "doubles" | "gameFolder" | "placed" | "linked">,
): Promise<void> {
  const report = (error: Error) => baking.log.error(error.message);
  let ready = false;
  const publish = () => {
    if (ready) baking.publish(`${CONTRACT}/download`, downloader.state).catch(report);
  };
  const downloader = new Downloader(folder, {
    epic: new Epic(),
    matches: lastMatches,
    latest,
    download,
    isGameRunning,
    secrets: secretsOf(baking),
    storage: baking.storage,
    ...shared,
    changed: publish,
    warn: (message) => baking.log.warn(message),
  });
  await downloader.start();
  ready = true;
  publish();

  const own = ownHandler(baking);
  own("setDownload", (input) => downloader.configure(input));
  own("linkDownload", async ({ code }) => {
    if (code === undefined) return downloader.invite();
    await downloader.link(code);
    void downloader.run().catch(report);
  });
  own("unlinkDownload", () => downloader.unlink());
  own("canKeep", ({ name }) => downloader.canKeep(name));
  own("keepInGame", ({ name }) => downloader.keepInGame(name));
  // Its progress is in the state.
  own("downloadNow", () => void downloader.run().catch(report));

  let match: string | null = null;
  baking.game.onState((state) => {
    const guid = state.match?.guid ?? null;
    if (guid && guid !== match) void downloader.played().catch(report);
    match = guid ?? match;
  }, { source: THIS_PC, maxRate: 1 });
  setInterval(() => void downloader.tidy().then(() => downloader.look()).catch(report), LOOK_EVERY);
}
