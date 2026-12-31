/** The field from above: who holds it, or where someone or the ball was. */

import { FIELD, PATH, type Analysis, type Presence } from "../contract.ts";
import { FOLLOW, carOf, groundAt, held, wayOf, type Car, type Front, type Ground, type Model } from "../front.ts";
import { WHOLE, colorOf, drawFront, drawHeat, drawSure, type Period } from "./map.ts";
import { create, find, teamColor, update } from "./page.ts";
import { nameOf } from "./sides.ts";
import { text } from "./text.ts";

const LAST_SECONDS = 30;
/** How far from a player a click still counts, in the unit of the drawing. */
const NEAR = 4;
/** In pixels. A press that goes further is not a click. */
const STILL = 10;
/** In letters, below a player. */
const LONGEST_NAME = 14;
const PERIODS = [["match", text.wholeMatch], ["until", text.untilCursor], ["last", text.lastSeconds]] as const;

/** The front goes this part of the way at each picture, rather than jump while the match goes on. */
const EASE = 0.25;
/** In steps. Further than that, the user went somewhere else. */
const FOLLOWS = PATH.perSecond;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");

/** What the field shows: the front, every touch of a live match, or one of the presences. */
const FRONT = "front";
const EVERY_TOUCH = "touches";
const keyOf = ({ player, team }: Pick<Presence, "player" | "team">) => `${team ?? "ball"}:${player}`;
const BALL = keyOf({ player: "", team: null });

interface Cursor {
  /** In seconds, or `null` when nothing was chosen. */
  position(): number | null;
  /** It moves right now. */
  isHeld(): boolean;
}

