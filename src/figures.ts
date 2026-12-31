/**
 * Boost used, speed and possession while a match takes place.
 *
 * The game gives the gauge of each car, not what it burnt, and hides the cars of
 * the other team while the user plays.
 */

import type { Match, Player } from "@bakingcore/sdk";
import type { Figures, TeamFigures } from "./contract.ts";
import { add, held, neutralPart, NOTHING, type Held, type TeamTouch } from "./possession.ts";

/** A full tank lasts three seconds. */
const BURN = 100 / 3;
/** The state comes ten times per second. After a longer hole, nothing is known. */
const LONGEST = 1;

interface Drive {
  name: string;
  team: number | null;
  boost: number;
  /** Seconds with a car, and the sum of its speeds over them. */
  seconds: number;
  speeds: number;
  /** The gauge a moment ago, with the same car. */
  gauge: number | null;
  /** The game hid this car at some point, so that the total would be wrong. */
  hidden: boolean;
}

export class Counter {
  readonly #drives = new Map<number, Drive>();
  #at: number | null = null;
  #seconds = 0;
  /** Who had the ball before the last kick-off, or before a hole. */
  #before: Held = NOTHING;
  /** Since then: when it started, and who touched the ball, in seconds of play. */
  #from = 0;
  #touches: TeamTouch[] = [];
  #territory: Shares = [0, 0];
  /** The ball was touched since the kick-off. */
  #touched = true;
  #half: 0 | 1 | null = null;

  /** `now` is in milliseconds. */
  update(match: Match, now: number): void {
    const inPlay = match.phase === "playing" && !match.paused;
    const since = inPlay && this.#at !== null ? (now - this.#at) / 1000 : 0;
    this.#at = inPlay ? now : null;
    if (!inPlay) {
      for (const drive of this.#drives.values()) drive.gauge = null;
      if (match.phase === "countdown") this.kickOff();
      return;
    }
    const passed = since > LONGEST ? 0 : since;
    // Nobody knows who touched the ball meanwhile.
    if (since > LONGEST) this.#closeTouches();
    this.#seconds += passed;
    if (this.#touched && this.#half !== null) this.#territory[this.#half] += passed;
    for (const player of match.players) this.#drive(player, passed);
  }

  kickOff(): void {
    this.#closeTouches();
    this.#touched = false;
    this.#half = null;
  }

  /**
   * The place of the ball is only known when it is touched. `now` is on the same clock
   * as that of `update`.
   */
  touch(y: number, teams: (number | null)[], now: number): void {
    this.#touched = true;
    // The blue team defends the negative side.
    this.#half = y > 0 ? 0 : 1;
    if (this.#at === null) return;
    const at = this.#seconds + Math.min(Math.max(now - this.#at, 0) / 1000, LONGEST);
    for (const team of new Set(teams)) {
      if (team === 0 || team === 1) this.#touches.push({ at, team });
    }
  }

  /** The last three seconds may still change, once a touch confirms or takes the ball. */
  get #held(): Held {
    return add(this.#before, held(this.#touches, this.#from, this.#seconds));
  }

  /** The part of the time when neither team had the ball. */
  get neutral(): number | null {
    return neutralPart(this.#held);
  }

  #closeTouches(): void {
    this.#before = this.#held;
    this.#from = this.#seconds;
    this.#touches = [];
  }

  /** What one player did, or `null` for what is not known. */
  of(shortcut: number): { boost: number | null; speed: number | null } {
    const drive = this.#drives.get(shortcut);
    if (!drive || drive.hidden || drive.seconds === 0) return { boost: null, speed: null };
    return { boost: tenth(drive.boost), speed: tenth(drive.speeds / drive.seconds) };
  }

  get teams(): [TeamFigures, TeamFigures] {
    const { blue, orange } = this.#held;
    const possession = shares([blue, orange]);
    const territory = shares(this.#territory);
    const team = (number: 0 | 1): TeamFigures => ({
      // Those who left count too.
      ...together([...this.#drives.values()].filter((drive) => drive.team === number)),
      possession: possession?.[number] ?? null,
      territory: territory?.[number] ?? null,
    });
    return [team(0), team(1)];
  }

  figures(match: Match): Figures {
    return {
      key: match.key,
      seconds: tenth(this.#seconds),
      complete: !match.joinedInProgress,
      players: match.players.map(({ shortcut, name, team }) => ({
        shortcut,
        name,
        team,
        ...this.of(shortcut),
      })),
      teams: this.teams,
      neutral: this.neutral,
    };
  }

  #drive({ shortcut, name, team, car }: Player, passed: number): void {
    let drive = this.#drives.get(shortcut);
    if (!drive) {
      drive = { name, team, boost: 0, seconds: 0, speeds: 0, gauge: null, hidden: false };
      this.#drives.set(shortcut, drive);
    }
    drive.team = team;
    if (!("value" in car) || car.value.demolished) {
      drive.hidden ||= "missing" in car && car.missing === "hidden";
      // The next car starts with its own gauge.
      drive.gauge = null;
      return;
    }
    const { boost, boosting, speed } = car.value;
    if (drive.gauge !== null && passed > 0) {
      const fall = drive.gauge - boost;
      // A pad taken while boosting hides what was burnt meanwhile.
      drive.boost += fall >= 0 ? fall : boosting ? BURN * passed : 0;
    }
    drive.gauge = boost;
    drive.seconds += passed;
    drive.speeds += speed * passed;
  }
}

type Shares = [number, number];

/** The part of each team, from 0 to 1. */
export function shares([blue, orange]: Shares): Shares | null {
  const all = blue + orange;
  if (all === 0) return null;
  const part = Math.round((blue / all) * 1000) / 1000;
  return [part, Math.round((1 - part) * 1000) / 1000];
}

/** What a team did, unless a part of it is not known. */
export function together(
  drives: { boost: number; seconds: number; speeds: number; hidden?: boolean }[],
): Pick<TeamFigures, "boost" | "speed"> {
  const sum = (of: (drive: (typeof drives)[number]) => number) =>
    drives.reduce((total, drive) => total + of(drive), 0);
  const seconds = sum((drive) => drive.seconds);
  if (seconds === 0 || drives.some(({ hidden }) => hidden)) return { boost: null, speed: null };
  return { boost: tenth(sum(({ boost }) => boost)), speed: tenth(sum(({ speeds }) => speeds) / seconds) };
}

export const tenth = (value: number) => Math.round(value * 10) / 10;
