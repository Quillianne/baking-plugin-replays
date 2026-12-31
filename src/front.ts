/**
 * The front between both teams: each place goes to the team that is the most likely to
 * get a ball there, and the ones that everybody is far from to the team that defends that side.
 *
 * Football calls this pitch control. The full model is the one of William Spearman, as in
 * https://github.com/Friends-of-Tracking-Data-FoTD/LaurieOnTracking, with cars instead of
 * people: when each of them gets to the ball, in `reach.ts`, and where the ball goes, in
 * `flight.ts`, are those of this game. The light one only goes by the time that each car needs to arrive. See
 * https://www.sfu.ca/~tswartz/papers/pitch_control.pdf. The numbers of the cars are those of
 * https://www.smish.dev/rocket_league/ground_control and https://rlgym.org/Cheatsheets/game_values.
 */

import { FIELD, METRE, PATH, type Presence } from "./contract.ts";
import { flight } from "./flight.ts";
import { reach, type Car } from "./reach.ts";

export type { Car };

/** `light` only looks at who comes first, and `full` at how likely each one is to get the ball. */
export type Model = "full" | "light";

/** For each cell, row by row, how sure it is that blue holds it: from 1 to -1 for orange. */
export interface Sure {
  columns: number;
  rows: number;
  values: number[];
}

/** Who holds the field at one time. */
export interface Ground {
  line: Front;
  /** Only from the full model. */
  sure: Sure | null;
}

/** For each row of the field, from top to bottom, how far from the blue end the front is, from 0 to 1. */
export type Front = number[];

const LENGTH = FIELD.length;
const WIDTH = FIELD.width;
/** With boost, which most players have or find on their way. */
const FASTEST = 2_300;
/** Of the throttle for a car that starts. */
const PUSH = 1_600;
/** In seconds for each radian, to face the place. */
const TURN = 0.3;

/** In seconds, over flat ground, for the light model. */
export function arrival({ x, y, speed }: Car, toX: number, toY: number): number {
  const distance = Math.hypot(toX - x, toY - y);
  if (distance < 1) return 0;
  const along = (speed[0] * (toX - x) + speed[1] * (toY - y)) / distance;
  const total = Math.hypot(...speed);
  const angle = total > 1 ? Math.acos(Math.min(Math.max(along / total, -1), 1)) : 0;
  // Slow cars turn on the spot, or just reverse.
  const turning = TURN * angle * (total > 300 ? 1 : 0.5);
  const start = Math.min(Math.max(along, 0), FASTEST);
  const pushed = (FASTEST ** 2 - start ** 2) / (2 * PUSH);
  if (distance < pushed) return turning + (Math.sqrt(start ** 2 + 2 * PUSH * distance) - start) / PUSH;
  return turning + (FASTEST - start) / PUSH + (distance - pushed) / FASTEST;
}

/** How finely each model looks at the field. */
const SIZES = { full: { columns: 80, rows: 55 }, light: { columns: 40, rows: 28 } };
/** In seconds. A lead much shorter than this hardly counts. */
const LEAD = 0.6;
/** In seconds. When nobody can be there by then, who is first says little. */
const SOON = 1.6;
/** What such a place counts, and how sharply it goes from one side to the other. */
const FAR = 0.5;
const SHARP = 0.1;
/** How much the front resists to a bend, for the finest cells. */
const STIFF = 0.3;
/** The most columns that it crosses from a row to the next. */
const STEEPEST = 14;

/**
 * In seconds, how much an arrival may differ from what is expected, then how fast a car
 * that is there takes the ball. The first told the best who made the next touch on real
 * replays. The second is that of football, as nothing did better.
 */
const SPREAD = 0.05;
const TAKES = 4.3;
/** Of the ball on its way to a place that it does not go to by itself, on average. */
const BALL_SPEED = 1_500;
/** How far from its way a ball is hardly the one that comes by itself. */
const ASIDE = 500;
/** In seconds. */
const MOMENT = 0.08;
const LONGEST = 10;
/** Of the ball that somebody has. What is left changes nothing. */
const ENOUGH = 0.98;
const STEEP = Math.PI / Math.sqrt(3) / SPREAD;

/**
 * How likely blue is to get a ball that goes to a place, from when each car can be there
 * and when the ball is.
 */
