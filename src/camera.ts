/**
 * Puts the camera of a replay on a player: on the user when it opens, and on
 * whoever made the moment they chose. It never moves otherwise.
 */

import type { Command, GameState, Match, Player } from "@bakingcore/sdk";
import { THIS_PC, type Settings } from "./contract.ts";

/** The game needs a moment after a command before it takes the next. */
const SETTLE = 400;
/** The other PC first puts its own user there. */
const SETTLE_THERE = 2_000;
const AGAIN = 1_500;
const TRIES = 4;
/** The players may come a little after the replay. */
const LASTS = 10_000;
/** The longest a replay takes to open. */
const OPENING = 90_000;
/** The accounts of the user, the last one first. */
const REMEMBERED = 5;

export const DEFAULT_SETTINGS: Settings = { startOnMe: true, viewOfMoment: false, lightField: false, showMoves: false };

export interface Me {
  id: string;
}

interface Wanted {
  who: (match: Match) => Player | undefined;
  settle: number;
  from: number;
  until: number;
  tries: number;
  sentAt: number;
  /** Waits for this replay to open. */
  name: string | null;
}

export interface CameraOutside {
  send(command: Command, source: string): Promise<void>;
  remember(accounts: Me[]): void;
  /** The camera of this game was just put on a player. */
  put(source: string): void;
}

export class Camera {
  settings: Settings;
  #accounts: Me[];
  /** BakingCore keeps the accounts, so this has nothing to learn. */
  #isGiven = false;
  readonly #outside: CameraOutside;
  readonly #wanted = new Map<string, Wanted>();
  /** The last replay opened from here on each PC, by its name. */
  readonly #openedHere = new Map<string, string>();

  constructor(outside: CameraOutside, settings: Partial<Settings> = {}, accounts: Me[] = []) {
    this.#outside = outside;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.#accounts = accounts;
  }

  get accounts(): Me[] {
    return this.#accounts;
  }

  get knowsMe(): boolean {
    return this.#accounts.length > 0;
  }

  /** The accounts that BakingCore keeps. */
  give(accounts: Me[]): void {
    this.#isGiven = true;
    this.#accounts = accounts.map(({ id }) => ({ id }));
    this.#outside.remember(this.#accounts);
  }

  /** The user plays: this is how they are found in a replay later. */
  learn({ match }: GameState): void {
    if (this.#isGiven || match?.perspective !== "player" || match.localPlayer === null) return;
    const player = match.players.find(({ shortcut }) => shortcut === match.localPlayer);
    if (!player || !isAccount(player.id) || sameAccount(this.#accounts[0]?.id, player.id)) return;
    const others = this.#accounts.filter(({ id }) => !sameAccount(id, player.id));
    this.#accounts = [{ id: player.id }, ...others].slice(0, REMEMBERED);
    this.#outside.remember(this.#accounts);
  }

  /** A replay opens. Without the user in it, the camera stays as it is. */
  opens(source: string, name: string | null, now = Date.now()): void {
    if (name !== null) this.#openedHere.set(source, name.toLowerCase());
    if (!this.settings.startOnMe || this.#accounts.length === 0) return;
    const who = ({ players }: Match) => this.#me(players);
    this.#want(source, who, name, now, source === THIS_PC ? SETTLE : SETTLE_THERE);
  }

  /**
   * Whether this replay starts on the user. Null while its players are not known. On
   * another PC, this plugin only does it for the replays opened from here.
   */
  startsOnMe(source: string, match: Match | null, open: string | null): boolean | null {
    if (!this.settings.startOnMe || this.#accounts.length === 0) return false;
    if (!match || open === null || !match.players.some(({ name }) => name !== "")) return null;
    if (source !== THIS_PC && this.#openedHere.get(source) !== open.toLowerCase()) return false;
    return this.#me(match.players) !== undefined;
  }

  /** The game goes to a moment of this player. */
  moment(source: string, name: string | null, team: number | null, now = Date.now()): void {
    // Going elsewhere forgets the previous one.
    this.#wanted.delete(source);
    if (!this.settings.viewOfMoment || !name) return;
    const who = ({ players }: Match) =>
      players.find((player) => player.name === name && (team === null || player.team === team));
    this.#want(source, who, null, now, SETTLE);
  }

  /** Called several times per second, with the replay that is open. */
  follow(source: string, match: Match | null, open: string | null, now = Date.now()): void {
    const wanted = this.#wanted.get(source);
    if (!wanted) return;
    if (now > wanted.until) {
      this.#wanted.delete(source);
      return;
    }
    if (!match || open === null) return;
    if (wanted.name !== null) {
      if (open.toLowerCase() !== wanted.name.toLowerCase()) return;
      wanted.name = null;
      wanted.from = now + wanted.settle;
      wanted.until = now + wanted.settle + LASTS;
    }
    if (now < wanted.from) return;
    const player = wanted.who(match);
    if (!player) return;
    // A user who takes the camera elsewhere after that keeps it.
    const isThere = wanted.tries > 0 && match.target?.shortcut === player.shortcut;
    if (isThere || wanted.tries >= TRIES) {
      this.#wanted.delete(source);
      return;
    }
    if (wanted.tries > 0 && now - wanted.sentAt < AGAIN) return;
    wanted.tries++;
    wanted.sentAt = now;
    const Data = { Focus: String(player.shortcut), Perspective: "PlayerView" as const };
    this.#outside.send({ Command: "ChangePOV", Data }, source).then(
      () => this.#outside.put(source),
      // The replay opened all the same.
      () => {},
    );
  }

  #me(players: Player[]): Player | undefined {
    for (const { id } of this.#accounts) {
      const player = players.find((player) => sameAccount(player.id, id));
      if (player) return player;
    }
    return undefined;
  }

  #want(
    source: string,
    who: Wanted["who"],
    name: string | null,
    now: number,
    settle: number,
  ): void {
    const until = now + settle + (name === null ? LASTS : OPENING);
    this.#wanted.set(source, { who, name, settle, from: now + settle, until, tries: 0, sentAt: 0 });
  }
}

/** `Platform|Uid|Splitscreen`. Bots have no account. */
function isAccount(id: string): boolean {
  const [platform, uid] = id.split("|");
  return Boolean(platform) && Boolean(uid) && !/^0*$/.test(uid ?? "");
}

/** The last part can be missing: a replay does not have it. */
export function sameAccount(a: string | undefined, b: string): boolean {
  const account = (id: string) => id.split("|").slice(0, 2).join("|").toLowerCase();
  return a !== undefined && account(a) === account(b);
}
