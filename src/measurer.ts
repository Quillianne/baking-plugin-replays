/** Runs in a thread of its own, since the measures of one replay take a second or two. */

import { parentPort, workerData } from "node:worker_threads";
import { tell } from "./wasm.ts";

const { module, file } = workerData as { module: WebAssembly.Module; file: Uint8Array };
const { story } = await tell(module, "run_measure", file);
parentPort?.postMessage(story);
