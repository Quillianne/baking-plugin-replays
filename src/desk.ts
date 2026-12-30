/**
 * What the Analysis page shows: the replay open in the game, the match under way,
 * or what the user chose. It is the same everywhere the page is open.
 */

import type { Command, GameEvent, GameState, Match, SourceInfo } from "@bakingcore/sdk";
import { nameOf } from "./folders.ts";
import { THIS_PC, type Analysis, type Answer, type Happening, type Problem, type Shown } from "./contract.ts";
import { LEAD } from "./lead.ts";
import { Live } from "./live.ts";

/** The state takes a moment to show the effect of a command. */
const COMMAND_DELAY = 1_000;
/** A replay that the game opens again this soon is taken for the same. */
const REOPENING = 15_000;
/** Meanwhile, the page does not show another match for a blink. */
const DOUBT = 1_500;
const DEFAULT_FPS = 30;
/** The last matches, for the plugins that keep them. */
const REMEMBERED = 8;

export interface Outside {
  send(command: Command, source: string): Promise<void>;
  read(source: string, name: string): Promise<Answer<Analysis>>;
  changed(): void;
}

interface Game {
  state: GameState | null;
  live: Live | null;
  /** The replay open there. */
  replay: string | null;
  /** The one that was just closed, in case the game opens it again. */
  closed: { name: string; at: number } | null;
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
        // The user just opened it, and wants to see it.
        if (replay !== null && replay !== recent && source === this.#active()) this.#choice = null;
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
      game?.state?.match != null &&
      game.replay?.toLowerCase() === name.toLowerCase()
    );
  }

  /** The analysis of the replay that the game shows, if this is the one here. */
  #playing(): { analysis: Analysis; source: string; game: Game } | null {
    const { inGame, source, analysis } = this.shown;
    const game = this.#games.get(source);
    return inGame && analysis && game ? { analysis, source, game } : null;
  }

  async go(seconds: number): Promise<void> {
    const playing = this.#playing();
    if (!playing) throw new Error("this replay is not open in the game");
    const { analysis, source, game } = playing;
    const target = Math.min(Math.max(seconds, 0), analysis.seconds ?? Infinity);
    const byTime = game.state?.match?.replayPosition?.frame === null;
    const Data = byTime
      ? { TimeSeconds: target }
      : { Frame: Math.round(target * (analysis.framesPerSecond ?? DEFAULT_FPS)) };
    await this.#outside.send({ Command: "SeekReplay", Data }, source);
    this.#lastSeek = { seconds: target, at: Date.now() };
  }

  /** The moment before or after where the game is. */
  neighbour(step: 1 | -1): Happening | null {
    const playing = this.#playing();
    const position = playing && this.#position(playing.analysis, playing.game);
    if (!playing || position === null) return null;
    const moments = playing.analysis.events.filter(({ kind }) => kind !== "demolition");
    const start = (event: Happening) => Math.max(event.seconds - LEAD, 0);
    return step === 1
      ? (moments.find((event) => start(event) > position + 0.5) ?? null)
      : // A little time is left to go back twice.
        (moments.findLast((event) => start(event) < position - 2) ?? null);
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
    const answer = await this.#outside.read(source, name).catch(() => null);
    // Another one may have been asked in the meantime.
    if (this.#loaded !== loaded) return;
    loaded.loading = false;
    loaded.problem = answer ? answer.problem : "unreadable";
    loaded.analysis = answer?.value ?? null;
    if (loaded.analysis) this.#asked.delete(source);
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
      game = { state: null, live: null, replay: null, closed: null, doubtSince: null };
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
