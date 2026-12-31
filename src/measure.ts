/** Works out what the players did in a replay, once for each. */

import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { Analysis, Measures, Play, Tag } from "./contract.ts";
import { shares, together } from "./figures.ts";
import { neutralPart, type Held } from "./possession.ts";

/** What the decoder says. */
export interface Measured {
  players: (Measures & { name: string; team: number })[];
  goals: { frame: number; tags: Tag[] }[];
  plays: (Omit<Play, "id" | "seconds" | "other"> & { frame: number; other?: string | null })[];
  expected: [number, number] | null;
  /** Not from the decoder: the thread adds both. */
  fieldHeld: [number, number] | null;
  ballHeld: Held | null;
}

/** Changes with what the decoder says and with our own models, so that nothing old is taken for new. */
const VERSION = 3;
/** Each takes a few kilobytes. */
const KEPT = 1_000;
/** In seconds, between both ways to date the same goal. */
const SAME_GOAL = 0.5;
/** Far more than the longest match needs. */
const LONGEST = 60_000;

export interface Replay {
  name: string;
  savedAt: number;
}

export class Measurer {
  readonly #module: WebAssembly.Module;
  readonly #script: URL;
  readonly #folder: string | null;
  /** One at a time, to leave the rest of the PC to the game. */
  #last: Promise<unknown> = Promise.resolve();

  /** Without a folder, nothing is kept. */
  constructor(module: WebAssembly.Module, script: URL, folder: string | null) {
    this.#module = module;
    this.#script = script;
    this.#folder = folder;
  }

  /** What was worked out before. */
  async known({ name, savedAt }: Replay): Promise<Measured | null> {
    if (this.#folder === null) return null;
    try {
      const kept = JSON.parse(await readFile(this.#place(this.#folder, name), "utf8"));
      return kept.version === VERSION && kept.savedAt === savedAt ? kept.measured : null;
    } catch {
      return null;
    }
  }

  measure(replay: Replay, file: Uint8Array): Promise<Measured> {
    const measuring = this.#last.then(async () => {
      const measured = await this.#run(file);
      // Only a matter of time: it can be worked out again.
      await this.#keep(replay, measured).catch(() => {});
      return measured;
    });
    this.#last = measuring.catch(() => {});
    return measuring;
  }

  #run(file: Uint8Array): Promise<Measured> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(this.#script, { workerData: { module: this.#module, file } });
      const timer = setTimeout(() => {
        reject(new Error("it takes too long"));
        void worker.terminate();
      }, LONGEST);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("it stopped before the end"));
      });
    });
  }

  async #keep({ name, savedAt }: Replay, measured: Measured): Promise<void> {
    const folder = this.#folder;
    if (folder === null) return;
    await mkdir(folder, { recursive: true });
    await writeFile(this.#place(folder, name), JSON.stringify({ version: VERSION, savedAt, measured }));
    const files = await readdir(folder);
    if (files.length <= KEPT) return;
    const dated = await Promise.all(
      files.map(async (file) => ({ file, at: (await stat(join(folder, file))).mtimeMs })),
    );
    dated.sort((a, b) => b.at - a.at);
    await Promise.all(dated.slice(KEPT).map(({ file }) => rm(join(folder, file), { force: true })));
  }

  #place(folder: string, name: string): string {
    return join(folder, `${name}.json`);
  }
}

/** While the measures are on their way: the decoder alone counts too little boost. */
export function waiting(analysis: Analysis): Analysis {
  const unknown = { boost: null, speed: null };
  return {
    ...analysis,
    players: analysis.players.map((player) => ({ ...player, ...unknown })),
    teams: analysis.teams && [
      { ...analysis.teams[0], ...unknown },
      { ...analysis.teams[1], ...unknown },
    ],
    measuring: true,
  };
}

export function withMeasures(
  analysis: Analysis,
  { players, goals, plays, expected, fieldHeld, ballHeld }: Measured,
): Analysis {
  const at = (frame: number) => Math.round((frame / (analysis.framesPerSecond || 30)) * 100) / 100;
  const after = Math.max(-1, ...analysis.events.map(({ id }) => id)) + 1;
  const team = (number: number) =>
    together(
      players
        .filter((player) => player.team === number)
        .map(({ boost, seconds, speed }) => ({ boost, seconds, speeds: speed * seconds })),
    );
  const possession = ballHeld && shares([ballHeld.blue, ballHeld.orange]);
  return {
    ...analysis,
    events: analysis.events.map((event) => {
      if (event.kind !== "goal") return event;
      const goal = goals.find(({ frame }) => Math.abs(at(frame) - event.seconds) <= SAME_GOAL);
      return goal ? { ...event, tags: goal.tags } : event;
    }),
    plays: plays
      .toSorted((a, b) => a.frame - b.frame)
      .map(({ frame, other = null, ...play }, index) => ({
        id: after + index,
        ...play,
        seconds: at(frame),
        other,
      })),
    expected,
    fieldHeld,
    neutral: ballHeld && neutralPart(ballHeld),
    players: analysis.players.map((player) => {
      const found = players.find(({ name, team }) => name === player.name && team === player.team);
      if (!found) return { ...player, measures: null };
      const { name: _, team: __, ...measures } = found;
      measures.expected = expected && measures.expected;
      return { ...player, boost: measures.boost, speed: measures.speed, measures };
    }),
    teams: analysis.teams && [
      { ...analysis.teams[0], ...team(0), possession: possession?.[0] ?? null },
      { ...analysis.teams[1], ...team(1), possession: possession?.[1] ?? null },
    ],
  };
}
