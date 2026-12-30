/** The figures of the user in their last matches, from the replays of this PC. */

import type { Me } from "./camera.ts";
import { sameAccount } from "./camera.ts";
import type { Progress, ProgressMatch } from "./contract.ts";
import type { ReplayFolders, SavedReplay } from "./folders.ts";
import type { HeaderPlayer, ReplayHeader } from "./header.ts";
import type { Measured, Measurer } from "./measure.ts";

/** Looks this far, for the matches that the user played. */
const SEARCHED = 300;
const GIVEN = 60;

interface Theirs {
  replay: SavedReplay;
  header: ReplayHeader;
  me: HeaderPlayer;
}

export interface Tools {
  folders: Pick<ReplayFolders, "list" | "contents">;
  measurer: Pick<Measurer, "known" | "measure">;
  accounts: () => Me[];
  /** Working out the figures of many replays would slow the game down. */
  isPlaying: () => boolean;
  warn: (message: string) => void;
}

export class Progression {
  readonly #tools: Tools;
  /** Not to work them out again and again. */
  readonly #failed = new Set<string>();
  #isWorking = false;

  constructor(tools: Tools) {
    this.#tools = tools;
  }

  /** Gives what is known at once, and works out the rest aside: ask again while `measuring`. */
  async read(): Promise<Progress> {
    const { accounts, isPlaying, measurer } = this.#tools;
    const known = accounts();
    if (known.length === 0) return { knowsMe: false, measuring: false, matches: [] };
    const theirs = matchesOf(await this.#tools.folders.list(SEARCHED), known);
    const measured = await Promise.all(theirs.map(({ replay }) => measurer.known(replay)));
    const missing = theirs.filter(({ replay }, index) => !measured[index] && !this.#failed.has(replay.path));
    const measuring = missing.length > 0 && !isPlaying();
    if (measuring) void this.#work(missing);
    return {
      knowsMe: true,
      measuring,
      matches: theirs.map((one, index) => tell(one, measured[index] ?? null)),
    };
  }

  async #work(missing: Theirs[]): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    try {
      for (const { replay } of missing) {
        if (this.#tools.isPlaying()) return;
        try {
          await this.#tools.measurer.measure(replay, await this.#tools.folders.contents(replay));
        } catch (error) {
          this.#tools.warn(`the players of ${replay.name} could not be measured: ${(error as Error).message}`);
        }
        // Nothing is kept when there is no room for it, for instance.
        if (!(await this.#tools.measurer.known(replay))) this.#failed.add(replay.path);
      }
    } finally {
      this.#isWorking = false;
    }
  }
}

/** The most recent first. The same match can be there twice: saved, and downloaded. */
function matchesOf(replays: SavedReplay[], accounts: Me[]): Theirs[] {
  const seen = new Set<string>();
  const theirs = replays.flatMap((replay): Theirs[] => {
    const { header } = replay;
    const me = header?.players.find(({ account }) => account && accounts.some(({ id }) => sameAccount(id, account)));
    if (!header || !me || (header.guid && seen.has(header.guid))) return [];
    if (header.guid) seen.add(header.guid);
    return [{ replay, header, me }];
  });
  return theirs
    .toSorted((a, b) => playedAt(b) - playedAt(a))
    .slice(0, GIVEN);
}

/** A replay can be saved long after its match. */
const playedAt = ({ replay, header }: Pick<Theirs, "replay" | "header">) => Math.round(header.playedAt ?? replay.savedAt);

function tell({ replay, header, me }: Theirs, measured: Measured | null): ProgressMatch {
  const { account: _, ...result } = me;
  const found = measured?.players.find(({ name, team }) => name === me.name && team === me.team);
  const sizes = [0, 1].map((team) => header.players.filter((player) => player.team === team).length);
  const [blue, orange] = header.score;
  const base = {
    name: replay.name,
    title: header.title,
    playedAt: playedAt({ replay, header }),
    size: Math.max(...sizes),
    score: (me.team === 1 ? [orange, blue] : [blue, orange]) as [number, number],
  };
  if (!found) return { ...base, player: { ...result, measures: null } };
  const { name: __, team: ___, ...measures } = found;
  measures.expected = measured?.expected ? measures.expected : null;
  return { ...base, player: { ...result, boost: measures.boost, speed: measures.speed, measures } };
}
