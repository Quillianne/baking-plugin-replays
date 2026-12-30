/** Puts together what happened in the same attack, so that one goes to it once. */

import type { Happening, Moment } from "./contract.ts";

/** In seconds, from one event to the next. */
const SAME_ATTACK = 3;
/** A long siege is told in several times. */
const LONGEST = 8;
/** The game tells a crossbar a little before or after the goal it led to. */
const SAME_TIME = 0.5;

/** The most telling is the one whose player and place count. */
const RANKS: Record<Happening["kind"], number> = {
  goal: 4,
  save: 3,
  crossbar: 2,
  shot: 1,
  highlight: 0,
  demolition: 0,
};

/** An event of a moment, with the others around it. */
export interface Told extends Moment {
  event: Happening;
  before: Happening[];
  after: Happening[];
}

/** `events` are in the order of time. */
export function moments(events: Happening[]): Told[] {
  const groups: Happening[][] = [];
  // Each demolition stays apart, and does not cut an attack either.
  let attack: Happening[] | null = null;
  for (const event of events) {
    if (event.kind === "demolition") {
      groups.push([event]);
    } else if (attack && belongs(attack, event)) {
      attack.push(event);
    } else {
      attack = [event];
      groups.push(attack);
    }
  }
  return groups.map(tell).sort((a, b) => a.event.seconds - b.event.seconds);
}

function belongs(attack: Happening[], event: Happening): boolean {
  const first = attack[0] ?? event;
  const last = attack.at(-1) ?? event;
  if (rounded(event.seconds - last.seconds) > SAME_ATTACK) return false;
  if (rounded(event.seconds - first.seconds) > LONGEST) return false;
  const goal = attack.find(({ kind }) => kind === "goal");
  if (goal && (event.kind === "goal" || event.seconds - goal.seconds > SAME_TIME)) return false;
  const team = attack.map(attacker).find((team) => team !== null) ?? null;
  const other = attacker(event);
  return team === null || other === null || team === other;
}

/** The team that was attacking, or `null` when nothing tells. */
function attacker({ kind, team, spot }: Happening): number | null {
  const opposite = (team: number | null) => (team === 0 ? 1 : team === 1 ? 0 : null);
  switch (kind) {
    case "goal":
    case "shot":
      return team;
    case "save":
      return opposite(team);
    case "crossbar":
      // A defender can hit their own.
      return spot ? opposite(spot.net) : team;
    default:
      return null;
  }
}

function tell(events: Happening[]): Told {
  const first = events[0] as Happening;
  // The last of two saves is the one that ended the attack.
  const event = events.reduce((best, next) => (RANKS[next.kind] >= RANKS[best.kind] ? next : best));
  const others = events.filter((other) => other !== event);
  const until = event.seconds + (event.kind === "goal" ? SAME_TIME : 0);
  const isBefore = ({ seconds }: Happening) => seconds <= until;
  const before = others.filter(isBefore);
  const after = others.filter((other) => !isBefore(other));
  return {
    id: first.id,
    start: first.seconds,
    main: event.id,
    events: [...before, event, ...after].map(({ id }) => id),
    event,
    before,
    after,
  };
}

/** For the contract, which has the events beside. */
export function plain(events: Happening[]): Moment[] {
  return moments(events).map(({ id, start, main, events }) => ({ id, start, main, events }));
}

const rounded = (seconds: number) => Math.round(seconds * 100) / 100;
