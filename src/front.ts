/**
 * The front between both teams: each place goes to the team that is the most likely to
 * get a ball there, and the ones that everybody is far from to the team that defends that side.
 *
 * Football calls this pitch control. The full model is the one of William Spearman, as in
 * https://github.com/Friends-of-Tracking-Data-FoTD/LaurieOnTracking, with cars instead of
 * people. The light one only goes by the time that each car needs to arrive. See
 * https://www.sfu.ca/~tswartz/papers/pitch_control.pdf. The numbers of the cars are those of
 * https://www.smish.dev/rocket_league/ground_control and https://rlgym.org/Cheatsheets/game_values.
 */

import { FIELD, METRE, PATH, type Presence } from "./contract.ts";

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

/** Seen from above, in the unit of the game, on a field that lies on its side. */
export interface Car {
  x: number;
  y: number;
  /** For each second. */
  speed: [x: number, y: number];
}

const LENGTH = FIELD.length;
const WIDTH = FIELD.width;
/** With boost, which most players have or find on their way. */
const FASTEST = 2_300;
/** Of the throttle for a car that starts. */
const PUSH = 1_600;
/** In seconds for each radian, to face the place. */
const TURN = 0.3;

/** In seconds, over flat ground. */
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
 * that is there takes the ball. Both are those of football: on real replays, nothing
 * else told the next touch clearly better.
 */
const SPREAD = 0.45;
const TAKES = 4.3;
/** Of the ball on its way to a place, on average. */
const BALL_SPEED = 1_500;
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
  // For each row, what is on the wrong side of a front at each column.
  const wrong = Array.from({ length: rows }, (_, row) => {
    const y = ((row + 0.5) / rows) * WIDTH;
    const leads = Array.from({ length: columns }, (_, column) => {
      const x = ((column + 0.5) / columns) * LENGTH;
      const [ofBlue, ofOrange] = [blue, orange].map((team) => team.map((car) => arrival(car, x, y))) as [number[], number[]];
      const [first, second] = [Math.min(...ofBlue), Math.min(...ofOrange)];
      const lead = model === "light"
        ? Math.tanh((second - first) / LEAD)
        : 2 * chance(ofBlue, ofOrange, ball ? Math.hypot(ball.x - x, ball.y - y) / BALL_SPEED : 0) - 1;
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

/** In steps of a path, to know the speed of a car. */
const BEFORE = 2;

/** The car of a player at a step, or the ball. `null` when it is not on the field. */
export function carOf({ path, speeds }: Presence, step: number): Car | null {
  const place = (at: number) => {
    const cell = path?.[at] ?? -1;
    if (cell < 0) return null;
    const [column, row] = [cell % PATH.columns, Math.floor(cell / PATH.columns)];
    return { x: ((column + 0.5) / PATH.columns) * LENGTH, y: ((row + 0.5) / PATH.rows) * WIDTH };
  };
  const now = place(step);
  if (!now) return null;
  if (speeds) return { ...now, speed: [(speeds[step * 2] ?? 0) * METRE, (speeds[step * 2 + 1] ?? 0) * METRE] };
  // Another PC may have an older version, which does not tell the speeds.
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