export function chance(blue: number[], orange: number[], ball: number): number {
  let [ofBlue, ofOrange] = [0, 0];
  // Nobody is there long before the first one.
  const start = Math.max(ball, Math.min(...blue, ...orange) - 4 * SPREAD);
  const there = (cars: number[], now: number) => {
    let sum = 0;
    for (const at of cars) sum += 1 / (1 + Math.exp(-STEEP * (now - at)));
    return sum * TAKES;
  };
  for (let now = start; now < start + LONGEST && ofBlue + ofOrange < ENOUGH; now += MOMENT) {
    const [forBlue, forOrange] = [there(blue, now), there(orange, now)];
    const all = forBlue + forOrange;
    if (all === 0) continue;
    // What they take of the rest in this moment.
    const taken = (1 - ofBlue - ofOrange) * (1 - Math.exp(-all * MOMENT));
    ofBlue += (taken * forBlue) / all;
    ofOrange += (taken * forOrange) / all;
  }
  return ofBlue / (ofBlue + ofOrange || 1);
}

/** For how long the ball is followed, and how often. */
const FOLLOWED = 81;
export const FOLLOW = { every: 3, seconds: 0.05 };

/** Where the ball goes by itself, on the field that lies on its side. Only itself when its height is not known. */
export function wayOf({ x, y, speed, height, climb = 0 }: Car, count = FOLLOWED): { x: number; y: number; up: number }[] {
  if (height === undefined) return [{ x, y, up: 0 }];
  return flight([x - LENGTH / 2, y - WIDTH / 2, height], [...speed, climb], count, FOLLOW.every)
    .map(([along, across, up]) => ({ x: along + LENGTH / 2, y: across + WIDTH / 2, up }));
}

/** When the ball can be at a place, and how high, from the way that it goes by itself. */
function coming(way: ReturnType<typeof wayOf>, x: number, y: number): { time: number; up: number } {
  const [now] = way;
  if (!now) return { time: 0, up: 0 };
  // Squares, as this is done for each place of the field.
  const far = (at: typeof now) => (at.x - x) ** 2 + (at.y - y) ** 2;
  let least = Infinity;
  for (const at of way) least = Math.min(least, far(at));
  least = Math.sqrt(least);
  // The first time that it comes by, rather than when it is the closest.
  const near = Math.max(least + 60, 150) ** 2;
  const step = way.findIndex((at) => far(at) <= near);
  // Somebody has to bring it to the places that it does not go to.
  const itself = Math.exp(-((least / ASIDE) ** 2));
  return {
    time: itself * step * FOLLOW.seconds + ((1 - itself) * Math.sqrt(far(now))) / BALL_SPEED,
    up: itself * (way[step]?.up ?? 0),
  };
}

/** One line only, so it leaves out the few places that a team holds behind the other. */
export function ground(blue: Car[], orange: Car[], ball: Car | null, model: Model): Ground | null {
  if (blue.length + orange.length === 0) return null;
  const { columns, rows } = SIZES[model];
  // Larger cells weigh less against the bends, as there are fewer of them.
  const stiff = STIFF * (columns / SIZES.full.columns);
  const round = Math.round(rows / 27);
  // Halfway between the teams. The one without a car only has its net.
  const mean = (team: Car[], net: number) =>
    team.length ? team.reduce((sum, { x }) => sum + x, 0) / team.length : net * LENGTH;
  const middle = (mean(blue, 0) + mean(orange, 1)) / 2 / LENGTH;
  const sure: number[] = [];
  const way = ball && model === "full" ? wayOf(ball) : [];
  // For each row, what is on the wrong side of a front at each column.
  const wrong = Array.from({ length: rows }, (_, row) => {
    const y = ((row + 0.5) / rows) * WIDTH;
    const leads = Array.from({ length: columns }, (_, column) => {
      const x = ((column + 0.5) / columns) * LENGTH;
      const { time, up } = coming(way, x, y);
      const [ofBlue, ofOrange] = [blue, orange].map((team) =>
        team.map((car) => (model === "light" ? arrival(car, x, y) : reach(car, x, y, up)))) as [number[], number[]];
      const [first, second] = [Math.min(...ofBlue), Math.min(...ofOrange)];
      const lead = model === "light"
        ? Math.tanh((second - first) / LEAD)
        : 2 * chance(ofBlue, ofOrange, time) - 1;
      const matters = Math.exp(-((Math.min(first, second) / SOON) ** 2));
      const far = FAR * Math.tanh((middle - x / LENGTH) / SHARP);
      const value = matters * lead + (1 - matters) * far;
      sure.push(value);
      return value;
    });
    let sum = leads.reduce((total, lead) => total + Math.max(lead, 0), 0);
    return [sum, ...leads.map((lead) => (sum -= lead))];
  });
  // The line with the least on its wrong side, and the fewest bends.
  const steps: number[][] = [];
  let least = wrong[0] ?? [];
  for (const row of wrong.slice(1)) {
    const from = row.map((_, column) => {
      let best = column;
      let price = Infinity;
      for (let other = Math.max(column - STEEPEST, 0); other <= Math.min(column + STEEPEST, columns); other++) {
        const next = (least[other] ?? 0) + stiff * (other - column) ** 2;
        if (next < price) [best, price] = [other, next];
      }
      return best;
    });
    least = row.map((cost, column) => cost + (least[from[column] ?? 0] ?? 0) + stiff * ((from[column] ?? 0) - column) ** 2);
    steps.push(from);
  }
  const line = [least.indexOf(Math.min(...least))];
  for (const from of steps.toReversed()) line.unshift(from[line[0] ?? 0] ?? 0);
  const rounded = line.map((_, row) => {
    const around = line.slice(Math.max(row - round, 0), row + round + 1);
    const column = around.reduce((sum, one) => sum + one, 0) / around.length;
    const [start, end] = edges(row, rows);
    return Math.min(Math.max(column / columns, start), end);
  });
  return { line: rounded, sure: model === "full" ? { columns, rows, values: sure } : null };
}

