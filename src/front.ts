/** The front between both teams: how far up the field each one holds. */

import { PATH, type Presence } from "./contract.ts";

/** For each row of the field, from top to bottom, how far from the blue end the front is. */
export type Front = number[];
/** Where someone is, in cells of a path. */
export type Place = [column: number, row: number];

/** The front is only worked out at some rows. It is smooth in between. */
export const ROWS = 55;
const rowAt = (index: number) => (index / (ROWS - 1)) * (PATH.rows - 1);

/** How far to their sides a player moves the front, in cells: about 13 metres. */
const REACH = 17;
/** They hold the ground a little ahead of them. */
const AHEAD = 4;
/** How much the front resists. It leaves two opponents who went past each other in the middle. */
const RESISTS = 0.15;
const ROUNDS = 30;
/** The goal lines, and what the corners cut, as in the drawing of the page. */
const LINE = 11.75;
const CORNER = { length: 15.4, width: 15.1 };

const near = Array.from({ length: PATH.rows }, (_, far) => Math.exp(-(far ** 2) / (2 * REACH ** 2)));

/**
 * Halfway between both teams, the front is a thread that each player pushes towards the
 * other net, until they are behind it. Opponents push it back.
 */
export function front(blue: Place[], orange: Place[]): Front | null {
  if (blue.length + orange.length === 0) return null;
  // A team without any car left only has its net.
  const mean = (team: Place[], net: number) =>
    team.length ? team.reduce((sum, [column]) => sum + column, 0) / team.length : net;
  const middle = (mean(blue, LINE) + mean(orange, PATH.columns - LINE)) / 2;
  const players = [
    ...blue.map(([column, row]) => ({ row, way: 1, wanted: column + AHEAD - middle, push: 0 })),
    ...orange.map(([column, row]) => ({ row, way: -1, wanted: column - AHEAD - middle, push: 0 })),
  ];
  const moved = (row: number) =>
    players.reduce((sum, player) => sum + player.push * (near[Math.round(Math.abs(player.row - row))] ?? 0), 0);
  for (let round = 0; round < ROUNDS; round++) {
    for (const player of players) {
      const others = moved(player.row) - player.push;
      const push = (player.wanted - others) / (1 + RESISTS);
      // Nobody pulls it back towards their own net.
      player.push = push * player.way > 0 ? push : 0;
    }
  }
  return Array.from({ length: ROWS }, (_, index) => {
    const row = rowAt(index);
    const [start, end] = edges(row);
    return Math.min(Math.max(middle + moved(row), start), end);
  });
}

/** Where the field starts and ends on a row, without the nets. */
function edges(row: number): [number, number] {
  const wall = Math.min(row, PATH.rows - 1 - row);
  const start = LINE + CORNER.length * Math.max(0, 1 - wall / CORNER.width);
  return [start, PATH.columns - start];
}

/** The front at each step of the paths, or `null` when the ball was not in play. */
export function fronts(presence: Presence[]): (Front | null)[] {
  const ball = presence.find(({ team, player }) => team === null && player === "")?.path;
  const length = Math.max(0, ...presence.map(({ path }) => path?.length ?? 0));
  return Array.from({ length }, (_, step) => {
    if (ball && (ball[step] ?? -1) < 0) return null;
    return front(placesOf(presence, 0, step), placesOf(presence, 1, step));
  });
}

/** Where the players of a team are at a step, or the ball for no team. */
export function placesOf(presence: Presence[], team: number | null, step: number): Place[] {
  return presence.flatMap((one) => {
    const cell = one.team === team ? (one.path?.[step] ?? -1) : -1;
    return cell < 0 ? [] : [[cell % PATH.columns, Math.floor(cell / PATH.columns)] satisfies Place];
  });
}

/** Rows on each side that even out a front made of many. */
const EVEN = 5;

/** The front was further than this one during that part of the time, on each row. */
export function furtherFor(all: Front[], part: number): Front {
  const rows = Array.from({ length: all.length ? ROWS : 0 }, (_, index) => {
    const sorted = Float64Array.from(all, (one) => one[index] ?? 0).sort();
    return sorted[Math.round((1 - part) * (sorted.length - 1))] ?? 0;
  });
  if (all.length < 2) return rows;
  return rows.map((_, index) => {
    const around = rows.slice(Math.max(index - EVEN, 0), index + EVEN + 1);
    return around.reduce((sum, column) => sum + column, 0) / around.length;
  });
}

/** The part of the field that blue holds, on average. */
export function held(all: Front[]): number {
  let [blue, whole] = [0, 0];
  for (let index = 0; index < ROWS; index++) {
    const [start, end] = edges(rowAt(index));
    whole += (end - start) * all.length;
    for (const one of all) blue += (one[index] ?? start) - start;
  }
  return whole ? blue / whole : 0.5;
}
