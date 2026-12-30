/** What the page lists and puts on the timeline: the moments of the match, and what happens between. */

import type { Analysis, Happening, Kind, Play, Tag } from "../contract.ts";
import { moments } from "../moments.ts";
import { text } from "./text.ts";

export type ItemKind = Kind | Play["kind"];
export const EVENT_KINDS: Kind[] = ["goal", "save", "shot", "crossbar", "demolition", "highlight"];
export const PLAY_KINDS: Play["kind"][] = ["kickoff", "duel", "pass"];
const PLAYS = new Set<string>(PLAY_KINDS);

export interface Item {
  kind: ItemKind;
  /** The one of its main event, or of the play. */
  id: number;
  /** Of all its events. */
  ids: number[];
  seconds: number;
  /** When its first event happened. */
  start: number;
  player: string | null;
  team: number | null;
  name: string;
  tags: Tag[];
  epic: boolean;
  /** Each has its own place in the nets. */
  events: Happening[];
}

export const isPlay = (kind: ItemKind) => PLAYS.has(kind);

/** In the order of time. `player` keeps only what they took part in. */
export function items(
  { events, plays = [] }: Pick<Analysis, "events" | "plays">,
  hidden: ReadonlySet<ItemKind>,
  player = "",
): Item[] {
  const isTheirs = (one: { player: string | null; other: string | null }) =>
    player === "" || one.player === player || one.other === player;
  const told = moments(events.filter(({ kind }) => !hidden.has(kind))).flatMap((moment): Item[] => {
    const { event, before, after, start } = moment;
    const all = [...before, event, ...after];
    if (!all.some(isTheirs)) return [];
    return [{
      ...event,
      ids: moment.events,
      start,
      name: text.tellMoment(moment),
      tags: event.tags ?? [],
      events: all,
    }];
  });
  const between = plays
    .filter((play) => !hidden.has(play.kind) && isTheirs(play))
    .map((play): Item => ({
      ...play,
      ids: [play.id],
      start: play.seconds,
      name: text.tellPlay(play),
      tags: [],
      epic: false,
      events: [],
    }));
  return [...told, ...between].sort((a, b) => a.seconds - b.seconds);
}

/** The goals with the score they made, and what else stands out. */
export function highlights(analysis: Pick<Analysis, "events">): (Item & { score: string })[] {
  const score: [number, number] = [0, 0];
  const main = new Set<ItemKind>(["goal", "save"]);
  const hidden = new Set<ItemKind>(EVENT_KINDS.filter((kind) => !main.has(kind)));
  return items(analysis, hidden).flatMap((item) => {
    if (item.kind !== "goal") return item.epic ? [{ ...item, score: "" }] : [];
    if (item.team === 0 || item.team === 1) score[item.team] += 1;
    return [{ ...item, score: score.join(" - ") }];
  });
}
