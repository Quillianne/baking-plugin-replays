/** The types of `contracts/replays.json`. */

export const CONTRACT = "baking.replays@1";
/** How BakingCore calls the game of this PC. */
export const THIS_PC = "local";

export type Kind = "goal" | "save" | "shot" | "crossbar" | "demolition" | "highlight";

/** Where the ball met a goal, as someone on the field sees it. */
export interface Spot {
  /** The net of the blue team is 0, the one of the orange team is 1. */
  net: 0 | 1;
  /** From 0 on the left post to 1 on the right one. A little more on both sides. */
  x: number;
  /** From 0 on the ground to 1 under the crossbar. */
  y: number;
  /** The ball was going there, and somebody stopped it before. */
  expected: boolean;
}

export interface Happening {
  id: number;
  kind: Kind;
  /** Since the start, as on the bar of a replay. */
  seconds: number;
  player: string | null;
  team: number | null;
  /** Who passed for a goal, who shot for a save, who was demolished. */
  other: string | null;
  /** A save that the game calls epic. */
  epic: boolean;
  spot: Spot | null;
}

export interface Result {
  name: string;
  team: number | null;
  bot: boolean;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
}

/** A touch of the ball: along the length of the field, across it, and the team. */
export type Touch = [number, number, number | null];

/** How long someone or something stayed in each cell, row by row, from 0 to 99. */
export interface Presence {
  /** Empty for the ball and for a whole team. */
  player: string;
  /** `null` for the ball. */
  team: number | null;
  cells: number[];
}

/** A match told from its replay, or from what was seen live. */
export interface Analysis {
  title: string | null;
  map: string | null;
  score: [number, number];
  /** Its length, or `null` when nobody knows it. */
  seconds: number | null;
  /** Turns the frames of the game into seconds. `null` when there are none. */
  framesPerSecond: number | null;
  events: Happening[];
  players: Result[];
  /** Empty for a replay, which has the presence instead. */
  touches: Touch[];
  presence: Presence[];
  /** The whole file was read, and not only what it says at its start. */
  complete: boolean;
}

export interface ReplayInfo {
  /** Of the file, without its extension. This is also its name in the game. */
  name: string;
  title: string | null;
  savedAt: number;
  map: string | null;
  score: [number, number] | null;
}

/** What is known of a match, to find its replay. */
export interface Clues {
  /** Tells this match from the others. */
  key: string;
  /** The identifier that the game gave it. */
  guid: string | null;
  startedAt: number;
  endedAt: number;
  score: { blue: number; orange: number };
  /** It was followed to its end, so the score is the last one. */
  finished: boolean;
  players: { id: string | null; name: string; team: number | null }[];
}

export interface Found {
  /** `found`, or `unsure` when only the user can tell, or `none`. */
  status: "found" | "unsure" | "none";
  /** The best first. */
  replays: ReplayInfo[];
}

/** Why the replays of another PC cannot be read, and what the user may do. */
export type Problem =
  /** It does not take the commands of this PC. */
  | "commands"
  /** It is not connected. */
  | "offline"
  /** It lacks this plugin, or has an old one: `propose` it. */
  | "missing"
  /** Its user did not allow this PC to use it: `propose` it too. */
  | "refused";

export type Answer<T> = { value: T; problem: null } | { value: null; problem: Problem };

/** What the Analysis page shows. */
export interface Shown {
  /** The PC of the replay or of the match. */
  source: string;
  /** Empty for this PC. */
  pc: string;
  kind: "live" | "replay" | "match" | "nothing";
  /** Of the replay. */
  name: string | null;
  /** Chosen by the user, rather than what the game shows. */
  chosen: boolean;
  /** This replay is open in the game, which `go` moves. */
  inGame: boolean;
  problem: Problem | "unreadable" | null;
  /** The other PC was asked, and its user has not answered yet. */
  asked: boolean;
  loading: boolean;
  analysis: Analysis | null;
}

/** A bar that a plugin puts at the top of the Analysis page. */
export interface Toolbar {
  id: string;
  title: string | { en: string; [language: string]: string };
  /** Path of a JavaScript module in the `web` folder of the plugin. */
  module: string;
}

export interface Inputs {
  list: { source?: string };
  read: { source?: string; name: string };
  find: { source?: string; match: Clues };
  answer: { key: string; name: string; yes: boolean };
  propose: { source: string };
  open: { source?: string; name: string; evenPlaying?: boolean };
  go: { seconds: number };
  pressKey: { key: string };
  show: { source?: string; name?: string; analysis?: Analysis; open?: boolean };
  seen: { source?: string; key: string };
  follow: null;
}

/** The field and the nets, in the unit of the game. */
export const FIELD = { length: 12_000, width: 8_192, goalLine: 5_120 };
export const GOAL = { half: 892.755, height: 642.775 };
export const GRID = { columns: 40, rows: 27 };
