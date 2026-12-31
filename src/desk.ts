/**
 * What the Analysis page shows: the replay open in the game, the match under way,
 * or what the user chose. It is the same everywhere the page is open.
 */

import type { Command, GameEvent, GameState, Match, SourceInfo } from "@bakingcore/sdk";
import { nameOf } from "./folders.ts";
import { THIS_PC, type Analysis, type Answer, type Figures, type Happening, type Inputs, type Problem, type Shown } from "./contract.ts";
import { LEAD } from "./lead.ts";
import { Live } from "./live.ts";
import { moments } from "./moments.ts";

/** The state takes a moment to show the effect of a command. */
const COMMAND_DELAY = 1_000;
/** A replay that the game opens again this soon is taken for the same. */
const REOPENING = 15_000;
/** Meanwhile, the page does not show another match for a blink. */
const DOUBT = 1_500;
/** The game has no match at all while it opens a replay again. */
const AWAY = 3_000;
const DEFAULT_FPS = 30;
/** The last matches, for the plugins that keep them. */
const REMEMBERED = 8;

export interface Outside {
  send(command: Command, source: string): Promise<void>;
  /** `quick` when the measures of the players can come later. */
  read(source: string, name: string, quick?: boolean): Promise<Answer<Analysis>>;
  changed(): void;
  /** A replay was just opened in this game, from here or from its own menus. */
  opened(source: string): void;
  /** The game goes to a moment of this player. */
  moved(source: string, player: string | null, team: number | null): void;
}

interface Game {
  state: GameState | null;
  live: Live | null;
  /** The replay open there. */
  replay: string | null;
  /** The one that was just closed, in case the game opens it again. */
  closed: { name: string; at: number } | null;
  /** Since when there is no match, with a replay that may come back. */
  awaySince: number | null;
  /** Since when the game no longer says that a replay is open. */
  doubtSince: number | null;
}

interface Loaded {
  source: string;
  name: string;
  loading: boolean;
  problem: Shown["problem"];
  analysis: Analysis | null;
}

interface Playing {
  analysis: Analysis;
  source: string;
  game: Game;
}

type Choice = { source: string; name: string } | { source: string; analysis: Analysis };

export class Desk {
  readonly #outside: Outside;
  readonly #games = new Map<string, Game>();
  #sources: SourceInfo[] = [];
  readonly #lives = new Map<string, Live>();
  #choice: Choice | null = null;
  #loaded: Loaded | null = null;
  /** The PCs whose user has a question to answer. */
  readonly #asked = new Set<string>();
  #lastSeek: { seconds: number; at: number } | null = null;

  constructor(outside: Outside) {
    this.#outside = outside;
  }

