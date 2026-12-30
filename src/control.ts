/** Who controls the ball, from how close the players of each team are to it. */

import type { Control } from "./contract.ts";
import type { Decoded } from "./decode.ts";

/**
 * From the middle of the car to the middle of the ball, in the unit of the game: 100
 * is one metre. Between two touches by the same player, the ball stays closer than
 * `TAKES` about nine times out of ten, going by the replay of a professional match.
 */
const TAKES = 500;
const LEAVES = 650;
/** An opponent who is this many times further only follows. */
const FOLLOWS = 2;
/** In seconds. Anything shorter is someone who drives by. */
const SHORTEST = 0.3;

type Holder = keyof Control;

export function control(decoded: Decoded, framesPerSecond: number): Control | null {
  const { play } = decoded;
  const frames: Record<Holder, number> = { blue: 0, orange: 0, contested: 0, free: 0 };
  for (const [from, to] of play) {
    for (const [holder, length] of steady(holders(decoded, from, to), SHORTEST * framesPerSecond)) {
      frames[holder] += length;
    }
  }
  const total = frames.blue + frames.orange + frames.contested + frames.free;
  if (total === 0) return null;
  const part = (holder: Holder) => Math.round((frames[holder] / total) * 1000) / 1000;
  return { blue: part("blue"), orange: part("orange"), contested: part("contested"), free: part("free") };
}

/** For each frame. Someone who has the ball keeps it a little further. */
function holders({ ball, cars, players }: Decoded, from: number, to: number): Holder[] {
  const near: [boolean, boolean] = [false, false];
  return Array.from({ length: to - from }, (_, step) => {
    const at = from + step;
    const distances: [number, number] = [Infinity, Infinity];
    for (const [index, car] of cars.entries()) {
      const team = players[index]?.team;
      if (team !== 0 && team !== 1) continue;
      const distance = Math.hypot(
        (car[at * 3] ?? NaN) - (ball[at * 6] ?? NaN),
        (car[at * 3 + 1] ?? NaN) - (ball[at * 6 + 1] ?? NaN),
        (car[at * 3 + 2] ?? NaN) - (ball[at * 6 + 2] ?? NaN),
      );
      if (distance < distances[team]) distances[team] = distance;
    }
    const [blue, orange] = distances;
    near[0] = blue <= (near[0] ? LEAVES : TAKES);
    near[1] = orange <= (near[1] ? LEAVES : TAKES);
    if (near[0] && near[1]) {
      if (orange > blue * FOLLOWS) return "blue";
      return blue > orange * FOLLOWS ? "orange" : "contested";
    }
    return near[0] ? "blue" : near[1] ? "orange" : "free";
  });
}

/** What does not last goes to what came before it, or after it at the start. */
export function steady(holders: Holder[], shortest: number): [Holder, number][] {
  const runs: [Holder, number][] = [];
  for (const holder of holders) {
    const last = runs.at(-1);
    if (last?.[0] === holder) last[1]++;
    else runs.push([holder, 1]);
  }
  const kept: [Holder, number][] = [];
  let early = 0;
  for (const [holder, length] of runs) {
    const last = kept.at(-1);
    if (last && (last[0] === holder || length < shortest)) last[1] += length;
    else if (length < shortest) early += length;
    else {
      kept.push([holder, length + early]);
      early = 0;
    }
  }
  return kept.length ? kept : runs;
}
