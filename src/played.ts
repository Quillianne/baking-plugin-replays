/**
 * The matches that the user played, from the replays of this PC, for a plugin that
 * keeps a history. It decides what to do with them: nothing here knows of it.
 */

import { SAME_ACTION } from "./analysis.ts";
import { sameAccount, type Me } from "./camera.ts";
import type { Played, PlayedGoal, PlayedMatch, PlayedPlayer } from "./contract.ts";
import type { Decoded } from "./decode.ts";
import { identifier, type ReplayFolders, type SavedReplay } from "./folders.ts";
import type { HeaderPlayer, ReplayHeader } from "./header.ts";

/** From the unit of the game, per second, to km/h. */
const KMH = 0.036;
/** The ball may already be stopped when the goal is counted. In frames. */
const GOAL_BEFORE = 10;
/** Longer than a demolition keeps someone away. In frames. */
const ABSENT = 300;

export interface Theirs {
  replay: SavedReplay;
  header: ReplayHeader;
  me: HeaderPlayer;
}

export interface Tools {
  folders: Pick<ReplayFolders, "list" | "find" | "contents">;
  decode: (file: Uint8Array) => Promise<Decoded>;
  accounts: () => Me[];
  warn: (message: string) => void;
}

/** The replays where the user plays, once for each match: it can be saved and downloaded. */
export function theirsOf(replays: SavedReplay[], accounts: Me[]): Theirs[] {
  const seen = new Set<string>();
  return replays.flatMap((replay): Theirs[] => {
    const { header } = replay;
    const me = header?.players.find((player) => isMine(player, accounts) && plays(player));
    if (!header || !me || (header.guid && seen.has(header.guid))) return [];
    if (header.guid) seen.add(header.guid);
    return [{ replay, header, me }];
  });
}

export class PlayedMatches {
  readonly #tools: Tools;

  constructor(tools: Tools) {
    this.#tools = tools;
  }

  /** Only reads the start of each file. */
  async list(): Promise<Played> {
    const accounts = this.#tools.accounts();
    if (accounts.length === 0) return { knowsMe: false, matches: [] };
    const matches = theirsOf(await this.#tools.folders.list(Infinity), accounts)
      .filter(({ header }) => isMatch(header))
      .map(({ replay, header }) => ({ name: replay.name, guid: guidOf(header), ...times(replay, header) }))
      .toSorted((a, b) => b.startedAt - a.startedAt);
    return { knowsMe: true, matches };
  }

  /** Reads the whole file, which takes about a second. */
  async read(name: string): Promise<PlayedMatch | null> {
    const { folders, decode, accounts, warn } = this.#tools;
    const replay = await folders.find(name);
    const header = replay?.header;
    if (!replay || !header) return null;
    try {
      return tell(replay, header, await decode(await folders.contents(replay)), accounts());
    } catch (error) {
      // After an update of the game, its start may still be readable.
      warn(`only the start of ${name} could be read: ${(error as Error).message}`);
      return tell(replay, header, null, accounts());
    }
  }
}

const isMine = ({ account }: HeaderPlayer, accounts: Me[]) =>
  account !== null && accounts.some(({ id }) => sameAccount(id, account));

/** Those who only watch are in the file too, in no team. */
const plays = ({ team }: HeaderPlayer) => team === 0 || team === 1;

const guidOf = ({ guid }: ReplayHeader) => (guid ? identifier(guid) : null);

/** Nobody plays against anyone in a training. */
function isMatch({ type, players }: ReplayHeader): boolean {
  return type !== "Training" && [0, 1].every((team) => players.some((player) => player.team === team));
}

function times({ savedAt }: SavedReplay, header: ReplayHeader): { startedAt: number; endedAt: number } {
  const length = (header.frames / header.framesPerSecond) * 1000;
  // Without its start, there is the time when it was saved, at the end.
  const startedAt = Math.round(header.startedAt ?? (header.playedAt ?? savedAt) - length);
  return { startedAt, endedAt: Math.round(startedAt + length) };
}

function tell(replay: SavedReplay, header: ReplayHeader, decoded: Decoded | null, accounts: Me[]): PlayedMatch {
  const { clock = [] } = decoded ?? {};
  const present = header.players.filter(plays);
  // Nobody is two players.
  const me = present.find((player) => isMine(player, accounts));
  const players = present.map((player): PlayedPlayer => {
    const { account, ...result } = player;
    const index = decoded?.players.findIndex(({ name }) => name === player.name) ?? -1;
    const count = (kind: string) =>
      decoded && index >= 0 ? decoded.events.filter((event) => event.kind === kind && event.player === index).length : null;
    const found = decoded?.players[index];
    return {
      id: account,
      ...result,
      isMe: player === me,
      left: decoded !== null && index >= 0 && hasLeft(index, decoded),
      demolitions: found?.demolitions ?? count("demolition"),
      touches: found?.touches ?? null,
      epicSaves: count("epicSave"),
    };
  });
  return {
    name: replay.name,
    guid: guidOf(header),
    ...times(replay, header),
    map: header.map,
    playlist: decoded?.playlist ?? null,
    type: header.type,
    score: header.score,
    winner: header.winner,
    overtime: decoded && clock.some(([, , overtime]) => overtime),
    seconds: Math.round(header.secondsPlayed ?? header.frames / header.framesPerSecond),
    players,
    goals: header.goals.map((goal) => goalOf(goal, decoded)),
    complete: decoded !== null,
  };
}

/** Those who stay have a car until the end of play, except for the time of a demolition. */
function hasLeft(player: number, { cars, play }: Decoded): boolean {
  const end = play.at(-1)?.[1];
  const track = cars[player];
  if (end === undefined || !track) return false;
  return track.subarray(Math.max(end - ABSENT, 0) * 3, end * 3).every(Number.isNaN);
}

function goalOf({ frame, player, team }: ReplayHeader["goals"][number], decoded: Decoded | null): PlayedGoal {
  const tick = decoded?.clock.findLast(([at]) => at <= frame);
  return {
    clock: tick?.[1] ?? null,
    overtime: tick?.[2] ?? false,
    team,
    scorer: player || null,
    assister: decoded && assisterOf(frame, team, decoded),
    speed: decoded && speedAt(frame, decoded),
  };
}

/** The game counts the pass at about the same time as the goal. */
function assisterOf(goal: number, team: number, { events, players }: Decoded): string | null {
  const pass = events.find(
    ({ frame, kind, player }) =>
      kind === "assist" && Math.abs(frame - goal) <= SAME_ACTION && player !== null && players[player]?.team === team,
  );
  return players[pass?.player ?? -1]?.name ?? null;
}

function speedAt(goal: number, { ball }: Decoded): number | null {
  let most = 0;
  for (let frame = Math.max(goal - GOAL_BEFORE, 0); frame <= goal; frame++) {
    const [x = NaN, y = NaN, z = NaN] = ball.subarray(frame * 6 + 3, frame * 6 + 6);
    // Not a number while there is no ball.
    most = Math.max(most, Math.hypot(x, y, z) || 0);
  }
  return most > 0 ? Math.round(most * KMH * 10) / 10 : null;
}