  get shown(): Shown {
    const { source, name } = this.#wanted();
    const base = {
      source,
      pc: this.#sources.find(({ id }) => id === source)?.name ?? "",
      chosen: this.#choice !== null,
      elsewhere: this.#elsewhere(),
      asked: this.#asked.has(source),
      inGame: this.#isOpen(source, name),
      name,
      problem: null,
      loading: false,
    };
    if (name !== null) {
      const { loading = true, problem = null, analysis = null } = this.#loaded ?? {};
      return { ...base, kind: "replay", loading, problem, analysis };
    }
    if (this.#choice && "analysis" in this.#choice) {
      return { ...base, kind: "match", analysis: this.#choice.analysis };
    }
    const game = this.#games.get(source);
    const analysis = game?.live?.analysis ?? null;
    if (!game || !analysis) return { ...base, kind: "nothing", analysis: null };
    const goesOn = game.state?.match?.key === game.live?.key;
    return { ...base, kind: goesOn ? "live" : "match", analysis };
  }

  /** The PCs that BakingCore follows. */
  follow(sources: SourceInfo[]): void {
    this.#sources = sources;
    for (const source of this.#games.keys()) {
      if (!sources.some(({ id }) => id === source)) this.#games.delete(source);
    }
    this.#refresh();
  }

  update(state: GameState, source: string): void {
    const game = this.#game(source);
    const before = game.state;
    game.state = state;
    const { match } = state;
    if (match) game.awaySince = null;
    else if (before?.match && game.replay !== null) {
      game.awaySince = Date.now();
      // Nothing more may come from a game without a match.
      setTimeout(() => this.#outside.changed(), AWAY).unref();
    }
    if (match) {
      const { closed } = game;
      const recent = closed && Date.now() - closed.at < REOPENING ? closed.name : null;
      const replay = openReplay(match, game.replay ?? recent);
      if (replay === null && game.replay !== null && match.perspective !== "player") {
        game.doubtSince ??= Date.now();
        if (Date.now() - game.doubtSince < DOUBT) return;
      }
      game.doubtSince = null;
      if (replay !== game.replay) {
        if (game.replay !== null) game.closed = { name: game.replay, at: Date.now() };
        game.replay = replay;
        if (replay !== null && replay !== recent) {
          // The user just opened it, and wants to see it.
          if (source === this.#active()) this.#choice = null;
          // One that was there before this plugin is left as it is.
          if (before !== null) this.#outside.opened(source);
        }
      }
      if (replay === null && !match.savedReplay && game.live?.key !== match.key) {
        game.live = this.#live(match, source);
      }
      game.live?.update(state);
    }
    const isNew = before?.match?.key !== match?.key || before?.match?.phase !== match?.phase;
    const scored = goals(before) !== goals(state);
    this.#refresh(isNew || scored);
  }

  event(event: GameEvent, source: string): void {
    const live = this.#game(source).live;
    if (live?.add(event) && this.shown.kind === "live" && source === this.shown.source) {
      this.#outside.changed();
    }
  }

  /** Of the match of the game, or of the last one, whatever the page shows. */
  get figures(): Figures | null {
    const game = this.#games.get(this.#active());
    return game?.replay === null ? (game.live?.figures ?? null) : null;
  }

  /** The match and the replay open in each game. */
  *games(): Iterable<{ source: string; match: Match | null; replay: string | null }> {
    for (const [source, { state, replay }] of this.#games) {
      yield { source, match: state?.match ?? null, replay };
    }
  }

  /** What was seen of a match of the last hours, by its key. */
  seen(key: string, source: string): Analysis | null {
    return this.#lives.get(`${source} ${key}`)?.analysis ?? null;
  }

  /** Shows this until the user goes back to the game, or opens a replay there. */
  choose(choice: Choice | null): void {
    this.#choice = choice;
    this.#refresh(true);
  }

  asked(source: string): void {
    this.#asked.add(source);
    this.#outside.changed();
  }

  /** Reads again what could not be read. */
  async retry(): Promise<void> {
    const loaded = this.#loaded;
    if (loaded?.problem && loaded.problem !== "unreadable" && !loaded.loading) await this.#load(loaded.source, loaded.name);
  }

  /** The user plays a match there, which opening a replay would end. */
  isPlaying(source: string): boolean {
    const match = this.#games.get(source)?.state?.match;
    return (
      match != null &&
      match.perspective !== "spectator" &&
      this.#games.get(source)?.replay === null &&
      !["ended", "podium"].includes(match.phase)
    );
  }

  #isOpen(source: string, name: string | null): boolean {
    const game = this.#games.get(source);
    return (
      name !== null &&
      game?.state != null &&
      (game.state.match !== null || (game.awaySince !== null && Date.now() - game.awaySince < AWAY)) &&
      game.replay?.toLowerCase() === name.toLowerCase()
    );
  }

  /** The analysis of the replay that the game shows, if this is the one here. */
  #playing(): Playing | null {
    const { inGame, source, analysis } = this.shown;
    const game = this.#games.get(source);
    return inGame && analysis && game ? { analysis, source, game } : null;
  }

  /** The one open in this game, even if the page shows something else. */
  async #playingIn(source: string): Promise<Playing | null> {
    const shown = this.#playing();
    if (shown?.source === source) return shown;
    const game = this.#games.get(source);
    if (!game?.replay || !game.state?.match) return null;
    const { value } = await this.#outside.read(source, game.replay, true);
    return value && { analysis: value, source, game };
  }

  /** `player` made the moment that is there, if there is one. */
  async go(
    seconds: number,
    { source, player = null, team = null }: Omit<Inputs["go"], "seconds"> = {},
  ): Promise<void> {
    const playing = source === undefined ? this.#playing() : await this.#playingIn(source);
    if (!playing) throw new Error("this replay is not open in the game");
    const { analysis, game } = playing;
    const target = Math.min(Math.max(seconds, 0), analysis.seconds ?? Infinity);
    const byTime = game.state?.match?.replayPosition?.frame === null;
    const Data = byTime
      ? { TimeSeconds: target }
      : { Frame: Math.round(target * (analysis.framesPerSecond ?? DEFAULT_FPS)) };
    await this.#outside.send({ Command: "SeekReplay", Data }, playing.source);
    this.#lastSeek = { seconds: target, at: Date.now() };
    this.#outside.moved(playing.source, player, team);
  }

  /** The moment before or after where the game is, by its main event and its start. */
  neighbour(step: 1 | -1): Happening | null {
    const playing = this.#playing();
    const position = playing && this.#position(playing.analysis, playing.game);
    if (!playing || position === null) return null;
    const all = moments(playing.analysis.events.filter(({ kind }) => kind !== "demolition"));
    const begins = ({ start }: { start: number }) => Math.max(start - LEAD, 0);
    const found =
      step === 1
        ? all.find((moment) => begins(moment) > position + 0.5)
        : // A little time is left to go back twice.
          all.findLast((moment) => begins(moment) < position - 2);
    return found ? { ...found.event, seconds: found.start } : null;
  }

