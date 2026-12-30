/**
 * Gets the replays of the last matches from the servers of the game, for those who
 * turned it on. This folder is all there is about it, besides its part of the page:
 * see `Downloader` in `main.ts`.
 *
 * Nothing is asked to Epic nor to the servers of the game before the user turns it
 * on and signs in, nor while the game runs.
 */

import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { DownloadProblem, DownloadState, Inputs } from "../contract.ts";
import { identifier, nameOf } from "../folders.ts";
import { parseHeader } from "../header.ts";
import { NoSecrets, type Secrets } from "../secrets.ts";
import { Refused, type Epic, type Invitation, type Link, type Pass } from "./epic.ts";
import { NotAccepted, type PastMatch } from "./history.ts";
import { codeIn } from "./page.ts";
import { KNOWN, type Version } from "./version.ts";

const MINUTE = 60_000;
/** The servers need a little time after a match. */
const AFTER_GAME = MINUTE;
/** When the app starts, unless it was just done. */
const NOT_BEFORE = 60 * MINUTE;
const BEFORE_AGAIN = 5_000;
/** A new version of the game may be known since. */
const AFTER_REFUSAL = 12 * 60 * MINUTE;
/** It lasts 8 hours. */
const RENEW_BEFORE = 6 * 60 * MINUTE;
const MARGIN = 5 * MINUTE;
/** The history of the game holds 20 matches. */
const ALMOST_FULL = 16;
const MOST_KNOWN = 500;
const MOST_PLACED = 2_000;
export const LIMITS = { default: 1000, least: 100, most: 20_000 };
const MEGABYTE = 1024 * 1024;

/** What the user chose, and what must outlive the app. */
interface Kept {
  enabled: boolean;
  /** In megabytes. */
  limit: number;
  place: DownloadState["place"];
  /** Names of those that went to the folder of the game. */
  placed: string[];
  linked: Link["kind"] | null;
  lastAt: number | null;
  /** Matches seen since then. */
  played: number;
  /** What was already downloaded, even if its file is gone. */
  known: string[];
  refusedAt: number | null;
  version: Version | null;
}

export interface Tools {
  epic: Pick<Epic, "invite" | "wait" | "link" | "renew" | "pass" | "end" | "unlink">;
  matches: (pass: Pass, version: Version) => Promise<PastMatch[]>;
  latest: () => Promise<Version | null>;
  download: (url: string) => Promise<Buffer>;
  isGameRunning: () => Promise<boolean>;
  secrets: Secrets;
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  /** The identifiers of the matches whose replay is already there. */
  saved: () => Promise<Set<string>>;
  /** The names of the downloaded replays that the user also saved in the game. */
  doubles: () => Promise<string[]>;
  /** The folder of the game, or `null` when it is not known. */
  gameFolder: () => Promise<string | null>;
  /** The names of the replays that this put there. */
  placed: (names: string[]) => void;
  /** The user signed in to this account, now or before. */
  linked: (account: string) => void;
  changed: () => void;
  warn: (message: string) => void;
  /** Before asking again after a refusal. */
  pause?: number;
}

const SECRET = "epic";
const STORED = "download";

