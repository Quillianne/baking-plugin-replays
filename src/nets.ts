/** Where the ball meets a net, seen by someone on the field who faces it. */

import { FIELD, GOAL, type Spot } from "./contract.ts";

export interface Place {
  x: number;
  y: number;
  z: number;
}

const GRAVITY = 650;
const BALL_RADIUS = 92;
const STEP = 1 / 60;
/** Long enough for a ball that rolls slowly from the middle. */
const LONGEST_FLIGHT = 4;
/** How much of its speed a bounce leaves to the ball. */
const BOUNCE = 0.6;
/** Past a post by this much, a guess is still taken for a ball on target. */
const TOLERANCE = 250;

export function netOf(y: number): 0 | 1 {
  return y > 0 ? 1 : 0;
}

/** The net that a team defends. */
export function ownNet(team: number | null): 0 | 1 | null {
  return team === 0 || team === 1 ? team : null;
}

/**
 * The sides change with the net, since one turns around to face the other. In the
 * game, somebody who looks at the orange net has the positive side on their left.
 */
export function spot(net: 0 | 1, { x, z }: Pick<Place, "x" | "z">, expected = false): Spot {
  const right = net === 1 ? -x : x;
  const across = (right / GOAL.half + 1) / 2;
  return { net, x: rounded(within(across, -0.1, 1.1)), y: rounded(within(z / GOAL.height, 0, 1.15)), expected };
}

/** Where a ball that nobody touches crosses the line of a net, if it does. */
export function aim(from: Place, speed: Place, net: 0 | 1): Spot | null {
  const side = net === 1 ? 1 : -1;
  const at = { ...from };
  const go = { ...speed };
  for (let time = 0; time < LONGEST_FLIGHT; time += STEP) {
    if (at.y * side >= FIELD.goalLine) {
      const wide = Math.abs(at.x) - GOAL.half;
      const high = at.z - GOAL.height;
      if (wide > TOLERANCE || high > TOLERANCE) return null;
      return spot(net, {
        x: within(at.x, BALL_RADIUS - GOAL.half, GOAL.half - BALL_RADIUS),
        z: within(at.z, BALL_RADIUS, GOAL.height - BALL_RADIUS),
      }, true);
    }
    go.z -= GRAVITY * STEP;
    at.x += go.x * STEP;
    at.y += go.y * STEP;
    at.z += go.z * STEP;
    if (at.z < BALL_RADIUS && go.z < 0) {
      at.z = BALL_RADIUS;
      go.z *= -BOUNCE;
    }
    const wall = FIELD.width / 2 - BALL_RADIUS;
    if (Math.abs(at.x) > wall && at.x * go.x > 0) go.x *= -BOUNCE;
  }
  return null;
}

/** How far this is from the posts and the crossbar, on the line of the net. */
export function fromFrame({ x, y, z }: Place): number {
  const depth = Math.abs(y) - FIELD.goalLine;
  const across = Math.abs(x);
  const post = Math.hypot(across - GOAL.half, Math.max(z - GOAL.height, 0));
  const bar = Math.hypot(z - GOAL.height, Math.max(across - GOAL.half, 0));
  return Math.hypot(depth, Math.min(post, bar));
}

export function within(value: number, least: number, most: number): number {
  return Math.min(Math.max(value, least), most);
}

const rounded = (value: number) => Math.round(value * 1000) / 1000;
