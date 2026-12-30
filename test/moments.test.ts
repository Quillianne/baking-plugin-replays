import assert from "node:assert/strict";
import { test } from "node:test";
import type { Happening, Kind } from "../src/contract.ts";
import { moments } from "../src/moments.ts";

type Short = [kind: Kind, seconds: number, team: number | null, net?: 0 | 1];
const grouped = (...events: Short[]) =>
  moments(
    events.map(([kind, seconds, team, net], id): Happening => ({
      id, kind, seconds, team, player: "Brioche", other: null, epic: false,
      spot: net === undefined ? null : { net, x: 0.5, y: 0.5, expected: false },
    })),
  );
/** The kinds before the main one, it, and those after. */
const told = (...events: Short[]) =>
  grouped(...events).map(({ start, event, before, after }) => [
    start, before.map(({ kind }) => kind), event.kind, after.map(({ kind }) => kind),
  ]);

test("tells a crossbar and its goal once, from the crossbar", () => {
  assert.deepEqual(told(["crossbar", 158.33, 0, 1], ["goal", 158.83, 0, 1]), [[158.33, ["crossbar"], "goal", []]]);
  // The game told one of them with the goal.
  const [both] = grouped(["crossbar", 200.4, 1, 0], ["goal", 200.93, 1, 0], ["crossbar", 201.1, 1, 0]);
  assert.deepEqual([both?.id, both?.main, both?.events], [0, 1, [0, 2, 1]]);
});

test("a save counts more than the crossbar and the shot around it", () => {
  assert.deepEqual(told(["shot", 24.73, 0], ["save", 27.73, 1, 1], ["crossbar", 29, 0, 1]), [
    [24.73, ["shot"], "save", ["crossbar"]],
  ]);
  // The last one ended the attack.
  assert.equal(grouped(["save", 10, 1], ["save", 12, 1])[0]?.main, 1);
});

test("keeps apart two goals, two attacks and what is too far", () => {
  const count = (...events: Short[]) => grouped(...events).length;
  assert.equal(count(["goal", 10, 0], ["goal", 10.3, 0]), 2);
  assert.equal(count(["goal", 10, 0], ["shot", 12, 0]), 2);
  assert.equal(count(["save", 10, 0], ["save", 12, 1]), 2);
  assert.equal(count(["save", 10, 0], ["goal", 12, 0]), 2);
  assert.equal(count(["shot", 10, 0], ["save", 13.1, 1]), 2);
  assert.equal(count(["save", 10, 1], ["save", 13, 1], ["save", 16, 1], ["save", 19, 1]), 2);
});

test("a defender can hit their own crossbar", () => {
  assert.equal(grouped(["crossbar", 10, 0, 0], ["goal", 11, 1, 0]).length, 1);
  assert.equal(grouped(["crossbar", 10, 0, 0], ["goal", 11, 0, 1]).length, 2);
});

test("a demolition stays apart without cutting the attack", () => {
  assert.deepEqual(told(["shot", 10, 0], ["demolition", 11, 1], ["goal", 12, 0]), [
    [11, [], "demolition", []],
    [10, ["shot"], "goal", []],
  ]);
});