/** The goal line, and what the corners cut, as in the drawing of the page. */
const LINE = 0.0733;
const CORNER = { length: 0.0958, width: 0.14 };

/** Where the field starts and ends on a row, without the nets. */
function edges(row: number, rows: number): [number, number] {
  const wall = (Math.min(row, rows - 1 - row) + 0.5) / rows;
  const start = LINE + CORNER.length * Math.max(0, 1 - wall / CORNER.width);
  return [start, 1 - start];
}

/** The part of the field that blue holds. */
export function held(line: Front): number {
  let [blue, whole] = [0, 0];
  for (const [row, column] of line.entries()) {
    const [start, end] = edges(row, line.length);
    blue += column - start;
    whole += end - start;
  }
  return blue / whole;
}

/** In seconds. */
const FULL_TANK = 3;
/** In steps of a path, to know the speed of a car. */
const BEFORE = 2;

/** The car of a player at a step, or the ball. `null` when it is not on the field. */
export function carOf({ path, speeds, heights, climbs, boosts }: Presence, step: number): Car | null {
  const place = (at: number) => {
    const cell = path?.[at] ?? -1;
    if (cell < 0) return null;
    const [column, row] = [cell % PATH.columns, Math.floor(cell / PATH.columns)];
    return { x: ((column + 0.5) / PATH.columns) * LENGTH, y: ((row + 0.5) / PATH.rows) * WIDTH };
  };
  const now = place(step);
  if (!now) return null;
  // Another PC may have an older version, which does not tell all of this.
  const [height, climb, boost = -1] = [heights?.[step], climbs?.[step], boosts?.[step]];
  const more = {
    ...(height === undefined ? {} : { height: (height * METRE) / 10 }),
    ...(climb === undefined ? {} : { climb: climb * METRE }),
    ...(boost < 0 ? {} : { boost: (boost / 100) * FULL_TANK }),
  };
  if (speeds) return { ...now, speed: [(speeds[step * 2] ?? 0) * METRE, (speeds[step * 2 + 1] ?? 0) * METRE], ...more };
  const before = place(step - BEFORE) ?? now;
  const speed = ([now.x - before.x, now.y - before.y] as const).map((way) => (way * PATH.perSecond) / BEFORE);
  const [alongX = 0, alongY = 0] = speed;
  // Faster than any car: it was put somewhere else, for a kick-off or after a demolition.
  return { ...now, speed: Math.hypot(alongX, alongY) > FASTEST * 1.2 ? [0, 0] : [alongX, alongY] };
}

/** Who held the field at a step. A player who was just demolished has no car. */
export function groundAt(presence: Presence[], step: number, model: Model): Ground | null {
  const cars = (number: number | null) =>
    presence.flatMap((one) => (one.team === number ? (carOf(one, step) ?? []) : []));
  return ground(cars(0), cars(1), cars(null)[0] ?? null, model);
}
