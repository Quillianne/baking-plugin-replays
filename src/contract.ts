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
  /** How a goal came, once it is worked out. */
  tags?: Tag[];
}

/** `pressure`: after a long time in that half. `highBall`: far above the ground. */
export type Tag = "kickoff" | "counterAttack" | "pressure" | "pass" | "highBall" | "longDistance" | "emptyNet";

/** What happens between the events, only told from a whole replay. */
export interface Play {
  /** Not one of those of the events. */
  id: number;
  kind: "kickoff" | "duel" | "pass";
  seconds: number;
  /** The first at the ball for a kick-off, who won a duel, or who made a pass. */
  player: string | null;
  /** That got the ball, or `null` when nobody won. */
  team: number | null;
  /** The opponent of a duel, or who received the pass. */
  other: string | null;
}

/** What happened in one attack, to go to it once. */
export interface Moment {
  /** Of its first event. */
  id: number;
  /** When its first event happened. */
  start: number;
  /** The event that tells it best, such as the goal. */
  main: number;
  /** Every event in it, those that led to the main one first. */
  events: number[];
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
  /** What `Figures` says of them. Missing from what was kept before. */
  boost?: number | null;
  speed?: number | null;
  /** Only from a whole replay. Missing until it is worked out, see `Analysis.measuring`. */
  measures?: Measures | null;
}

/**
 * What a player did in a replay, while the ball was in play. The parts go from 0 to 1,
 * and are `null` when there is nothing to divide.
 */
export interface Measures {
  /** With a car. */
  seconds: number;
  /** Points of the gauge: 100 is a full tank. */
  boost: number;
  collected: number;
  /** Collected in the other half. */
  stolen: number;
  bigPads: number;
  smallPads: number;
  /** Seconds with an empty gauge, then with a full one. */
  empty: number;
  full: number;
  /** In km/h, then in metres. */
  speed: number;
  distance: number;
  /** Parts of the time. The last three add up to 1. */
  supersonic: number | null;
  ground: number | null;
  lowAir: number | null;
  highAir: number | null;
  behindBall: number | null;
  /** First, second or third man: parts of the time when the team has these roles. */
  first: number | null;
  second: number | null;
  third: number | null;
  /** Two opponents who touch the ball at nearly the same time. */
  duels: number;
  duelsWon: number;
  /** Passes that a teammate received. */
  passes: number;
  /** Goals that its chances were worth, only for two against two. */
  expected: number | null;
}

/** How a team is shown. `null` for the usual name or color, or when nobody knows it. */
export interface Side {
  name: string | null;
  /** Such as `#1873FF`. Only live: a replay does not tell it. */
  color: string | null;
}

/** Unknown values are `null`. */
export interface TeamFigures {
  /** Points of the gauge that were used: 100 is a full tank. */
  boost: number | null;
  /** On average, in km/h, while the ball was in play. */
  speed: number | null;
  /** From 0 to 1, in the time when one of the teams had the ball: see `possession.ts`. */
  possession: number | null;
  /** The part of the time when the ball was in the half of the other team. */
  territory: number | null;
}

/** The match of the game so far, to compare the teams. */
export interface Figures {
  /** Of the match, in the state of the game. */
  key: string;
  /** In play, over which all this was measured. */
  seconds: number;
  /** The match was seen from its start. */
  complete: boolean;
  players: {
    shortcut: number;
    name: string;
    team: number | null;
    boost: number | null;
    speed: number | null;
  }[];
  /** Blue, then orange. */
  teams: [TeamFigures, TeamFigures];
  /** The part of the time in play when neither team had the ball, from 0 to 1. */
  neutral?: number | null;
}

export interface Settings {
  /** A replay that opens starts on the camera of the user, when they are in it. */
  startOnMe: boolean;
  /** Going to a moment also goes to the view of the player who made it. */
  viewOfMoment: boolean;
  /** The field shows where the ball goes in two seconds, and how fast the players go. */
  showMoves: boolean;
}

export type DownloadProblem =
  /** The game runs: signing in again could disconnect the player. */
  | "playing"
  /** Epic wants the user to sign in again. */
  | "signIn"
  /** The user did not finish in time, or what they copied is not a code of Epic. */
  | "code"
  /** The servers refuse, often because the game was just updated. */
  | "version"
  | "network"
  /** The app or the system cannot keep a secret. */
  | "oldApp"
  | "noSecrets";

