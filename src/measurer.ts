/** Runs in a thread of its own, since the measures of one replay take a second or two. */

import { parentPort, workerData } from "node:worker_threads";
import { analyse } from "./analysis.ts";
import { PATH } from "./contract.ts";
import { decode } from "./decode.ts";
import { heldOver } from "./front.ts";
import { parseHeader } from "./header.ts";
import { tell } from "./wasm.ts";

const { module, file } = workerData as { module: WebAssembly.Module; file: Uint8Array };
const { story } = await tell(module, "run_measure", file);
parentPort?.postMessage({ ...story, fieldHeld: await fieldHeld() });

async function fieldHeld(): Promise<[number, number] | null> {
  try {
    const decoded = await decode(module, file);
    const { presence, framesPerSecond } = analyse(parseHeader(Buffer.from(file.buffer, file.byteOffset, file.length)), decoded);
    if (!framesPerSecond) return null;
    const step = (frame: number) => (frame / framesPerSecond) * PATH.perSecond;
    return heldOver(presence, decoded.play.map(([from, to]) => [step(from), step(to)]));
  } catch {
    // The rest is worth showing without it.
    return null;
  }
}
