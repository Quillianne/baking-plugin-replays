/**
 * The front between both teams: each place goes to the team that can be there first, and
 * the ones that everybody is far from to the team that defends that side.
 *
 * Football calls this pitch control, and goes by the time that each player needs to
 * arrive. See https://www.sfu.ca/~tswartz/papers/pitch_control.pdf. The numbers of the
 * cars are those of https://www.smish.dev/rocket_league/ground_control and
 * https://rlgym.org/Cheatsheets/game_values.
 */

import { FIELD, PATH, type Presence } from "./contract.ts";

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

export const ROWS = 55;
const COLUMNS = 80;
/** In seconds. A lead much shorter than this hardly counts. */
const LEAD = 0.6;
/** In seconds. When nobody can be there by then, who is first says little. */
const SOON = 1.6;
/** What such a place counts, and how sharply it goes from one side to the other. */
const FAR = 0.5;
const SHARP = 0.1;
/** How much the front resists to a bend, and the most columns that it crosses from a row to the next. */
const STIFF = 0.3;
const STEEPEST = 14;
/** Rows on each side that round the front. */
const ROUND = 2;

/** One line only, so it leaves out the few places that a team holds behind the other. */
export function front(blue: Car[], orange: Car[]): Front | null {
  if (blue.length + orange.length === 0) return null;
  // Halfway between the teams. The one without a car only has its net.
  const mean = (team: Car[], net: number) =>
    team.length ? team.reduce((sum, { x }) => sum + x, 0) / team.length : net * LENGTH;
  const middle = (mean(blue, 0) + mean(orange, 1)) / 2 / LENGTH;
  const first = (team: Car[], x: number, y: number) => Math.min(...team.map((car) => arrival(car, x, y)));
  // For each row, what is on the wrong side of a front at each column.
  const wrong = Array.from({ length: ROWS }, (_, row) => {
    const y = ((row + 0.5) / ROWS) * WIDTH;
    const leads = Array.from({ length: COLUMNS }, (_, column) => {
      const x = ((column + 0.5) / COLUMNS) * LENGTH;
      const [ofBlue, ofOrange] = [first(blue, x, y), first(orange, x, y)];
      const matters = Math.exp(-((Math.min(ofBlue, ofOrange) / SOON) ** 2));
      const far = FAR * Math.tanh((middle - x / LENGTH) / SHARP);
      return matters * Math.tanh((ofOrange - ofBlue) / LEAD) + (1 - matters) * far;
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
      for (let other = Math.max(column - STEEPEST, 0); other <= Math.min(column + STEEPEST, COLUMNS); other++) {
        const next = (least[other] ?? 0) + STIFF * (other - column) ** 2;
        if (next < price) [best, price] = [other, next];
      }
      return best;
    });
    least = row.map((cost, column) => cost + (least[from[column] ?? 0] ?? 0) + STIFF * ((from[column] ?? 0) - column) ** 2);
    steps.push(from);
  }
  const line = [least.indexOf(Math.min(...least))];
  for (const from of steps.toReversed()) line.unshift(from[line[0] ?? 0] ?? 0);
  return line.map((_, row) => {
    const around = line.slice(Math.max(row - ROUND, 0), row + ROUND + 1);
    const column = around.reduce((sum, one) => sum + one, 0) / around.length;
    const [start, end] = edges(row);
    return Math.min(Math.max(column / COLUMNS, start), end);
  });
}

/** The goal line, and what the corners cut, as in the drawing of the page. */
const LINE = 0.0733;
const CORNER = { length: 0.0958, width: 0.14 };

/** Where the field starts and ends on a row, without the nets. */
function edges(row: number): [number, number] {
  const wall = (Math.min(row, ROWS - 1 - row) + 0.5) / ROWS;
  const start = LINE + CORNER.length * Math.max(0, 1 - wall / CORNER.width);
  return [start, 1 - start];
}

/** The part of the field that blue holds. */
export function held(line: Front): number {
  let [blue, whole] = [0, 0];
  for (const [row, column] of line.entries()) {
    const [start, end] = edges(row);
    blue += column - start;
    whole += end - start;
  }
  return blue / whole;
}

/** In steps of a path, to know the speed of a car. */
const BEFORE = 2;

/** The car of a player at a step, or the ball. `null` when it is not on the field. */
export function carOf({ path }: Presence, step: number): Car | null {
  const place = (at: number) => {
    const cell = path?.[at] ?? -1;
    if (cell < 0) return null;
    const [column, row] = [cell % PATH.columns, Math.floor(cell / PATH.columns)];
    return { x: ((column + 0.5) / PATH.columns) * LENGTH, y: ((row + 0.5) / PATH.rows) * WIDTH };
  };
  const now = place(step);
  if (!now) return null;
  const before = place(step - BEFORE) ?? now;
  const speed = ([now.x - before.x, now.y - before.y] as const).map((way) => (way * PATH.perSecond) / BEFORE);
  const [alongX = 0, alongY = 0] = speed;
  // Faster than any car: it was put somewhere else, for a kick-off or after a demolition.
  return { ...now, speed: Math.hypot(alongX, alongY) > FASTEST * 1.2 ? [0, 0] : [alongX, alongY] };
}

/** Where the front was at a step. A player who was just demolished has no car. */
export function frontAt(presence: Presence[], step: number): Front | null {
  const team = (number: number) =>
    presence.flatMap((one) => (one.team === number ? (carOf(one, step) ?? []) : []));
  return front(team(0), team(1));
}
