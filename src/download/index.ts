/** Connects the download to the app. Without this call, nothing of this folder runs. */

import { BakingError, type Baking, type Caller } from "@bakingcore/sdk";
import { CONTRACT, THIS_PC, type Inputs } from "../contract.ts";
import { Codes } from "../newer.ts";
import { Downloader, NoSecrets } from "./downloader.ts";
import { Epic } from "./epic.ts";
import { download, lastMatches } from "./history.ts";
import { isGameRunning } from "./running.ts";
import { latest } from "./version.ts";

const LOOK_EVERY = 30_000;
const UNKNOWN_METHOD = -32601;

export async function downloads(
  baking: Baking,
  folder: string,
  saved: () => Promise<Set<string>>,
): Promise<void> {
  const secret = async <T>(method: string, input: object): Promise<T> => {
    try {
      return (await baking.request(`secrets.${method}`, { ...input })) as T;
    } catch (error) {
      if (error instanceof BakingError && error.code === UNKNOWN_METHOD) throw new NoSecrets("oldApp");
      if (error instanceof BakingError && error.code === Codes.Unavailable) throw new NoSecrets("noSecrets");
      throw error;
    }
  };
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
    secrets: {
      get: (key) => secret("get", { key }),
      set: (key, value) => secret("set", { key, value }),
      delete: (key) => secret("delete", { key }),
    },
    storage: baking.storage,
    saved,
    changed: publish,
    warn: (message) => baking.log.warn(message),
  });
  await downloader.start();
  ready = true;
  publish();

  // Another plugin has no reason to turn this on, nor to sign the user in or out.
  const own = <Name extends keyof Inputs>(name: Name, action: (input: Inputs[Name]) => unknown) =>
    baking.handle<Inputs[Name]>(`${CONTRACT}/${name}`, (input, caller: Caller) => {
      if (`${caller.plugin}@1` !== CONTRACT) throw new Error("only for the page of this plugin");
      return action(input);
    });
  own("setDownload", (input) => downloader.configure(input));
  own("linkDownload", async ({ code }) => {
    if (code === undefined) return downloader.invite();
    await downloader.link(code);
    void downloader.run().catch(report);
  });
  own("unlinkDownload", () => downloader.unlink());
  // Its progress is in the state.
  own("downloadNow", () => void downloader.run().catch(report));

  let match: string | null = null;
  baking.game.onState((state) => {
    const guid = state.match?.guid ?? null;
    if (guid && guid !== match) void downloader.played().catch(report);
    match = guid ?? match;
  }, { source: THIS_PC, maxRate: 1 });
  setInterval(() => void downloader.look().catch(report), LOOK_EVERY);
}
