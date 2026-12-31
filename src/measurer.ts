/** Runs in a thread of its own, since the measures of one replay take a second or two. */

import { parentPort, workerData } from "node:worker_threads";
import { analyse } from "./analysis.ts";
import { PATH } from "./contract.ts";
import { decode } from "./decode.ts";
import { heldOver } from "./front.ts";
import { parseHeader } from "./header.ts";
import { add, held, NOTHING, type Held, type Team } from "./possession.ts";
import { tell } from "./wasm.ts";

const { module, file } = workerData as { module: WebAssembly.Module; file: Uint8Array };
const { story } = await tell(module, "run_measure", file);
const { touches, ...measured } = story as { touches: [frame: number, team: Team][] };
parentPort?.postMessage({ ...measured, ...(await fromTheField()) });

async function fromTheField(): Promise<{ fieldHeld: [number, number] | null; ballHeld: Held | null }> {
  try {
    const decoded = await decode(module, file);
    const { presence, framesPerSecond } = analyse(parseHeader(Buffer.from(file.buffer, file.byteOffset, file.length)), decoded);
    if (!framesPerSecond) return { fieldHeld: null, ballHeld: null };
    const at = (frame: number) => frame / framesPerSecond;
    const step = (frame: number) => at(frame) * PATH.perSecond;
    const all = touches.map(([frame, team]) => ({ at: at(frame), team }));
    return {
      fieldHeld: heldOver(presence, decoded.play.map(([from, to]) => [step(from), step(to)])),
      ballHeld: decoded.play.reduce((sum, [from, to]) => add(sum, held(all, at(from), at(to))), NOTHING),
    };
  } catch {
    // The rest is worth showing without it.
    return { fieldHeld: null, ballHeld: null };
  }
}
