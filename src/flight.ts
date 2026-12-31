/**
 * Where the ball goes when nobody touches it.
 *
 * How it flies and bounces is that of https://www.smish.dev/rocket_league/ball_simulation_1,
 * and the shape of the field that of https://github.com/ZealanL/RocketSim. Its spin when
 * it starts is left out: with it, the model of the field was not better on real replays.
 */

import { FIELD, GOAL } from "./contract.ts";

/** From the middle of the field: along it, across it, then up. */
export type Vector = [along: number, across: number, up: number];

const GRAVITY = 650;
/** The part of its speed that the air takes in a second. */
const DRAG = 0.0305;
const FASTEST = 6_000;
/** In radians per second. */
const FASTEST_SPIN = 6;
const RADIUS = 91.25;
/** How much of its speed a bounce leaves to the ball. */
const BOUNCE = 0.6;
const GRIP = 0.285;
/** How much a bounce makes it spin. */
const TWIST = 0.0003;
/** Of the floor and the ceiling with the walls. */
const CURVE = 256;
const CEILING = 2_044;
/** How far the walls of the corners are, and each part of the way to them. */
const CORNER = 8_064 * Math.SQRT1_2;
const HALF = Math.SQRT1_2;
const STEP = 1 / 60;

/** The sides that it can meet: which way they face, and how far they are from the middle. */
const FLOOR: Side = { faces: [0, 0, 1], far: 0 };
const ROOF: Side = { faces: [0, 0, -1], far: CEILING };
const ENDS: Side[] = [1, -1].map((way) => ({ faces: [way, 0, 0], far: FIELD.goalLine }));
const WALLS: Side[] = [
  ...[1, -1].map((way): Side => ({ faces: [0, way, 0], far: FIELD.width / 2 })),
  ...ENDS,
  ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([along = 0, across = 0]): Side => ({ faces: [along * HALF, across * HALF, 0], far: CORNER })),
];

interface Side {
  faces: Vector;
  far: number;
}

const dot = (one: Vector, other: Vector) => one[0] * other[0] + one[1] * other[1] + one[2] * other[2];
const cross = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [b * z - c * y, c * x - a * z, a * y - b * x];
/** `to`, and `part` of `by` more. */
const add = (to: Vector, by: Vector, part: number): Vector => [to[0] + by[0] * part, to[1] + by[1] * part, to[2] + by[2] * part];
const slowed = (one: Vector, most: number): Vector => {
  const part = Math.min(1, most / Math.max(Math.hypot(...one), 1e-9));
  return [one[0] * part, one[1] * part, one[2] * part];
};

/** Its place every `every` steps of 1/60 second, from now on. */
export function flight(from: Vector, speed: Vector, count: number, every: number): Vector[] {
  let [at, go, spin]: [Vector, Vector, Vector] = [from, speed, [0, 0, 0]];
  const places = [at];
  /** Puts it back on the field, `deep` further, and makes it bounce. */
  const meet = (faces: Vector, deep: number) => {
    at = add(at, faces, deep);
    const into = dot(go, faces);
    if (into >= 0) return;
    const along = add(go, faces, -into);
    // What rubs is its side, which also goes as it spins.
    const rubs = add(along, cross(faces, spin), RADIUS);
    const kept = -Math.min(1, (2 * -into) / Math.max(Math.hypot(...rubs), 1e-6)) * GRIP;
    const push: Vector = [rubs[0] * kept, rubs[1] * kept, rubs[2] * kept];
    go = add(add(along, push, 1), faces, -BOUNCE * into);
    spin = add(spin, cross(push, faces), TWIST * RADIUS);
  };
  for (let step = 1; step < count * every; step++) {
    go = slowed(add(add(go, go, -DRAG * STEP), [0, 0, -GRAVITY], STEP), FASTEST);
    spin = slowed(spin, FASTEST_SPIN);
    at = add(at, go, STEP);
    const inMouth = Math.abs(at[1]) < GOAL.half - RADIUS * 0.3 && at[2] < GOAL.height - RADIUS * 0.3;
    const sides = inMouth ? WALLS.filter((side) => !ENDS.includes(side)) : WALLS;
    const depth = ({ faces, far }: Side) => dot(at, faces) + far;
    // The floor and the ceiling curve up to the closest wall.
    const wall = sides.reduce((closest, side) => (depth(side) < depth(closest) ? side : closest));
    for (const { faces, far } of [FLOOR, ROOF]) {
      const [toWall, toSide] = [CURVE - depth(wall), CURVE - (dot(at, faces) + far)];
      const out = Math.hypot(toWall, toSide);
      const deep = out - (CURVE - RADIUS);
      if (toWall <= 0 || toSide <= 0 || deep <= 0) continue;
      meet([(wall.faces[0] * toWall) / out, (wall.faces[1] * toWall) / out, (faces[2] * toSide) / out], deep);
    }
    for (const side of [FLOOR, ROOF, ...sides]) {
      const deep = RADIUS - depth(side);
      if (deep > 0) meet(side.faces, deep);
    }
    if (step % every === 0) places.push(at);
  }
  return places;
}
