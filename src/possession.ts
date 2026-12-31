/**
 * Who has the ball, from who touches it. The same rule for a replay and for a match
 * while it takes place.
 *
 * It follows the possession of subtr-actor (MIT, https://github.com/rlrml/subtr-actor):
 * a team has the ball from its first touch once it touches it again soon enough. A
 * single touch of the other team only challenges that. The hold after each touch, and
 * the touches taken for one, are our own.
 */

export type Team = 0 | 1;

export interface TeamTouch {
  /** In seconds. */
  at: number;
  team: Team;
}

/** Seconds of play. */
export interface Held {
  blue: number;
  orange: number;
  neutral: number;
}

export const NOTHING: Held = { blue: 0, orange: 0, neutral: 0 };

/** In seconds, for a team to touch the ball again. */
const CONFIRMS = 3;
/** In seconds. A touch gives the ball that long, unless somebody else touches it. */
const HOLDS = 1;
/** In seconds. The game may tell one touch several times in a row. */
const SAME_TOUCH = 0.12;

/** From one kick-off to the next goal, or until now. `touches` are in the order of time. */
export function held(touches: TeamTouch[], from: number, to: number): Held {
  const apart = distinct(touches.filter(({ at }) => at >= from && at < to));
  const kept = confirmed(apart);
  const time = [0, 0] as [number, number];
  for (const [index, { at, teams }] of apart.entries()) {
    const lasts = (apart[index + 1]?.at ?? to) - at;
    const team = kept[index] ?? null;
    if (team !== null) time[team] += lasts;
    else if (teams.length === 1) time[teams[0]!] += Math.min(lasts, HOLDS);
  }
  const [blue, orange] = time;
  return { blue, orange, neutral: Math.max(0, to - from - blue - orange) };
}

export function add(one: Held, other: Held): Held {
  return {
    blue: one.blue + other.blue,
    orange: one.orange + other.orange,
    neutral: one.neutral + other.neutral,
  };
}

/** The part of the time in play when neither team had the ball, from 0 to 1. */
export function neutralPart({ blue, orange, neutral }: Held): number | null {
  const all = blue + orange + neutral;
  return all > 0 ? Math.round((neutral / all) * 1000) / 1000 : null;
}

interface Moment {
  at: number;
  /** Both when they touched it at once. */
  teams: Team[];
}

/** Without this, the many contacts of a single touch would confirm it. */
function distinct(touches: TeamTouch[]): Moment[] {
  const last: [number, number] = [-Infinity, -Infinity];
  const moments: Moment[] = [];
  for (const { at, team } of touches) {
    if (at - last[team] < SAME_TOUCH) continue;
    last[team] = at;
    const before = moments.at(-1);
    if (before?.at === at) before.teams.push(team);
    else moments.push({ at, teams: [team] });
  }
  return moments;
}

/** For each touch, the team that surely has the ball from there to the next one. */
function confirmed(touches: Moment[]): (Team | null)[] {
  const kept = touches.map((): Team | null => null);
  const give = (team: Team, from: number, to: number) => kept.fill(team, from, to);
  /** The team that has the ball, or that touched it once, and its last touch. */
  let holder = null as { team: Team; touch: number; isSure: boolean } | null;
  /** The touch of the other team that came after it. */
  let challenge: number | null = null;
  for (const [index, { at, teams }] of touches.entries()) {
    const waits: number | null = challenge ?? holder?.touch ?? null;
    if (waits !== null && at - touches[waits]!.at > CONFIRMS) holder = challenge = null;
    const team = teams.length === 1 ? teams[0]! : null;
    if (!holder?.isSure) {
      if (team === null) continue;
      const again: boolean = holder?.team === team;
      if (holder && again) give(team, holder.touch, index);
      holder = { team, touch: index, isSure: again };
    } else if (team === holder.team) {
      give(team, holder.touch, index);
      holder.touch = index;
      challenge = null;
    } else if (challenge === null) {
      if (team === null) {
        give(holder.team, holder.touch, index);
        holder.touch = index;
      }
      challenge = index;
    } else if (team !== null) {
      give(team, challenge, index);
      holder = { team, touch: index, isSure: true };
      challenge = null;
    }
  }
  return kept;
}
