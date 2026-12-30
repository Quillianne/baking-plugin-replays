/** The replays of this PC, read once and kept for a while. */

import { analyse } from "./analysis.ts";
import type { Analysis, Clues, Found, ReplayInfo } from "./contract.ts";
import type { Decoded } from "./decode.ts";
import { identifier, type ReplayFolders, type SavedReplay } from "./folders.ts";
import type { ReplayHeader } from "./header.ts";
import { find, info, type Answers } from "./matching.ts";
import { waiting, withMeasures, type Measurer } from "./measure.ts";

/** What the page offers, and what one searches in. */
const LISTED = 100;
const SEARCHED = 1_000;
const KEPT = 4;

interface Reading {
  /** Without the measures, unless they were already known. */
  quick: Promise<Analysis>;
  whole: Promise<Analysis>;
}

export class Shelf {
  readonly #folders: ReplayFolders;
  readonly #decode: (file: Uint8Array) => Promise<Decoded>;
  readonly #measurer: Measurer;
  readonly #warn: (message: string) => void;
  /** The last ones that were read, by name and date. */
  readonly #kept = new Map<string, Reading>();

  constructor(
    folders: ReplayFolders,
    decode: (file: Uint8Array) => Promise<Decoded>,
    measurer: Measurer,
    warn: (message: string) => void,
  ) {
    this.#folders = folders;
    this.#decode = decode;
    this.#measurer = measurer;
    this.#warn = warn;
  }

  async list(): Promise<ReplayInfo[]> {
    return (await this.#folders.list(LISTED)).map(info);
  }

  /** Of the matches whose replay is here. */
  async identifiers(): Promise<Set<string>> {
    const replays = await this.#folders.list(SEARCHED);
    return new Set(replays.flatMap(({ header }) => (header?.guid ? [identifier(header.guid)] : [])));
  }

  /** Downloaded replays that the user also saved in the game, by name. */
  async doubles(): Promise<string[]> {
    return (await this.#folders.doubles(SEARCHED)).map(({ name }) => name);
  }

  async find(match: Clues, answers: Answers | null): Promise<Found> {
    return find(match, await this.#folders.list(SEARCHED), answers);
  }

  /** `quick` takes what is there at once, and says when there is more to come. */
  async read(name: string, quick = false): Promise<Analysis> {
    const replay = await this.#folders.find(name);
    if (!replay) throw new Error("there is no such replay");
    const { header } = replay;
    if (!header) throw new Error("this replay cannot be read");
    const key = `${replay.path} ${replay.savedAt}`;
    let reading = this.#kept.get(key);
    if (!reading) {
      reading = this.#read(replay, header);
      this.#kept.set(key, reading);
      reading.whole.catch(() => this.#kept.delete(key));
      for (const old of this.#kept.keys()) {
        if (this.#kept.size <= KEPT) break;
        this.#kept.delete(old);
      }
    }
    return quick ? reading.quick : reading.whole;
  }

  #read(replay: SavedReplay, header: ReplayHeader): Reading {
    const start = this.#start(replay, header);
    const whole = start.then(async ({ analysis, file, measured }) => {
      if (measured) return withMeasures(analysis, measured);
      if (!file) return analysis;
      try {
        return withMeasures(analysis, await this.#measurer.measure(replay, file));
      } catch (error) {
        this.#warn(`the players of ${replay.name} could not be measured: ${(error as Error).message}`);
        return analysis;
      }
    });
    let isWhole = false;
    whole.then(() => (isWhole = true), () => {});
    return {
      whole,
      get quick() {
        if (isWhole) return whole;
        return start.then(({ analysis, file, measured }) =>
          file && !measured ? waiting(analysis) : whole,
        );
      },
    };
  }

  async #start(replay: SavedReplay, header: ReplayHeader) {
    try {
      const file = await this.#folders.contents(replay);
      const analysis = analyse(header, await this.#decode(file));
      return { analysis, file, measured: await this.#measurer.known(replay) };
    } catch (error) {
      // After an update of the game, its start may still be readable.
      this.#warn(`only the start of ${replay.name} could be read: ${(error as Error).message}`);
      return { analysis: analyse(header, null), file: null, measured: null };
    }
  }
}
