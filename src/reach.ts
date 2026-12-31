/**
 * When a car can touch a ball at a place, with the boost that it has and up in the air.
 *
 * Its jumps are those of https://github.com/ZealanL/RocketSim. The numbers that say `fitted` are those that
 * told the best who made the next touch on real replays: see `docs/models.md`.
 */

import { FIELD } from "./contract.ts";

/** Seen from above, in the unit of the game, on a field that lies on its side. */
export interface Car {
  x: number;
  y: number;
  /** For each second. */
  speed: [x: number, y: number];
  /** Above the ground, when it is known. */
  height?: number;
  /** How fast it goes up, for each second. */
  climb?: number;
  /** The seconds of boost in its tank. It has all that it wants when nobody knows. */
  boost?: number;
}

/** With boost, then how fast it gets there. Fitted. */
const FASTEST = 2_300;
const PUSH = 2_800;
/** The same once the tank is empty. With its dodges, it goes faster than its engine alone. Fitted. */
const FASTEST_EMPTY = 2_000;
const PUSH_EMPTY = 1_100;
/** In seconds for each radian, to face the place. Fitted. */
const TURN = 0.25;

const GRAVITY = 650;
/** How high its middle is on its wheels. */
const REST = 17;
/** A ball no higher than that is touched without a jump. Fitted. */
const LOW = 80;
/** A jump, for as long as the button helps: how fast it starts, how it goes on, and how high it gets. */
const JUMP = { speed: 292, push: 808, height: 75, seconds: 0.2 };
/** How fast it goes up just after a second jump. */
const SECOND_JUMP = 745;
/** How fast its boost lifts it, gravity included, and the seconds lost by a tank too empty for that. Fitted. */
const LIFT = 550;
const TOO_EMPTY = 0.5;
/** The part of its climb that is not already done on the way. Fitted. */
const CLIMBING = 0.6;
/** Higher than that, it flies. */
const FLIES = 60;
/** How far it touches the ball from, in the air. */
const ARM = 130;
/** The boost that it takes to go up from where it flies, in seconds. */
const LEAST = 0.15;
/** How close to a wall a car drives on it, and a ball is reached from it. */
const ON_WALL = 150;
const BY_WALL = 350;

/** The seconds to go this far with a push up to a speed, or how far is left when `seconds` end. */
function phase(distance: number, start: number, push: number, fastest: number, seconds: number) {
  const pushing = Math.min(Math.max(fastest - start, 0) / push, seconds);
  const pushed = start * pushing + (push * pushing ** 2) / 2;
  if (distance <= pushed) return { time: (Math.sqrt(start ** 2 + 2 * push * distance) - start) / push, left: 0, speed: start };
  const speed = start + push * pushing;
  const [rest, left] = [seconds - pushing, distance - pushed];
  if (speed > 0 && left <= speed * rest) return { time: pushing + left / speed, left: 0, speed };
  return { time: seconds, left: left - (rest > 0 ? speed * rest : 0), speed };
}

/** In seconds, straight ahead: with boost while there is some, then without. */
export function travel(distance: number, start: number, boost: number): number {
  const { time, left, speed } = phase(distance, start, PUSH, FASTEST, boost);
  return left > 0 ? time + phase(left, speed, PUSH_EMPTY, FASTEST_EMPTY, Infinity).time : time;
}

/** In seconds, from the ground: two jumps, then boost. */
export function climbing(height: number, boost: number): number {
  if (height <= 0) return 0;
  if (height < JUMP.height) return (Math.sqrt(JUMP.speed ** 2 + 2 * JUMP.push * height) - JUMP.speed) / JUMP.push;
  const more = height - JUMP.height;
  const isFree = more <= SECOND_JUMP ** 2 / (2 * GRAVITY);
  const free = isFree ? (SECOND_JUMP - Math.sqrt(SECOND_JUMP ** 2 - 2 * GRAVITY * more)) / GRAVITY : Infinity;
  const lifted = (Math.sqrt(SECOND_JUMP ** 2 + 2 * LIFT * more) - SECOND_JUMP) / LIFT;
  if (lifted <= boost) return JUMP.seconds + Math.min(lifted, free);
  return JUMP.seconds + (isFree ? free : SECOND_JUMP / GRAVITY + TOO_EMPTY);
}

/** How far a place of the field is from the closest wall. */
const toWall = (x: number, y: number) => Math.min(x - (FIELD.length / 2 - FIELD.goalLine), FIELD.length / 2 + FIELD.goalLine - x, y, FIELD.width - y);

/** In seconds, to a ball which is `up` above a place. */
export function reach({ x, y, speed, height = REST, climb = 0, boost = Infinity }: Car, toX: number, toY: number, up: number): number {
  // Not `hypot`, which is slow, as this is done for each place of the field.
  const distance = Math.sqrt((toX - x) ** 2 + (toY - y) ** 2);
  const along = (speed[0] * (toX - x) + speed[1] * (toY - y)) / Math.max(distance, 1);
  const total = Math.sqrt(speed[0] ** 2 + speed[1] ** 2);
  const angle = total > 1 ? Math.acos(Math.min(Math.max(along / total, -1), 1)) : 0;
  // Slow cars turn on the spot, or just reverse.
  const turning = TURN * angle * (total > 300 ? 1 : 0.5);
  const start = Math.min(Math.max(along, 0), FASTEST);
  const drive = (far: number) => turning + travel(far, start, boost);

  const onWall = height > 100 && toWall(x, y) < ON_WALL;
  const straight = drive(distance);
  const rising = climbing(up - LOW, boost) * CLIMBING;
  if (height <= FLIES || onWall) {
    const time = Math.max(straight, rising);
    // Up the wall, on its wheels.
    const byWall = up > LOW && toWall(toX, toY) < BY_WALL;
    return byWall ? Math.min(time, drive(distance + Math.abs(up - (onWall ? height : 0)))) : time;
  }
  // From where it flies, or once it is back on the ground.
  const falls = (far: number) => (climb + Math.sqrt(climb ** 2 + 2 * GRAVITY * Math.max(far, 0))) / GRAVITY;
  const landed = Math.max(falls(height - REST), 0) + rising;
  const [above, below] = [up - height - ARM, height - up - ARM];
  let there = below > 0 ? falls(below) : 0;
  if (above > 0) {
    const last = climb ** 2 + 2 * (boost > LEAST ? LIFT : -GRAVITY) * above;
    const both = climb + Math.sqrt(Math.max(last, 0));
    there = last >= 0 && both > 0 ? (2 * above) / both : Infinity;
  }
  return Math.max(straight, Math.min(there, landed));
}