export class Downloader {
  readonly #tools: Tools;
  readonly #folder: string;
  #kept: Kept = {
    enabled: false,
    limit: LIMITS.default,
    place: "plugin",
    placed: [],
    linked: null,
    lastAt: null,
    played: 0,
    known: [],
    refusedAt: null,
    version: null,
  };
  #link: Link | null = null;
  #invitation: Invitation | null = null;
  #asking: AbortController | null = null;
  #working = false;
  #problem: DownloadProblem | null = null;
  #hasGame = false;
  #files = { count: 0, bytes: 0 };
  #added: number | null = null;
  #wasRunning: boolean | null = null;
  #dueAt = Infinity;

  constructor(folder: string, tools: Tools) {
    this.#folder = folder;
    this.#tools = tools;
  }

  async start(): Promise<void> {
    this.#kept = { ...this.#kept, ...((await this.#tools.storage.get(STORED)) as Partial<Kept> | null) };
    this.#tools.placed(this.#kept.placed);
    await this.#count();
    this.#tools.changed();
  }

  get state(): DownloadState {
    const { enabled, linked, lastAt, limit, place, played } = this.#kept;
    const { count, bytes } = this.#files;
    return {
      enabled,
      linked,
      invitation: this.#invitation && {
        url: this.#invitation.url,
        code: this.#invitation.code,
        until: this.#invitation.until,
      },
      working: this.#working,
      problem: this.#problem,
      lastAt,
      added: this.#added,
      files: count,
      megabytes: Math.round(bytes / MEGABYTE),
      limit,
      place,
      hasGame: this.#hasGame,
      almostFull: enabled && linked !== null && played >= ALMOST_FULL,
    };
  }

  async configure({ enabled, limit, place }: Inputs["setDownload"]): Promise<void> {
    if (place === "plugin" || place === "game") this.#kept.place = place;
    if (limit !== undefined) {
      this.#kept.limit = Math.min(Math.max(Math.round(limit), LIMITS.least), LIMITS.most);
      await this.#makeRoom();
    }
    if (enabled !== undefined) {
      this.#kept.enabled = enabled;
      this.#problem = null;
      if (!enabled) this.#asking?.abort();
      // Better to know now than once the user has signed in.
      if (enabled) await this.#tools.secrets.get(SECRET).catch((error: unknown) => this.#fail(error));
    }
    await this.#keep();
  }

  /**
   * For a limited link. Gives the page of Epic to the user, then waits for them without
   * holding up the caller.
   */
  async invite(): Promise<void> {
    if (!this.#kept.enabled || this.#asking || this.#working) return;
    const asking = new AbortController();
    this.#asking = asking;
    this.#problem = null;
    try {
      await this.#tools.secrets.get(SECRET);
      this.#invitation = await this.#tools.epic.invite();
    } catch (error) {
      this.#asking = null;
      this.#fail(error);
      return;
    }
    this.#tools.changed();
    void this.#waitForUser(this.#invitation, asking);
  }

  async #waitForUser(invitation: Invitation, asking: AbortController): Promise<void> {
    let isLinked = false;
    try {
      const link = await this.#tools.epic.wait(invitation, asking.signal);
      if (link && asking.signal.aborted) await this.#tools.epic.unlink(link);
      else if (link) {
        await this.#remember(link);
        isLinked = true;
      } else if (!asking.signal.aborted) this.#problem = "code";
    } catch (error) {
      this.#fail(error);
      if (error instanceof Refused) this.#problem = "code";
    }
    this.#asking = null;
    this.#invitation = null;
    await this.#keep();
    if (isLinked) await this.run();
  }

  /** For a lasting link, with what the user copied from the page of Epic: see `page.ts`. */
  async link(copied: string): Promise<void> {
    if (!this.#kept.enabled || this.#working) return;
    this.#asking?.abort();
    this.#working = true;
    this.#problem = null;
    this.#tools.changed();
    try {
      const code = codeIn(copied);
      if (!code) throw new Refused("no_code");
      // Before the code is used up.
      await this.#tools.secrets.get(SECRET);
      await this.#remember(await this.#tools.epic.link(code));
    } catch (error) {
      this.#fail(error);
      if (error instanceof Refused) this.#problem = "code";
    } finally {
      this.#working = false;
      await this.#keep();
    }
  }

  /** Forgets the account, here and at Epic. */
  async unlink(): Promise<void> {
    this.#asking?.abort();
    const link = await this.#load().catch(() => null);
    this.#link = null;
    this.#kept.linked = null;
    this.#problem = null;
    await this.#tools.secrets.delete(SECRET).catch(() => {});
    await this.#keep();
    // It ends by itself later, if Epic cannot be reached.
    if (link) await this.#tools.epic.unlink(link).catch(() => {});
  }

  /** A match began on this PC. */
  async played(): Promise<void> {
    if (!this.#kept.enabled || !this.#kept.linked) return;
    this.#kept.played += 1;
    await this.#keep();
  }

  /** Called from time to time: starts once the game is closed. */
  async look(now = Date.now()): Promise<void> {
    const { enabled, linked, lastAt, refusedAt } = this.#kept;
    if (!enabled || !linked || this.#working) return;
    const running = await this.#tools.isGameRunning().catch(() => null);
    if (running === null) return;
    if (running) this.#dueAt = Infinity;
    else if (this.#wasRunning) this.#dueAt = now + AFTER_GAME;
    else if (this.#wasRunning === null && now - (lastAt ?? 0) > NOT_BEFORE) this.#dueAt = now;
    this.#wasRunning = running;
    if (!running && linked === "limited" && this.#dueAt > now) await this.#keepAlive(now);
    if (now < this.#dueAt) return;
    this.#dueAt = Infinity;
    // The user can still ask for it.
    if (this.#problem === "signIn" || (refusedAt !== null && now - refusedAt < AFTER_REFUSAL)) return;
    await this.run();
  }

  /** A limited link ends when nothing renews it for a while. */
  async #keepAlive(now: number): Promise<void> {
    const link = await this.#load().catch(() => null);
    if (!link || link.refreshUntil < now || link.refreshUntil - now > RENEW_BEFORE) return;
    // Trying again later is enough, and the next download tells what is wrong.
    await this.#tools.epic.renew(link).then((next) => this.#remember(next)).catch(() => {});
  }

  /** Gets what is new. */
  async run(): Promise<void> {
    if (!this.#kept.enabled || !this.#kept.linked || this.#working) return;
    this.#working = true;
    this.#problem = null;
    this.#added = null;
    this.#tools.changed();
    try {
      // Not knowing is not enough: this could disconnect the player.
      if (await this.#tools.isGameRunning()) {
        this.#problem = "playing";
        return;
      }
      const link = await this.#fresh();
      const pass = await this.#tools.epic.pass(link);
      // It has no other use after that.
      const matches = await this.#ask(pass).finally(() => this.#tools.epic.end(pass, link).catch(() => {}));
      this.#kept.refusedAt = null;
      this.#kept.played = 0;
      this.#added = await this.#save(matches);
      this.#kept.lastAt = Date.now();
    } catch (error) {
      this.#fail(error);
    } finally {
      this.#working = false;
      await this.#makeRoom().catch(() => {});
      await this.#keep();
    }
  }

  async #ask(pass: Pass): Promise<PastMatch[]> {
    const { version } = this.#kept;
    try {
      return await this.#tools.matches(pass, version ?? KNOWN);
    } catch (error) {
      if (!(error instanceof NotAccepted)) throw error;
      // They also refuse now and then for no lasting reason: trying once more is enough.
      const latest = await this.#tools.latest();
      await new Promise((resolve) => setTimeout(resolve, this.#tools.pause ?? BEFORE_AGAIN));
      const matches = await this.#tools.matches(pass, latest ?? version ?? KNOWN);
      if (latest) this.#kept.version = latest;
      return matches;
    }
  }

  async #save(matches: PastMatch[]): Promise<number> {
    const saved = await this.#tools.saved();
    const known = new Set(this.#kept.known);
    let added = 0;
    let failure: unknown = null;
    const game = this.#kept.place === "game" ? await this.#tools.gameFolder() : null;
    await mkdir(this.#folder, { recursive: true });
    for (const { id, startedAt, replay } of matches) {
      if (!replay || known.has(id) || saved.has(identifier(id))) continue;
      try {
        const file = await this.#tools.download(replay);
        // Refuses what is not a replay.
        parseHeader(file);
        await put(join(game ?? this.#folder, `${id}.replay`), file, startedAt);
        if (game) this.#placedInGame(id);
        known.add(id);
        added += 1;
      } catch (error) {
        // The others may still come. This one is tried again next time.
        failure = error;
      }
    }
    this.#kept.known = [...known].slice(-MOST_KNOWN);
    if (failure) this.#fail(failure);
    return added;
  }

  /** Whether this replay is in the folder of the plugin, and could go to the one of the game. */
  async canKeep(name: string): Promise<boolean> {
    return (await this.#find(name)) !== null && (await this.#tools.gameFolder()) !== null;
  }

  /** Moves a replay to the folder of the game, where nothing here removes it any more. */
  async keepInGame(name: string): Promise<boolean> {
    const [file, game] = [await this.#find(name), await this.#tools.gameFolder()];
    if (!file || !game) return false;
    await put(join(game, basename(file.path)), await readFile(file.path), file.at);
    this.#placedInGame(nameOf(file.path));
    // The game may have it open: it is then in both, until this is asked again.
    await rm(file.path, { force: true }).catch(() => {});
    await this.#count();
    await this.#keep();
    return true;
  }

  /** Removes from the folder of the plugin what the user also saved in the game. Called from time to time. */
  async tidy(): Promise<void> {
    if (this.#files.count === 0 || this.#working) return;
    const files = await Promise.all((await this.#tools.doubles()).map((name) => this.#find(name)));
    const found = files.filter((file) => file !== null);
    if (found.length === 0) return;
    // One that the game has open goes away later.
    for (const { path } of found) await rm(path, { force: true }).catch(() => {});
    await this.#count();
    this.#tools.changed();
  }

  async #find(name: string) {
    return (await this.#list()).find(({ path }) => nameOf(path) === name) ?? null;
  }

  #placedInGame(name: string): void {
    this.#kept.placed = [...this.#kept.placed.filter((other) => other !== name), name].slice(-MOST_PLACED);
    this.#tools.placed(this.#kept.placed);
  }

  /** Removes the oldest files above the limit, only in the folder of the plugin. */
  async #makeRoom(): Promise<void> {
    const files = (await this.#list()).sort((a, b) => b.at - a.at);
    let bytes = 0;
    for (const { path, size } of files) {
      bytes += size;
      if (bytes > this.#kept.limit * MEGABYTE) await rm(path, { force: true });
    }
    await this.#count();
  }

  async #count(): Promise<void> {
    this.#hasGame = (await this.#tools.gameFolder()) !== null;
    const files = await this.#list();
    this.#files = { count: files.length, bytes: files.reduce((all, { size }) => all + size, 0) };
  }

  async #list(): Promise<{ path: string; size: number; at: number }[]> {
    const names = await readdir(this.#folder).catch(() => []);
    const files = await Promise.all(
      names.filter((name) => name.endsWith(".replay")).map(async (name) => {
        const path = join(this.#folder, name);
        const details = await stat(path).catch(() => null);
        return details ? [{ path, size: details.size, at: details.mtimeMs }] : [];
      }),
    );
    return files.flat();
  }

  async #load(): Promise<Link | null> {
    const text = this.#link ? null : await this.#tools.secrets.get(SECRET);
    if (text === null) return this.#link;
    const link = JSON.parse(text) as Link;
    this.#tools.linked(link.account);
    return link;
  }

  async #fresh(): Promise<Link> {
    const link = await this.#load();
    if (!link) throw new Refused("no_link");
    if (link.accessUntil - MARGIN > Date.now()) return link;
    const next = await this.#tools.epic.renew(link);
    await this.#remember(next);
    return next;
  }

  async #remember(link: Link): Promise<void> {
    this.#link = link;
    this.#kept.linked = link.kind;
    this.#tools.linked(link.account);
    await this.#tools.secrets.set(SECRET, JSON.stringify(link));
  }

  #fail(error: unknown): void {
    if (error instanceof NoSecrets) this.#problem = error.problem;
    else if (error instanceof Refused) this.#problem = "signIn";
    else if (error instanceof NotAccepted) {
      this.#problem = "version";
      this.#kept.refusedAt = Date.now();
    } else this.#problem = "network";
    // These messages never hold what a server answered.
    this.#tools.warn(`the replays could not be downloaded: ${error instanceof Error ? error.message : "unknown"}`);
    this.#tools.changed();
  }

  async #keep(): Promise<void> {
    await this.#tools.storage.set(STORED, this.#kept);
    this.#tools.changed();
  }
}

/** Never over another file. Its date tells when it was played, as for those that the player saves. */
async function put(path: string, file: Buffer, at: number): Promise<void> {
  if (await stat(path).catch(() => null)) return;
  await writeFile(`${path}.part`, file);
  await utimes(`${path}.part`, at / 1000, at / 1000);
  await rename(`${path}.part`, path);
}