export function prepareField({ position, isHeld }: Cursor) {
  let view = FRONT;
  let when: (typeof PERIODS)[number][0] = "match";
  let analysis: Analysis | null = null;
  /** What the picture shows now. */
  let drawn = "";
  let presence: Presence[] | null = null;
  let presenceKey = "";
  let requested = false;
  let model: Model = "full";
  /** Whether the way of the ball and the speed of the players show. */
  let moves = false;
  /** Where the front is drawn, and the step of the one that it goes to. */
  let seen: Front | null = null;
  let last: number | null = null;
  let moving = 0;

  /** Goes to a front, at once unless it only follows the match. */
  function moveTo(ground: Ground | null, step: number, follows: boolean): void {
    const line = ground?.line ?? null;
    const pictures = ground?.sure ? drawSure(ground.sure) : null;
    follows &&= last !== null && Math.abs(step - last) <= FOLLOWS && !isCalm.matches;
    last = step;
    cancelAnimationFrame(moving);
    const move = () => {
      seen = follows && seen && line
        ? line.map((x, row) => {
            const from = seen?.[row] ?? x;
            return Math.abs(x - from) < 0.002 ? x : from + (x - from) * EASE;
          })
        : line;
      drawFront(find("heat"), seen, pictures);
      if (line && seen?.some((x, row) => x !== line[row])) moving = requestAnimationFrame(move);
    };
    move();
  }

  for (const field of document.querySelectorAll(".field")) field.setAttribute("aria-label", text.field);
  find("views").setAttribute("aria-label", text.whatToSee);
  find("periods").setAttribute("aria-label", text.mapTime);
  find("moves").title = text.showMovesNote;

  // Not a click: the browser gives none when the mark was made again before the button is
  // released, as it is while the match goes on.
  let pressed: { key: string; x: number; y: number } | null = null;
  find("touches").closest("svg")?.addEventListener("pointerdown", ({ target, button, isPrimary, clientX: x, clientY: y }) => {
    const mark = target instanceof Element ? target.closest<SVGElement>("[data-view]") : null;
    const key = mark?.dataset.view ?? nearest(x, y);
    pressed = key && button === 0 && isPrimary ? { key, x, y } : null;
  });
  addEventListener("pointercancel", () => (pressed = null));
  addEventListener("pointerup", ({ clientX, clientY }) => {
    if (pressed && Math.hypot(clientX - pressed.x, clientY - pressed.y) < STILL) {
      view = pressed.key;
      draw();
    }
    pressed = null;
  });

  /** The one that the user chose, when this match has it. */
  function current(all: Presence[], knowsPaths: boolean): string {
    if (all.length === 0) return ["0:", "1:"].includes(view) ? view : EVERY_TOUCH;
    if (view === FRONT ? knowsPaths : all.some((one) => keyOf(one) === view)) return view;
    return knowsPaths ? FRONT : BALL;
  }

  function choice(key: string, name: string, now: string, className = ""): HTMLElement {
    const button = create("button", className, name);
    button.title = name;
    button.setAttribute("aria-pressed", String(key === now));
    button.onclick = () => {
      view = key;
      draw();
      // It was made again.
      for (const other of find("part-field").querySelectorAll<HTMLElement>("button[data-view]")) {
        if (other.dataset.view === key) other.focus();
      }
    };
    button.dataset.view = key;
    return button;
  }

  function showChoices(all: Presence[], knowsPaths: boolean, now: string): void {
    const views: [string, string][] = all.length
      ? [...(knowsPaths ? [[FRONT, text.possessionOfField] as [string, string]] : []), [BALL, text.ball]]
      : [[EVERY_TOUCH, text.everyone]];
    update(find("views"), [views, now], () => views.map(([key, name]) => choice(key, name, now)));
    for (const team of [0, 1] as const) {
      const players = all.filter((one) => one.team === team && one.player !== "");
      update(find(`side-${team}`), [nameOf(team), players.map(keyOf), now], () => [
        choice(keyOf({ player: "", team }), nameOf(team), now, "whole"),
        ...players.map((one) => choice(keyOf(one), one.player, now)),
      ]);
    }
    update(find("periods"), when, () =>
      PERIODS.map(([key, name]) => {
        const button = create("button", "", name);
        button.setAttribute("aria-pressed", String(key === when));
        button.onclick = () => {
          when = key;
          draw();
          find("periods").querySelector<HTMLElement>("[aria-pressed=true]")?.focus();
        };
        return button;
      }),
    );
  }

  function draw(): void {
    if (!analysis) return;
    const { presence: all, touches } = analysis;
    const live = all.length === 0;
    const knowsPaths = all.some(({ team, path }) => team !== null && path);
    const now = current(all, knowsPaths);
    showChoices(all, knowsPaths, now);
    find("map-note").textContent = live ? text.mapLiveNote : now === FRONT ? text.frontNotes[model] : text.heatNote;
    find("heat").hidden = live;
    find("periods").hidden = now === FRONT || !knowsPaths;
    find("shares").hidden = now !== FRONT;
    find("moves").hidden = !knowsPaths;

    const step = Math.ceil((position() ?? 0) * PATH.perSecond);
    const period: Period = !knowsPaths || when === "match"
      ? WHOLE
      : [when === "last" ? Math.max(step - LAST_SECONDS * PATH.perSecond, 0) : 0, step];
    // The page is told of every change in the game, and this takes some time to draw.
    if (all !== presence) {
      presence = all;
      presenceKey = JSON.stringify(all);
    }
    const quick = isHeld() && when !== "match";
    const colors = ["--ground", "--blue", "--orange"].map(colorOf);
    const drawing = [now, ...(now === FRONT ? [model, step] : [...period, quick]), ...colors, presenceKey].join(" ");
    const of = all.find((one) => keyOf(one) === now);
    if (!live && drawing !== drawn) {
      if (now === FRONT) {
        const ground = groundAt(all, step, model);
        moveTo(ground, step, drawn.startsWith(`${FRONT} ${model} `) && drawn.endsWith(presenceKey));
        showShares(ground && held(ground.line));
      } else if (of) {
        cancelAnimationFrame(moving);
        drawHeat(find("heat"), { presence: all, of, period, quick, isShort: when === "last" });
      }
    }
    drawn = live ? "" : drawing;
    find("touches").replaceChildren(
      ...(live
        ? touches
            .filter(([, , team]) => now === EVERY_TOUCH || now === `${team}:`)
            .map(([x, y, team]) => dot(x * 120, y * 82, 0.9, teamColor(team)))
        : [...(moves ? [movesAt(all, step)] : []), ...playersAt(all, step, of)]),
    );
  }

  return {
    show(next: Analysis, fromReplay: boolean): void {
      analysis = next;
      // Only its start could be read.
      find("map-card").hidden = fromReplay && next.presence.length === 0 && next.touches.length === 0;
      draw();
    },
    use(next: Model): void {
      model = next;
      draw();
    },
    showMoves(next: boolean): void {
      moves = next;
      find("moves").setAttribute("aria-pressed", String(next));
      draw();
    },
    /** At most once for each picture on the screen. */
    request(): void {
      if (requested) return;
      requested = true;
      requestAnimationFrame(() => {
        requested = false;
        draw();
      });
    },
  };
}

/** The player or the ball at a point of the screen, or close to it. */
function nearest(clientX: number, clientY: number): string | undefined {
  const svg = find("touches").closest("svg");
  const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(svg?.getScreenCTM()?.inverse());
  let [key, least]: [string | undefined, number] = [undefined, NEAR];
  for (const mark of find("touches").querySelectorAll<SVGCircleElement>("circle[data-view]")) {
    const distance = Math.hypot(mark.cx.baseVal.value - x, mark.cy.baseVal.value - y);
    if (distance < least) [key, least] = [mark.dataset.view, distance];
  }
  return key;
}

function showShares(part: number | null): void {
  const blue = Math.round((part ?? 0.5) * 100);
  for (const [team, share] of [...find("shares").querySelectorAll<HTMLElement>("span")].entries()) {
    const value = team === 0 ? blue : 100 - blue;
    share.style.flex = `${value} 0 auto`;
    share.textContent = part === null ? "" : `${value} %`;
  }
}

function shape<Name extends "g" | "circle" | "text" | "polyline">(tag: Name, attributes: Record<string, string | number>) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** From a part of the field to its drawing. */
const inside = (part: number, size: number) => Math.min(Math.max(part * size, 2), size - 2);

