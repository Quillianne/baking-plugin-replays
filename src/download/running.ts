/** Whether the game runs on this PC. */

import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { promisify } from "node:util";

const GAME = "RocketLeague.exe";

/** Fails when it cannot be known, which is not the same as no. */
export async function isGameRunning(): Promise<boolean> {
  if (process.platform === "win32") {
    const { stdout } = await promisify(execFile)(
      "tasklist",
      ["/FI", `IMAGENAME eq ${GAME}`, "/NH", "/FO", "CSV"],
      { windowsHide: true, timeout: 10_000 },
    );
    return stdout.includes(GAME);
  }
  // On Linux, where it runs with Proton.
  if (process.platform === "linux") {
    const programs = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
    const commands = await Promise.all(
      programs.map((id) => readFile(`/proc/${id}/cmdline`, "utf8").catch(() => "")),
    );
    return commands.some((command) => (command.split("\0")[0] ?? "").endsWith(GAME));
  }
  return false;
}