/** The automatic download of the replays of this PC, which is off unless the user wants it. */
export interface DownloadState {
  enabled: boolean;
  /**
   * How the user signed in to Epic. `limited` only reaches the game, and ends after 8
   * hours without the app. `lasting` is the access of the Epic launcher.
   */
  linked: "limited" | "lasting" | null;
  /** The page of Epic to open, while the user signs in for a limited link. */
  invitation: { url: string; code: string; until: number } | null;
  working: boolean;
  problem: DownloadProblem | null;
  /** When it last worked. */
  lastAt: number | null;
  /** Replays that the last time gave, or `null` when it did not work. */
  added: number | null;
  files: number;
  megabytes: number;
  /** In megabytes. The oldest files are removed above it, only in the folder of the plugin. */
  limit: number;
  /** Where the next ones go. Nothing is ever removed from the folder of the game. */
  place: "plugin" | "game";
  /** The folder of the game was found on this PC. */
  hasGame: boolean;
  /** Many matches since then: the first ones will soon leave the history of the game. */
  almostFull: boolean;
}

export type UploadProblem =
  /** The site refuses the key. */
  | "key"
  /** The site refuses the last replay. */
  | "notTaken"
  | "network"
  | "oldApp"
  | "noSecrets";

/** The upload of the new replays of this PC to ballchasing.com, off unless the user wants it. */
export interface UploadState {
  enabled: boolean;
  hasKey: boolean;
  visibility: "private" | "unlisted" | "public";
  /** The replay on its way. */
  sending: string | null;
  problem: UploadProblem | null;
  /** The addresses of the last ones on the site, by the name of the replay. */
  links: Record<string, string>;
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
  /**
   * The cell of `PATH` where it was, `PATH.perSecond` times a second, or -1 when it was
   * not on the field. Not for a whole team, and missing from what was kept before.
   */
  path?: number[];
  /**
   * For each step of the path, how fast the ball or the car goes on that same field: to
   * the right, then to the bottom, in metres per second. From the replay itself.
   */
  speeds?: number[];
  /** For each step of the path, how high it is, in tenths of a metre. */
  heights?: number[];
  /** For each step of the path, how fast it goes up, in metres per second. */
  climbs?: number[];
  /** For each step of the path of a player, the percentage of their tank, or -1 when nobody knows it. */
  boosts?: number[];
}

/**
 * The clock of the match when it changes: when that is, in the seconds used here, the
 * seconds that it shows, and whether this is overtime, when it goes up from zero.
 */
export type Tick = [number, number, boolean];

/** A match told from its replay, or from what was seen live. */
export interface Analysis {
  title: string | null;
  map: string | null;
  score: [number, number];
  /** Its length, or `null` when nobody knows it. */
  seconds: number | null;
  /** Turns the frames of the game into seconds. `null` when there are none. */
  framesPerSecond: number | null;
  /** In the order of time. Missing when nobody knows it, and from what was kept before. */
  clock?: Tick[];
  events: Happening[];
  /** The same, put together by attack. Missing from what was kept before. */
  moments?: Moment[];
  players: Result[];
  /** Blue, then orange. Missing from what was kept before. */
  sides?: [Side, Side];
  /** Blue, then orange. Missing from what was kept before. */
  teams?: [TeamFigures, TeamFigures] | null;
  /**
   * The part of the time in play when neither team had the ball, from 0 to 1. Missing
   * while `measuring`, and from an older version, which went by the last touch alone.
   */
  neutral?: number | null;
  /** Empty for a replay, which has the presence instead. */
  touches: Touch[];
  presence: Presence[];
  /** The whole file was read, and not only what it says at its start. */
  complete: boolean;
  /** In the order of time. Missing until it is worked out, like the `measures`. */
  plays?: Play[];
  /**
   * Goals that the chances of each team were worth, blue then orange. An estimate, only
   * known for two against two.
   */
  expected?: [number, number] | null;
  /**
   * The part of the field that each team held on average while the ball was in play, blue
   * then orange, from 0 to 1. Missing while `measuring`, and from what was kept before.
   */
  fieldHeld?: [number, number] | null;
  /**
   * The boost, the speed, the possession and the `measures` are still being worked out: `read` again
   * without `quick`.
   */
  measuring?: boolean;
}

export interface ReplayInfo {
  /** Of the file, without its extension. This is also its name in the game. */
  name: string;
  title: string | null;
  savedAt: number;
  map: string | null;
  score: [number, number] | null;
}

