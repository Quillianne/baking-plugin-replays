import assert from "node:assert/strict";
import { test } from "node:test";
import { climbing, reach, travel, type Car } from "../src/reach.ts";

/** In the middle of the field, on its wheels. */
const car = (more: Partial<Car> = {}): Car => ({ x: 6_000, y: 4_096, speed: [0, 0], height: 17, climb: 0, boost: 0, ...more });
const near = (value: number, expected: number, within = 0.01) =>
  assert.ok(Math.abs(value - expected) <= within, `${value} is not ${expected}`);

test("boost makes a car faster, until its tank is empty", () => {
  const times = [0, 0.3, 1, 3].map((boost) => travel(5_000, 0, boost));
  assert.deepEqual(times, times.toSorted((a, b) => b - a));
  assert.ok((times[0] ?? 0) > (times[3] ?? 0) + 0.5);
  // Nothing changes close to it, or for a car that is already fast.
  near(travel(100, 2_300, 0), travel(100, 2_300, 3));
  // Without boost, up to 2000 over 1818 units, then at that speed.
  near(travel(3_818, 0, 0), 2_000 / 1_100 + 1);
});

test("a high ball takes longer, and more without boost", () => {
  assert.equal(climbing(0, 3), 0);
  assert.ok(climbing(50, 0) < climbing(300, 0));
  assert.ok(climbing(1_200, 0) > climbing(1_200, 3));
  assert.ok(reach(car({ boost: 3 }), 6_300, 4_096, 1_500) > reach(car({ boost: 3 }), 6_300, 4_096, 92));
});

test("a car in the air reaches a high ball, and has to land for a low one", () => {
  const flying = car({ height: 900, climb: 200, boost: 1 });
  assert.ok(reach(flying, 6_300, 4_096, 1_100) < reach(car({ boost: 1 }), 6_300, 4_096, 1_100));
  assert.ok(reach(flying, 6_300, 4_096, 92) > reach(car({ boost: 1 }), 6_300, 4_096, 92));
});

test("a car on a wall does not have to land", () => {
  const speed: Car["speed"] = [1_500, 0];
  const onWall = reach(car({ y: 20, height: 800, speed }), 7_000, 100, 800);
  assert.ok(onWall < reach(car({ y: 20, speed }), 7_000, 100, 800));
});

test("goes as if the tank was full when nobody knows", () => {
  const { x, y, speed } = car();
  assert.equal(reach({ x, y, speed }, 9_000, 4_096, 0), reach(car({ boost: Infinity }), 9_000, 4_096, 0));
});
