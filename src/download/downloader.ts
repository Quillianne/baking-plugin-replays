/**
 * Gets the replays of the last matches from the servers of the game, for those who
 * turned it on. This folder is all there is about it, besides its part of the page:
 * see `Downloader` in `main.ts`.
 *
 * Nothing is asked to Epic nor to the servers of the game before the user turns it
 * on and signs in, nor while the game runs.
 */

import { mkdir, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DownloadProblem, DownloadState } from "../contract.ts";
import { parseHeader } from "../header.ts";
import { identifier } from "../matching.ts";
import { Refused, type Epic, type Invitation, type Pass } from "./epic.ts";
import { NotAccepted, type PastMatch } from "./history.ts";
import { KNOWN, type Version } from "./version.ts";

const MINUTE = 60_000;
/** The servers need a little time after a match. */
const AFTER_GAME = MINUTE;
/** When the app starts, unless it was just done. */
const NOT_BEFORE = 60 * MINUTE;
/** A new version of the game may be known since. */
const AFTER_REFUSAL = 12 * 60 * MINUTE;
const MARGIN = 5 * MINUTE;
/** The history of the game holds 20 matches. */
const ALMOST_FULL = 16;
const MOST_KNOWN = 500;
export const LIMITS = { default: 1000, least: 100, most: 20_000 };
const MEGABYTE = 1024 * 1024;

/** What the user chose, and what must outlive the app. */
interface Kept {
  enabled: boolean;
  /** In megabytes. */
  limit: number;
  linked: boolean;
  lastAt: number | null;
  /** Matches seen since then. */
  played: number;
  /** What was already downloaded, even if its file is gone. */
  known: string[];
  refusedAt: number | null;
  version: Version | null;
}

export interface Tools {
  epic: Pick<Epic, "invite" | "wait" | "refresh" | "revoke">;
  matches: (pass: Pass, version: Version) => Promise<PastMatch[]>;
  latest: () => Promise<Version | null>;
  download: (url: string) => Promise<Buffer>;
  isGameRunning: () => Promise<boolean>;
  secrets: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  /** The identifiers of the matches whose replay is already there. */
  saved: () => Promise<Set<string>>;
  changed: () => void;
  warn: (message: string) => void;
}

const SECRET = "epic";
const STORED = "download";

/** Why the secrets cannot be kept, as `main.ts` tells it. */
export class NoSecrets extends Error {
  readonly problem: "oldApp" | "noSecrets";

  constructor(problem: "oldApp" | "noSecrets") {
    super("the app cannot keep a secret");
    this.problem = problem;
  }
}

export class Downloader {
  readonly #tools: Tools;
  readonly #folder: string;
  #kept: Kept = {
    enabled: false,
    limit: LIMITS.default,
    linked: false,
    lastAt: null,
    played: 0,
    known: [],
    refusedAt: null,
    version: null,
  };
  #pass: Pass | null = null;
  #invitation: Invitation | null = null;
  #asking: AbortController | null = null;
  #working = false;
  #problem: DownloadProblem | null = null;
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
    await this.#count();
    this.#tools.changed();
  }

  get state(): DownloadState {
    const { enabled, linked, lastAt, limit, played } = this.#kept;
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
      almostFull: enabled && linked && played >= ALMOST_FULL,
    };
  }

  async configure({ enabled, limit }: { enabled?: boolean; limit?: number }): Promise<void> {
    if (limit !== undefined) {
      this.#kept.limit = Math.min(Math.max(Math.round(limit), LIMITS.least), LIMITS.most);
      await this.#makeRoom();
    }
    if (enabled !== undefined) {
      this.#kept.enabled = enabled;
      this.#problem = null;
      if (!enabled) this.#asking?.abort();
    }
    await this.#keep();
  }

  /** Gives the page of Epic to the user, then waits for them without holding up the caller. */
  async link(): Promise<void> {
    if (!this.#kept.enabled || this.#asking) return;
    const asking = new AbortController();
    this.#asking = asking;
    this.#problem = null;
    try {
      // Better to know now than once the user has signed in.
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
    try {
      const pass = await this.#tools.epic.wait(invitation, asking.signal);
      if (pass && asking.signal.aborted) await this.#tools.epic.revoke(pass);
      else if (pass) {
        await this.#remember(pass);
        this.#kept.linked = true;
        await this.#keep();
      } else if (!asking.signal.aborted) this.#problem = "expired";
    } catch (error) {
      this.#fail(error);
    } finally {
      this.#asking = null;
      this.#invitation = null;
      this.#tools.changed();
    }
    if (this.#kept.linked) await this.run();
  }

  /** Forgets the account, here and at Epic. */
  async unlink(): Promise<void> {
    this.#asking?.abort();
    const pass = await this.#load().catch(() => null);
    this.#pass = null;
    this.#kept.linked = false;
    this.#problem = null;
    await this.#tools.secrets.delete(SECRET).catch(() => {});
    await this.#keep();
    // It ends by itself later, if Epic cannot be reached.
    if (pass) await this.#tools.epic.revoke(pass).catch(() => {});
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
    if (now < this.#dueAt) return;
    this.#dueAt = Infinity;
    // The user can still ask for it.
    if (this.#problem === "signIn" || (refusedAt !== null && now - refusedAt < AFTER_REFUSAL)) return;
    await this.run();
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
      const pass = await this.#fresh();
      const matches = await this.#ask(pass);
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
      const latest = await this.#tools.latest();
      const tried = version ?? KNOWN;
      if (!latest || (latest.game === tried.game && latest.secret === tried.secret)) throw error;
      const matches = await this.#tools.matches(pass, latest);
      this.#kept.version = latest;
      return matches;
    }
  }

  async #save(matches: PastMatch[]): Promise<number> {
    const saved = await this.#tools.saved();
    const known = new Set(this.#kept.known);
    let added = 0;
    let failure: unknown = null;
    await mkdir(this.#folder, { recursive: true });
    for (const { id, startedAt, replay } of matches) {
      if (!replay || known.has(id) || saved.has(identifier(id))) continue;
      try {
        const file = await this.#tools.download(replay);
        // Refuses what is not a replay.
        parseHeader(file);
        const path = join(this.#folder, `${id}.replay`);
        await writeFile(`${path}.part`, file);
        // Its date tells when it was played, as for those that the player saves.
        await utimes(`${path}.part`, startedAt / 1000, startedAt / 1000);
        await rename(`${path}.part`, path);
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

  /** Removes the oldest files above the limit. */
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

  async #load(): Promise<Pass | null> {
    const text = this.#pass ? null : await this.#tools.secrets.get(SECRET);
    return this.#pass ?? (text === null ? null : (JSON.parse(text) as Pass));
  }

  async #fresh(): Promise<Pass> {
    const pass = await this.#load();
    if (!pass || pass.refreshUntil < Date.now()) throw new Refused("no_pass");
    if (pass.accessUntil - MARGIN > Date.now()) return pass;
    const next = await this.#tools.epic.refresh(pass);
    await this.#remember(next);
    return next;
  }

  async #remember(pass: Pass): Promise<void> {
    this.#pass = pass;
    await this.#tools.secrets.set(SECRET, JSON.stringify(pass));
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