  #position({ framesPerSecond }: Analysis, { state }: Game): number | null {
    if (this.#lastSeek && Date.now() - this.#lastSeek.at < COMMAND_DELAY) {
      return this.#lastSeek.seconds;
    }
    const position = state?.match?.replayPosition;
    if (!position) return null;
    return position.frame === null
      ? position.seconds
      : position.frame / (framesPerSecond ?? DEFAULT_FPS);
  }

  #elsewhere(): Shown["elsewhere"] {
    if (!this.#choice) return null;
    const source = this.#active();
    const game = this.#games.get(source);
    if (!game) return null;
    if (game.replay !== null) {
      const wanted = this.#wanted();
      const isHere = wanted.source === source && this.#isOpen(source, wanted.name);
      return this.#isOpen(source, game.replay) && !isHere ? "replay" : null;
    }
    return game.live && game.state?.match?.key === game.live.key ? "live" : null;
  }

  #active(): string {
    return this.#sources.find(({ active }) => active)?.id ?? THIS_PC;
  }

  #wanted(): { source: string; name: string | null } {
    const choice = this.#choice;
    if (choice) return { source: choice.source, name: "name" in choice ? choice.name : null };
    const source = this.#active();
    return { source, name: this.#games.get(source)?.replay ?? null };
  }

  #refresh(changed = false): void {
    const { source, name } = this.#wanted();
    if (name === null) {
      if (this.#loaded) changed = true;
      this.#loaded = null;
    } else if (this.#loaded?.source !== source || this.#loaded.name !== name) {
      void this.#load(source, name);
      return;
    }
    const where = `${source} ${name} ${this.#sources.map(({ id, name }) => id + name).join()}`;
    if (changed || where !== this.#where) this.#outside.changed();
    this.#where = where;
  }
  #where = "";

  async #load(source: string, name: string): Promise<void> {
    const loaded: Loaded = {
      source,
      name,
      loading: true,
      problem: this.#loaded?.name === name ? this.#loaded.problem : null,
      analysis: null,
    };
    this.#loaded = loaded;
    this.#outside.changed();
    const answer = await this.#outside.read(source, name, true).catch(() => null);
    // Another one may have been asked in the meantime.
    if (this.#loaded !== loaded) return;
    loaded.loading = false;
    loaded.problem = answer ? answer.problem : "unreadable";
    loaded.analysis = answer?.value ?? null;
    if (loaded.analysis) this.#asked.delete(source);
    this.#outside.changed();
    if (loaded.analysis?.measuring) await this.#measure(loaded);
  }

  /** What takes longer than the rest. */
  async #measure(loaded: Loaded): Promise<void> {
    const answer = await this.#outside.read(loaded.source, loaded.name).catch(() => null);
    if (this.#loaded !== loaded || !loaded.analysis) return;
    loaded.analysis = answer?.value ?? { ...loaded.analysis, measuring: false };
    this.#outside.changed();
  }

  /** A match that is shown again after a cut goes on. */
  #live({ key, joinedInProgress }: Match, source: string): Live {
    const name = `${source} ${key}`;
    const known = joinedInProgress ? this.#lives.get(name) : undefined;
    const live = known ?? new Live(key);
    this.#lives.delete(name);
    this.#lives.set(name, live);
    for (const old of this.#lives.keys()) {
      if (this.#lives.size <= REMEMBERED) break;
      this.#lives.delete(old);
    }
    return live;
  }

  #game(source: string): Game {
    let game = this.#games.get(source);
    if (!game) {
      game = { state: null, live: null, replay: null, closed: null, awaySince: null, doubtSince: null };
      this.#games.set(source, game);
    }
    return game;
  }
}

/**
 * The name of the replay open in the game. Moving in a replay can make the game
 * open it again as another match, without saying that it is a replay.
 */
function openReplay(match: NonNullable<GameState["match"]>, last: string | null): string | null {
  if (match.savedReplay) return nameOf(match.savedReplay.fileName) || last;
  return match.replayPosition && match.perspective !== "player" ? last : null;
}

function goals(state: GameState | null): string {
  return state?.match?.teams.map(({ score }) => score).join() ?? "";
}

export function problemOf(code: number, codes: { NoGame: number; RefusedThere: number; MissingThere: number; Forbidden: number }): Problem | null {
  switch (code) {
    case codes.NoGame:
      return "offline";
    case codes.MissingThere:
      return "missing";
    case codes.RefusedThere:
      return "refused";
    case codes.Forbidden:
      return "commands";
    default:
      return null;
  }
}