/** The last matches of the user, from the replays of a PC. */
export interface Progress {
  /** An account of the user of that PC is known. */
  knowsMe: boolean;
  /** Some `measures` are still being worked out: ask again. */
  measuring: boolean;
  /** The most recent first. */
  matches: ProgressMatch[];
}

export interface ProgressMatch {
  /** Of the replay. */
  name: string;
  title: string | null;
  playedAt: number;
  /** Players in the larger team. */
  size: number;
  /** Of the team of the user, then of the other one. */
  score: [number, number];
  /** The user. */
  player: Result;
}

/** The matches of the user in the replays of this PC, for a plugin that keeps a history. */
export interface Played {
  /** An account of the user is known. */
  knowsMe: boolean;
  /** All of them, the most recent first. */
  matches: PlayedSummary[];
}

export interface PlayedSummary {
  /** Of the replay. */
  name: string;
  /** The identifier that the game gave to the match, in capitals. Missing from old files. */
  guid: string | null;
  startedAt: number;
  endedAt: number;
}

/** What the replay says of a match. `null` when it does not tell. */
export interface PlayedMatch extends PlayedSummary {
  map: string | null;
  /** As numbered by the game, such as 11 for ranked 2v2. */
  playlist: number | null;
  /** Such as `Online`, `Private` or `Tournament`. */
  type: string | null;
  /** Blue, then orange. */
  score: [number, number];
  /** `null` when no team won. */
  winner: number | null;
  overtime: boolean | null;
  /** Played, on the clock of the match. */
  seconds: number;
  players: PlayedPlayer[];
  goals: PlayedGoal[];
  /** The whole file was read. Otherwise, a later version of this plugin may read it. */
  complete: boolean;
}

export interface PlayedPlayer {
  /** `Platform|Uid`, or `null` for a bot. */
  id: string | null;
  name: string;
  team: number | null;
  isMe: boolean;
  bot: boolean;
  /** Before the end. `false` when the file does not tell. */
  left: boolean;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  demolitions: number | null;
  /** Only since the versions of the game that count them, in September 2026. */
  touches: number | null;
  epicSaves: number | null;
}

export interface PlayedGoal {
  /** Shown by the clock of the match, which goes up in overtime. */
  clock: number | null;
  overtime: boolean;
  team: number | null;
  scorer: string | null;
  assister: string | null;
  /** In km/h. */
  speed: number | null;
}

/** A player of a replay of this PC, who has an account. */
export interface MatchPlayer {
  name: string;
  team: number | null;
  /** The account is one of the user. */
  isMe: boolean;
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
  /** What the game shows meanwhile, which `follow` goes back to. */
  elsewhere: "live" | "replay" | null;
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
  read: { source?: string; name: string; quick?: boolean };
  find: { source?: string; match: Clues };
  progress: { source?: string } | null;
  played: null;
  playedMatch: { name: string };
  answer: { key: string; name: string; yes: boolean };
  propose: { source: string };
  open: { source?: string; name: string; evenPlaying?: boolean };
  go: { seconds: number; source?: string; player?: string | null; team?: number | null };
  startsOnMe: { source?: string } | null;
  configure: Partial<Settings>;
  pressKey: { key: string };
  show: { source?: string; name?: string; analysis?: Analysis; open?: boolean };
  seen: { source?: string; key: string };
  follow: null;
  /** Only for the page of this plugin, like the next five. */
  setDownload: { enabled?: boolean; limit?: number; place?: DownloadState["place"] };
  /** Without `code`, invites the user to sign in for a limited link. */
  linkDownload: { code?: string };
  unlinkDownload: null;
  downloadNow: null;
  /** Whether this replay is in the folder of the plugin, and could go to the one of the game. */
  canKeep: { name: string };
  keepInGame: { name: string };
  /** Only for the page of this plugin too. An empty `key` forgets it. */
  /** Of a replay of this PC. Null when BakingCore does not keep the accounts of the user. */
  matchPlayers: { name: string };
  /** The user is this player. BakingCore asks them to confirm. */
  thatIsMe: { name: string; player: string; team: number | null };
  setUpload: { enabled?: boolean; visibility?: UploadState["visibility"]; key?: string };
  upload: { name: string };
}

/** In the unit of the game. */
export const METRE = 100;
/** The field and the nets, in the unit of the game. */
export const FIELD = { length: 12_000, width: 8_192, goalLine: 5_120 };
export const GOAL = { half: 892.755, height: 642.775 };
export const GRID = { columns: 40, rows: 27 };
/** Fine enough to draw any part of the match from it. */
export const PATH = { columns: 160, rows: 108, perSecond: 5 };