/** `x` and `y` are those of the drawing. */
function dot(x: number, y: number, size: number, color: string): SVGElement {
  const circle = shape("circle", { cx: x, cy: y, r: size });
  circle.style.fill = color;
  return circle;
}

/** How much larger someone or the ball is at the ceiling than on the ground. */
const HIGHEST = 1.2;
const CEILING = 2_044;
const larger = ({ height = 0 }: Car) => 1 + HIGHEST * Math.min(Math.max(height / CEILING, 0), 1);

/** For how long the way of the ball is drawn, and the part of a second that an arrow of a player stands for. */
const WAY = 2;
const ARROW = 0.5;
/** Of the head of an arrow, and the shortest arrow. */
const HEAD = 1.3;
const SHORTEST = 1.5;

/** Where the ball goes in two seconds if nobody touches it, and how fast each player goes. */
function movesAt(all: Presence[], step: number): SVGElement {
  const group = shape("g", { class: "moves" });
  for (const one of all) {
    const car = carOf(one, step);
    if (!car) continue;
    const drawn = (x: number, y: number) => [(x / FIELD.length) * 120, (y / FIELD.width) * 82] as const;
    const line = (points: (readonly [number, number])[], className: string) =>
      group.append(shape("polyline", { class: className, points: points.map((at) => at.map((one) => one.toFixed(2)).join()).join(" ") }));
    if (one.team === null) {
      line(wayOf(car, Math.round(WAY / FOLLOW.seconds) + 1).map(({ x, y }) => drawn(x, y)), "way");
      continue;
    }
    // From its dot, which is kept inside the field.
    const [x, y] = [inside(car.x / FIELD.length, 120), inside(car.y / FIELD.width, 82)];
    const [alongX, alongY] = drawn(car.speed[0] * ARROW, car.speed[1] * ARROW);
    const length = Math.hypot(alongX, alongY);
    if (length < SHORTEST) continue;
    // It starts at the edge of the dot, so that even a slow one shows.
    const [wayX, wayY] = [alongX / length, alongY / length];
    const far = 1.7 * larger(car) + length;
    const end = [x + wayX * far, y + wayY * far] as const;
    const wing = (side: number) => [end[0] - (wayX + wayY * side * 0.7) * HEAD, end[1] - (wayY - wayX * side * 0.7) * HEAD] as const;
    line([[x, y], end], one.team === 0 ? "blue" : "orange");
    line([wing(1), end, wing(-1)], one.team === 0 ? "blue" : "orange");
  }
  return group;
}

/** Everyone at the cursor, with those that the user does not look at behind the others. */
function playersAt(all: Presence[], step: number, of: Presence | undefined): SVGElement[] {
  const isLooked = (one: Presence) =>
    !of || of.team === null || one.team === null || (one.team === of.team && (of.player === "" || one.player === of.player));
  const cars = new Map(all.flatMap((one) => {
    const car = carOf(one, step);
    // Whole, even along a wall.
    return car ? [[one, [inside(car.x / FIELD.length, 120), inside(car.y / FIELD.width, 82), larger(car)] as const]] : [];
  }));
  /** Under its dot, or above when it would hide someone just below. */
  const nameOf = (one: Presence, name: string, x: number, y: number, size: number) => {
    const more = (size - 1) * 1.7;
    const half = name.length * 0.7;
    const hides = [...cars].some(
      ([other, [otherX, otherY]]) => other !== one && Math.abs(otherX - x) < 7 && otherY >= y && otherY - y < 6,
    );
    const element = shape("text", {
      x: Math.min(Math.max(x, half), 120 - half),
      y: y > 76 || (hides && y > 6) ? y - 2.6 - more : y + 4.3 + more,
    });
    element.textContent = name;
    return element;
  };
  /** A click on it shows where they were. */
  const opens = (element: SVGElement, one: Presence) => {
    element.dataset.view = keyOf(one);
    return element;
  };
  const groups = [false, true].map((looked) => {
    const group = shape("g", { class: !looked ? "now others" : of && of.team !== null ? "now chosen" : "now" });
    const names: SVGElement[] = [];
    for (const one of all.filter((one) => isLooked(one) === looked)) {
      const place = cars.get(one);
      if (!place) continue;
      const [x, y, size] = place;
      if (one.team === null) continue;
      group.append(opens(dot(x, y, 1.7 * size, teamColor(one.team)), one));
      const short = one.player.length > LONGEST_NAME ? `${one.player.slice(0, LONGEST_NAME - 1)}…` : one.player;
      names.push(opens(nameOf(one, short, x, y, size), one));
    }
    // Above every dot.
    group.append(...names);
    return group;
  });
  // Above everyone, since it is often close to a player.
  const [ball, place] = [...cars].find(([one]) => one.team === null) ?? [];
  if (!ball || !place) return groups;
  const group = shape("g", { class: "now ball" });
  const [x, y, size] = place;
  group.append(opens(dot(x, y, 1.6 * size, "var(--text)"), ball), opens(dot(x, y, 0.5 * size, "var(--ground)"), ball));
  return [...groups, group];
}
