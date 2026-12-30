/** The replays of this PC, read once and kept for a while. */

import { analyse } from "./analysis.ts";
import type { Analysis, Clues, Found, ReplayInfo } from "./contract.ts";
import type { Decoder } from "./decode.ts";
import type { ReplayFolders } from "./folders.ts";
import { find, info, type Answers } from "./matching.ts";

/** What the page offers, and what one searches in. */
const LISTED = 100;
const SEARCHED = 1_000;
const KEPT = 4;

export class Shelf {
  readonly #folders: ReplayFolders;
  readonly #decoder: Decoder;
  readonly #warn: (message: string) => void;
  /** The last ones that were read, by name and date. */
  readonly #kept = new Map<string, Promise<Analysis>>();

  constructor(folders: ReplayFolders, decoder: Decoder, warn: (message: string) => void) {
    this.#folders = folders;
    this.#decoder = decoder;
    this.#warn = warn;
  }

  async list(): Promise<ReplayInfo[]> {
    return (await this.#folders.list(LISTED)).map(info);
  }

  async find(match: Clues, answers: Answers | null): Promise<Found> {
    return find(match, await this.#folders.list(SEARCHED), answers);
  }

  async read(name: string): Promise<Analysis> {
    const replay = await this.#folders.find(name);
    if (!replay) throw new Error("there is no such replay");
    const { header } = replay;
    if (!header) throw new Error("this replay cannot be read");
    const key = `${replay.path} ${replay.savedAt}`;
    const known = this.#kept.get(key);
    if (known) return known;
    const reading = this.#folders
      .contents(replay)
      .then((file) => this.#decoder.decode(file))
      .catch((error: Error) => {
        // After an update of the game, its start may still be readable.
        this.#warn(`only the start of ${replay.name} could be read: ${error.message}`);
        return null;
      })
      .then((decoded) => analyse(header, decoded));
    this.#kept.set(key, reading);
    reading.catch(() => this.#kept.delete(key));
    for (const old of this.#kept.keys()) {
      if (this.#kept.size <= KEPT) break;
      this.#kept.delete(old);
    }
    return reading;
  }
}
