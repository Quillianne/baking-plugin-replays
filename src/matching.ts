/** Finds the replay of a match that was followed live. */

import type { Clues, Found, ReplayInfo } from "./contract.ts";
import type { SavedReplay } from "./folders.ts";
import type { ReplayHeader } from "./header.ts";

const MINUTE = 60_000;
/** The clock of two PCs may differ, and the game writes the date a little late. */
const AROUND = 20 * MINUTE;
/** With this part of the players in common, it can be the same match. */
const ENOUGH_PLAYERS = 0.6;

/** What the user said: yes to one replay, or no to some of them. */
export interface Answers {
  yes: string | null;
  no: string[];
}

export function find(match: Clues, replays: SavedReplay[], answers: Answers | null): Found {
  const named = (name: string) => replays.find((replay) => replay.name === name);
  const chosen = answers?.yes ? named(answers.yes) : undefined;
  if (chosen) return { status: "found", replays: [info(chosen)] };

  const left = replays.filter(({ name }) => !answers?.no.includes(name));
  const guid = match.guid && identifier(match.guid);
  const same = guid && left.find(({ header }) => header?.guid && identifier(header.guid) === guid);
  if (same) return { status: "found", replays: [info(same)] };

  const alike = left
    .flatMap((replay) => {
      const resemblance = replay.header && compare(match, replay.header, replay.savedAt);
      return resemblance ? [{ replay, ...resemblance }] : [];
    })
    .sort((a, b) => Number(b.sure) - Number(a.sure) || b.closeness - a.closeness);
  const sure = alike.filter((one) => one.sure);
  const [only] = sure;
  if (only && sure.length === 1) return { status: "found", replays: [info(only.replay)] };
  const doubtful = (sure.length > 0 ? sure : alike).slice(0, 5);
  return {
    status: doubtful.length > 0 ? "unsure" : "none",
    replays: doubtful.map(({ replay }) => info(replay)),
  };
}

/**
 * Whether this can be the replay of the match, by who played, the score and the
 * time. Two matches in a row can have the same players and the same score, so
 * without the time only the user can tell.
 */
function compare(
  match: Clues,
  header: ReplayHeader,
  savedAt: number,
): { sure: boolean; closeness: number } | null {
  // Saved before the match began: this is an older one.
  if (savedAt < match.startedAt - AROUND) return null;
  const [blue, orange] = header.score;
  const { score } = match;
  const sameScore = blue === score.blue && orange === score.orange;
  // Goals may have come after the part that was followed.
  const possible = !match.finished && blue >= score.blue && orange >= score.orange;
  if (!sameScore && !possible) return null;

  const players = common(match, header);
  if (players < ENOUGH_PLAYERS) return null;
  const { playedAt } = header;
  const away =
    playedAt === null
      ? null
      : Math.max(match.startedAt - playedAt, playedAt - match.endedAt, 0);
  // Another match that day, and not this one.
  if (away !== null && away > AROUND) return null;
  return {
    sure: sameScore && match.finished && away !== null && players > 0.99,
    closeness: players - (away ?? AROUND) / AROUND + (sameScore ? 1 : 0),
  };
}

/** The part of the players that are in both. Some may have left before the end. */
function common(match: Clues, header: ReplayHeader): number {
  const left = [...header.players];
  let found = 0;
  for (const { id, name, team } of match.players) {
    const index = left.findIndex((player) =>
      id && player.account
        ? sameAccount(id, player.account)
        : player.name === name && player.team === (team ?? player.team),
    );
    if (index >= 0) {
      left.splice(index, 1);
      found++;
    }
  }
  const most = Math.min(match.players.length, header.players.length);
  return most === 0 ? 0 : found / most;
}

/** `Platform|Uid|Splitscreen` for BakingCore, without the last part for a replay. */
function sameAccount(one: string, other: string): boolean {
  const [, uid] = one.toLowerCase().split("|");
  return uid !== undefined && uid === other.toLowerCase().split("|")[1];
}

/** The game writes it with dashes, braces or neither. */
/** The game writes them in several ways. */
export function identifier(guid: string): string {
  return guid.replace(/[^0-9a-z]/gi, "").toUpperCase();
}

export function info({ name, savedAt, header }: SavedReplay): ReplayInfo {
  return {
    name,
    savedAt: Math.round(savedAt),
    title: header?.title ?? null,
    map: header?.map ?? null,
    score: header?.score ?? null,
  };
}
