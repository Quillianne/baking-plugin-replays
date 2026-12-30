/**
 * Sends the new replays to ballchasing.com, for those who turned it on. This folder is
 * all there is about it, besides its part of the page: see `uploads` in `main.ts`.
 */

import type { UploadProblem, UploadState } from "../contract.ts";
import type { SavedReplay } from "../folders.ts";
import { NoSecrets, type Secrets } from "../secrets.ts";
import { BadKey, NotTaken, VISIBILITIES, type Ballchasing, type Visibility } from "./ballchasing.ts";

const SECRET = "ballchasing";
const STORED = "upload";
/** The site takes two replays per second at most. */
const BETWEEN = 1_000;
const AFTER_FAILURE = 5 * 60_000;
const MOST_KEPT = 1_000;
const SHOWN_LINKS = 300;

interface Kept {
  enabled: boolean;
  hasKey: boolean;
  visibility: Visibility;
  /** Replays that are dealt with, with their address, or `null` when they were not sent. */
  done: [name: string, url: string | null][];
}

export interface Tools {
  site: Pick<Ballchasing, "check" | "send">;
  secrets: Secrets;
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  /** The replays of this PC. */
  replays: () => Promise<SavedReplay[]>;
  find: (name: string) => Promise<SavedReplay | null>;
  contents: (replay: SavedReplay) => Promise<Uint8Array>;
  /** Nothing is sent in the middle of a match. */
  isPlaying: () => boolean;
  changed: () => void;
  warn: (message: string) => void;
  between?: number;
}

export class Uploader {
  readonly #tools: Tools;
  #kept: Kept = { enabled: false, hasKey: false, visibility: "private", done: [] };
  #sending: string | null = null;
  #busy = false;
  #problem: UploadProblem | null = null;
  #waitUntil = 0;

  constructor(tools: Tools) {
    this.#tools = tools;
  }

  async start(): Promise<void> {
    this.#kept = { ...this.#kept, ...((await this.#tools.storage.get(STORED)) as Partial<Kept> | null) };
    this.#tools.changed();
  }

  get state(): UploadState {
    const { enabled, hasKey, visibility, done } = this.#kept;
    const links = done.slice(-SHOWN_LINKS).flatMap(([name, url]) => (url ? [[name, url]] : []));
    return {
      enabled,
      hasKey,
      visibility,
      sending: this.#sending,
      problem: this.#problem,
      links: Object.fromEntries(links),
    };
  }

  async configure({ enabled, visibility, key }: { enabled?: boolean; visibility?: Visibility; key?: string }): Promise<void> {
    if (visibility && VISIBILITIES.includes(visibility)) this.#kept.visibility = visibility;
    if (enabled !== undefined && enabled !== this.#kept.enabled) {
      // Only what comes from now on: the user can still send an older one by hand.
      if (enabled) {
        const known = new Set(this.#kept.done.map(([name]) => name));
        for (const { name } of await this.#tools.replays()) if (!known.has(name)) this.#kept.done.push([name, null]);
      }
      this.#kept.enabled = enabled;
      this.#problem = null;
    }
    if (key !== undefined) await this.#setKey(key.trim());
    await this.#keep();
  }

  /** An empty one forgets it. */
  async #setKey(key: string): Promise<void> {
    this.#problem = null;
    this.#waitUntil = 0;
    try {
      if (key) {
        await this.#tools.site.check(key);
        await this.#tools.secrets.set(SECRET, key);
      } else await this.#tools.secrets.delete(SECRET);
      this.#kept.hasKey = key !== "";
    } catch (error) {
      this.#fail(error);
    }
  }

  /** Called from time to time. */
  async look(now = Date.now()): Promise<void> {
    const { enabled, hasKey } = this.#kept;
    if (!enabled || !hasKey || this.#busy || now < this.#waitUntil || this.#problem === "key") return;
    this.#busy = true;
    try {
      const known = new Set(this.#kept.done.map(([name]) => name));
      // One that cannot be read may still be being written.
      const next = (await this.#tools.replays()).filter(({ name, header }) => header && !known.has(name));
      for (const replay of next.reverse()) {
        if (!this.#kept.enabled || !this.#kept.hasKey || this.#tools.isPlaying()) return;
        if (!(await this.#send(replay))) return;
        await new Promise((resolve) => setTimeout(resolve, this.#tools.between ?? BETWEEN));
      }
    } finally {
      this.#busy = false;
    }
  }

  /** One that the user chose, new or not. */
  async send(name: string): Promise<void> {
    if (!this.#kept.enabled || !this.#kept.hasKey || this.#busy) return;
    const replay = await this.#tools.find(name);
    if (!replay) return;
    this.#busy = true;
    try {
      await this.#send(replay);
    } finally {
      this.#busy = false;
    }
  }

  /** Whether to go on with the others. */
  async #send(replay: SavedReplay): Promise<boolean> {
    const { name } = replay;
    this.#sending = name;
    this.#problem = null;
    this.#tools.changed();
    try {
      const key = await this.#tools.secrets.get(SECRET);
      if (key === null) throw new BadKey("the key is gone");
      const url = await this.#tools.site.send(key, name, await this.#tools.contents(replay), this.#kept.visibility);
      this.#settle(name, url);
      return true;
    } catch (error) {
      this.#fail(error);
      if (!(error instanceof NotTaken)) return false;
      this.#settle(name, null);
      return true;
    } finally {
      this.#sending = null;
      await this.#keep();
    }
  }

  #settle(name: string, url: string | null): void {
    const others = this.#kept.done.filter(([other]) => other !== name);
    this.#kept.done = [...others, [name, url] as [string, string | null]].slice(-MOST_KEPT);
  }

  #fail(error: unknown): void {
    if (error instanceof NoSecrets) this.#problem = error.problem;
    else if (error instanceof BadKey) this.#problem = "key";
    else if (error instanceof NotTaken) this.#problem = "notTaken";
    else {
      this.#problem = "network";
      this.#waitUntil = Date.now() + AFTER_FAILURE;
    }
    this.#tools.warn(`a replay could not be sent: ${error instanceof Error ? error.message : "unknown"}`);
  }

  async #keep(): Promise<void> {
    await this.#tools.storage.set(STORED, this.#kept);
    this.#tools.changed();
  }
}
