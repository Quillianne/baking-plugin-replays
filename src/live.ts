/** Tells a match while it takes place, from what the game says. */

import type { GameEvent, GameState, Match, PlayerRef } from "@bakingcore/sdk";
import type { Analysis, Figures, Happening, Side, Tick, Touch } from "./contract.ts";
import { FIELD } from "./contract.ts";
import { Counter } from "./figures.ts";
import { plain } from "./moments.ts";
import { netOf, ownNet, spot, type Place } from "./nets.ts";

/** A save is told a little after the touch that made it. */
const SAVE_AFTER = 2_000;
const SHOT_BEFORE = 5_000;
const SECOND = 1_000;

/** With no limit, a match left open all night would fill the memory. */
const MOST = 5_000;

interface Action {
  at: number;
  event: Happening;
}

/** Those of the game, which the page shows with its own words and colors. */
const USUAL = { names: ["blue", "orange"], colors: ["#1873ff", "#c26418"] };

function side({ teams }: Match, number: number): Side {
  const team = teams.find((one) => one.number === number);
  const [name = "", color = ""] = [team?.name.trim(), team?.primaryColor.toLowerCase()];
  return {
    name: name === "" || USUAL.names.includes(name.toLowerCase()) ? null : name,
    color: /^#[0-9a-f]{6}$/.test(color) && !USUAL.colors.includes(color) ? color : null,
  };
}

export class Live {
  readonly key: string;
  #match: Match | null = null;
  #started = false;
  /** Seconds of play that went by, as the clock of the game showed them. */
  #seconds = 0;
  #overtime = false;
  #tickedAt: number | null = null;
  #clock: Tick[] = [];
  #events: Happening[] = [];
  #touches: Touch[] = [];
  #lastTouch = new Map<number, { at: number; place: Place }>();
  /** Shots that led to nothing yet. */
  #shots: Action[] = [];
  /** The last goal, until the game sends it again with its true place. */
  #goal: Happening | null = null;
  /** Where the last goal went in, when it is known. */
  #goalPlace: Place | null = null;
  #nextId = 0;
  readonly #counter = new Counter();

  constructor(key: string) {
    this.key = key;
  }

