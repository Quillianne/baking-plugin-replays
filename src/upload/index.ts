/** Connects the upload to the app. Without this call, nothing of this folder runs. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT } from "../contract.ts";
import type { ReplayFolders } from "../folders.ts";
import { ownHandler } from "../own.ts";
import { secretsOf } from "../secrets.ts";
import { Ballchasing } from "./ballchasing.ts";
import { Uploader } from "./uploader.ts";

const LOOK_EVERY = 30_000;
/** More than this at once is not the end of a session. */
const LOOKED_AT = 200;

export async function uploads(baking: Baking, folders: ReplayFolders, isPlaying: () => boolean): Promise<void> {
  const report = (error: Error) => baking.log.error(error.message);
  let ready = false;
  const publish = () => {
    if (ready) baking.publish(`${CONTRACT}/upload`, uploader.state).catch(report);
  };
  const uploader = new Uploader({
    site: new Ballchasing(),
    secrets: secretsOf(baking),
    storage: baking.storage,
    replays: () => folders.list(LOOKED_AT),
    find: (name) => folders.find(name),
    contents: (replay) => folders.contents(replay),
    isPlaying,
    changed: publish,
    warn: (message) => baking.log.warn(message),
  });
  await uploader.start();
  ready = true;
  publish();

  const own = ownHandler(baking);
  own("setUpload", (input) => uploader.configure(input));
  // Its progress is in the state.
  own("upload", ({ name }) => void uploader.send(name).catch(report));
  setInterval(() => void uploader.look().catch(report), LOOK_EVERY);
}