  get analysis(): Analysis | null {
    const match = this.#match;
    if (!match) return null;
    const score = (number: number) => match.teams.find((team) => team.number === number)?.score ?? 0;
    return {
      title: null,
      map: match.arena || null,
      score: [score(0), score(1)],
      seconds: this.#started ? this.#seconds : null,
      framesPerSecond: null,
      // Without a time limit, it may stay at zero.
      ...(this.#clock.some(([, shown]) => shown > 0) && { clock: [...this.#clock] }),
      events: [...this.#events],
      moments: plain(this.#events),
      players: match.players.map(({ id, shortcut, name, team, stats }) => ({
        name,
        team,
        bot: /\|0*(\||$)/.test(id),
        score: stats.score,
        goals: stats.goals,
        assists: stats.assists,
        saves: stats.saves,
        shots: stats.shots,
        ...this.#counter.of(shortcut),
      })),
      sides: [side(match, 0), side(match, 1)],
      teams: this.#counter.teams,
      neutral: this.#counter.neutral,
      touches: [...this.#touches],
      presence: [],
      complete: !match.joinedInProgress,
    };
  }

  get figures(): Figures | null {
    return this.#match && this.#counter.figures(this.#match);
  }

  update({ match }: GameState, now = Date.now()): void {
    if (match?.key !== this.key) return;
    // Joined during overtime.
    if (!this.#started) {
      this.#overtime = match.clock.overtime;
      this.#clock = [[0, match.clock.seconds, this.#overtime]];
    }
    this.#match = match;
    this.#counter.update(match, now);
  }

  /** Says whether there is something new to show. */
  add(event: GameEvent, now = Date.now()): boolean {
    if (event.matchKey !== this.key) return false;
    // It comes at the end of the replay of the goal, even if the players skip it.
    if (event.type === "goalReplayed") return this.#placeGoal(event.data.location);
    if (event.inReplay) return false;
    const { at } = event;
    switch (event.type) {
      case "countdownStarted":
        this.#counter.kickOff();
        return false;
      case "roundStarted":
        this.#started = true;
        this.#tickedAt = at;
        return true;
      case "clockChanged":
        this.#started = true;
        // The change to overtime too: the ball was still in play once the clock was at zero.
        this.#seconds++;
        this.#overtime = event.data.overtime;
        if (this.#clock.length < MOST) this.#clock.push([this.#seconds, event.data.seconds, this.#overtime]);
        this.#tickedAt = at;
        return true;
      case "ballHit": {
        const { players, location } = event.data;
        // Not `at`, which may be on the clock of another PC.
        this.#counter.touch(location.y, players.map(({ team }) => team), now);
        for (const player of players) {
          this.#lastTouch.set(player.shortcut, { at, place: location });
        }
        const [first] = players;
        if (this.#touches.length < MOST) {
          this.#touches.push([along(location.y), across(location.x), first?.team ?? null]);
        }
        return true;
      }
      case "goalScored": {
        const { scorer, assister, location } = event.data;
        this.#takeShot(at, (shot) => shot.player === scorer?.name);
        const known = this.#isOwnPlace(location, scorer?.team ?? null);
        this.#goalPlace = known ? location : null;
        this.#goal = this.#add(at, {
          kind: "goal",
          ...who(scorer),
          // Without a scorer, the net still says for which team it counts.
          team: scorer?.team ?? (known ? scoredIn(location) : null),
          other: assister?.name ?? null,
          spot: known ? spot(netOf(location.y), location) : null,
        });
        return true;
      }
      case "matchEnded":
        // The game then shows any goal of the match behind the final screens.
        this.#goal = null;
        return false;
      case "crossbarHit": {
        const { location, lastTouch } = event.data;
        const place = spot(netOf(location.y), location);
        this.#add(at, { kind: "crossbar", ...who(lastTouch), spot: place });
        return true;
      }
      case "statEarned":
        return this.#earned(at, event.data);
      default:
        return false;
    }
  }

  /**
   * The game often tells a goal before it works out where the ball went in, with the
   * place of the goal before, maybe of another match.
   */
  #isOwnPlace(place: Place, team: number | null): boolean {
    const before = this.#goalPlace;
    if (!before || (before.x === place.x && before.y === place.y && before.z === place.z)) return false;
    return team === null || scoredIn(place) === team;
  }

  #placeGoal(place: Place): boolean {
    const goal = this.#goal;
    if (!goal) return false;
    goal.spot = spot(netOf(place.y), place);
    goal.team ??= scoredIn(place);
    this.#goalPlace = place;
    this.#goal = null;
    return true;
  }

  #earned(
    at: number,
    { stat, player, other }: { stat: string; player: PlayerRef | null; other: PlayerRef | null },
  ): boolean {
    switch (stat) {
      case "Shot": {
        const event = this.#add(at, { kind: "shot", ...who(player) });
        this.#shots.push({ at, event });
        return true;
      }
      case "Save":
      case "EpicSave": {
        // Both are earned for the same action, in either order.
        const known = this.#events.findLast(
          (event) => event.kind === "save" && event.player === player?.name,
        );
        if (known && this.#now(at) - known.seconds < 1) {
          known.epic ||= stat === "EpicSave";
          return true;
        }
        const shot = this.#takeShot(at, (shot) => shot.team !== player?.team);
        const touch = player && this.#lastTouch.get(player.shortcut);
        const net = ownNet(player?.team ?? null);
        this.#add(at, {
          kind: "save",
          ...who(player),
          other: shot?.player ?? null,
          epic: stat === "EpicSave",
          spot: net !== null && touch && at - touch.at < SAVE_AFTER ? spot(net, touch.place) : null,
        });
        return true;
      }
      case "Demolish":
      case "Demolition":
        this.#add(at, { kind: "demolition", ...who(player), other: other?.name ?? null });
        return true;
      default:
        return false;
    }
  }

  /** The shot that led to this is not told apart from it. */
  #takeShot(at: number, isRight: (shot: Happening) => boolean): Happening | null {
    const shot = this.#shots.findLast((shot) => at - shot.at < SHOT_BEFORE && isRight(shot.event));
    if (!shot) return null;
    this.#shots = this.#shots.filter((other) => other !== shot);
    this.#events = this.#events.filter((event) => event !== shot.event);
    return shot.event;
  }

  #now(at: number): number {
    const since = this.#tickedAt === null ? 0 : Math.min(at - this.#tickedAt, SECOND - 1);
    return this.#seconds + Math.floor(Math.max(since, 0) / 10) / 100;
  }

  #add(at: number, event: Partial<Happening> & Pick<Happening, "kind">): Happening {
    const added = {
      id: this.#nextId++,
      seconds: this.#now(at),
      player: null,
      team: null,
      other: null,
      epic: false,
      spot: null,
      ...event,
    };
    if (this.#events.length < MOST) this.#events.push(added);
    return added;
  }
}

/** The team that scores there. */
const scoredIn = ({ y }: Place): 0 | 1 => (netOf(y) === 1 ? 0 : 1);

function who(player: PlayerRef | null) {
  return { player: player?.name ?? null, team: player?.team ?? null };
}

const thousandth = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 1000) / 1000;
/** From the back of the blue net to the back of the orange one. */
export const along = (y: number) => thousandth(y / FIELD.length + 0.5);
/** From top to bottom, with the blue net on the left. */
export const across = (x: number) => thousandth(0.5 - x / FIELD.width);
