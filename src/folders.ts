/**
 * Finds the replays saved by the game of this PC.
 *
 * This only looks at the `.replay` files directly in the folders of the game, and
 * finds one by its name among them: nothing that a caller gives becomes part of a
 * path, since the caller may be another PC.
 */

import { execFile } from "node:child_process";
import { open, readFile, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import { PREFIX_BYTES, parseHeader, type ReplayHeader } from "./header.ts";

export interface SavedReplay {
  /** Name of the file, without its extension. This is also its name in the game. */
  name: string;
  path: string;
  /** Milliseconds since the Unix epoch. */
  savedAt: number;
  /** `null` when the file could not be understood. */
  header: ReplayHeader | null;
}

/** The game writes the one of a match in several ways. */
export function identifier(guid: string): string {
  return guid.replace(/[^0-9a-z]/gi, "").toUpperCase();
}

const EXTENSION = ".replay";
/** Enough for a long match. A larger size means that this is not a replay. */
const LARGEST_HEADER = 4 * 1024 * 1024;
const LARGEST_FILE = 64 * 1024 * 1024;

/** The Steam and Epic versions of the game each have their own folder. */
export function gameFolders(documents: string[]): string[] {
  return documents.flatMap((folder) =>
    ["Demos", "DemosEpic"].map((name) =>
      join(folder, "My Games", "Rocket League", "TAGame", name),
    ),
  );
}

/** Of these, the one that the game used last, or `null` when there is none. */
export async function lastUsed(folders: string[]): Promise<string | null> {
  const found = await Promise.all(
    folders.map(async (folder) => {
      const details = await stat(folder).catch(() => null);
      return details?.isDirectory() ? [{ folder, at: details.mtimeMs }] : [];
    }),
  );
  return found.flat().toSorted((a, b) => b.at - a.at)[0]?.folder ?? null;
}

/** Where a PC may keep the documents of its user. */
export async function documentFolders(): Promise<string[]> {
  const home = homedir();
  const { OneDrive } = process.env;
  const proton = "steamapps/compatdata/252950/pfx/drive_c/users/steamuser/Documents";
  return [
    ...(process.platform === "win32" ? await chosenDocuments() : []),
    join(home, "Documents"),
    ...(OneDrive ? [join(OneDrive, "Documents")] : []),
    join(home, ".steam/steam", proton),
  ];
}

/** Windows lets its user move this folder, to another disk for instance. */
async function chosenDocuments(): Promise<string[]> {
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders";
  const asked = await promisify(execFile)("reg", ["query", key, "/v", "Personal"], {
    windowsHide: true,
    timeout: 3000,
  }).catch(() => null);
  const path = asked?.stdout.match(/Personal\s+REG_\w+\s+(.+?)\r?\n/)?.[1];
  return path ? [path.replace(/%([^%]+)%/g, (whole, name) => process.env[name] ?? whole)] : [];
}

export class ReplayFolders {
  readonly #folders: string[];
  readonly #downloaded: string | null;
  /** Headers already read, by path, with the date of the file. */
  readonly #known = new Map<string, SavedReplay>();

  /** Names of replays elsewhere, lowercase, whose files have the date of their match too. */
  dated: ReadonlySet<string> = new Set();

  /** `downloaded` is the one, if any, whose files have the date of their match. */
  constructor(folders: string[], downloaded: string | null = null) {
    this.#folders = folders;
    this.#downloaded = downloaded;
  }

  /**
   * The most recent replays first. Folders that do not exist are skipped, and a match that
   * was downloaded, then saved in the game, is only there once.
   */
  async list(limit: number): Promise<SavedReplay[]> {
    const replays = await this.#list(limit);
    const doubles = new Set(await this.#doublesIn(replays));
    return replays.filter((replay) => !doubles.has(replay));
  }

  /** The downloaded replays of matches that are also saved elsewhere. */
  async doubles(limit: number): Promise<SavedReplay[]> {
    return this.#doublesIn(await this.#list(limit));
  }

  async #doublesIn(replays: SavedReplay[]): Promise<SavedReplay[]> {
    const downloaded = this.#downloaded && (await realpath(this.#downloaded).catch(() => null));
    if (!downloaded) return [];
    const isOurs = ({ path }: SavedReplay) => dirname(path) === downloaded;
    const matchOf = ({ header }: SavedReplay) => (header?.guid ? identifier(header.guid) : null);
    const saved = new Set(replays.filter((replay) => !isOurs(replay)).map(matchOf));
    return replays.filter((replay) => {
      const match = matchOf(replay);
      return match !== null && isOurs(replay) && saved.has(match);
    });
  }

  async #list(limit: number): Promise<SavedReplay[]> {
    const files = (await this.#files()).slice(0, limit);
    const replays: SavedReplay[] = [];
    // Not all at once: there may be hundreds of them the first time.
    for (let start = 0; start < files.length; start += 32) {
      const some = files.slice(start, start + 32).map((file) => this.#read(file));
      replays.push(...(await Promise.all(some)));
    }
    return replays;
  }

  /** The replay that the game calls by this name. */
  async find(name: string): Promise<SavedReplay | null> {
    const wanted = nameOf(name).toLowerCase();
    const file = (await this.#files()).find(({ path }) => nameOf(path).toLowerCase() === wanted);
    return file ? this.#read(file) : null;
  }

  /** The path of a replay, only when it is in this folder. */
  async pathIn(folder: string, name: string): Promise<string | null> {
    const real = await realpath(folder).catch(() => null);
    const path = (await this.find(name))?.path;
    return real && path && dirname(path) === real ? path : null;
  }

  async #isDownloaded(path: string): Promise<boolean> {
    if (this.dated.has(nameOf(path).toLowerCase())) return true;
    if (this.#downloaded === null) return false;
    return dirname(path) === (await realpath(this.#downloaded).catch(() => null));
  }

  async contents({ path }: SavedReplay): Promise<Buffer> {
    if ((await stat(path)).size > LARGEST_FILE) throw new Error("this is not a replay");
    return readFile(path);
  }

  /** Changes when a replay is saved, renamed or removed. */
  async mark(): Promise<string> {
    const files = await this.#files();
    return `${files.length} ${files[0]?.savedAt ?? 0} ${files[0]?.path ?? ""}`;
  }

  async #files(): Promise<File[]> {
    // Two of them can be the same one, under two names.
    const real = await Promise.all(this.#folders.map((folder) => realpath(folder).catch(() => null)));
    const folders = [...new Set(real.filter((folder) => folder !== null))];
    const files = (await Promise.all(folders.map(filesOf))).flat();
    return files.sort((a, b) => b.savedAt - a.savedAt);
  }

  async #read({ path, savedAt }: File): Promise<SavedReplay> {
    const known = this.#known.get(path);
    if (known?.savedAt === savedAt) {
      return known;
    }
    // A replay that this cannot read may still open in the game.
    const header = await readHeader(path).catch(() => null);
    // The servers write their own time in the replay, without its zone.
    if (header && (await this.#isDownloaded(path))) header.playedAt = savedAt;
    const replay = { name: nameOf(path), path, savedAt, header };
    // It may still be being written.
    if (header) this.#known.set(path, replay);
    return replay;
  }
}

interface File {
  path: string;
  savedAt: number;
}

async function filesOf(folder: string): Promise<File[]> {
  const names = await readdir(folder).catch(() => []);
  const replays = names.filter((name) => name.toLowerCase().endsWith(EXTENSION));
  const files = await Promise.all(
    replays.map(async (name) => {
      const path = join(folder, name);
      const details = await stat(path).catch(() => null);
      return details?.isFile() ? { path, savedAt: details.mtimeMs } : null;
    }),
  );
  return files.filter((file) => file !== null);
}

/** The game may give the whole path, in the form of Windows. */
export function nameOf(path: string): string {
  const name = win32.basename(basename(path));
  return name.toLowerCase().endsWith(EXTENSION) ? name.slice(0, -EXTENSION.length) : name;
}

async function readHeader(path: string): Promise<ReplayHeader> {
  const file = await open(path);
  try {
    const read = async (bytes: number) => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(bytes), 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    };
    const size = (await read(PREFIX_BYTES)).readInt32LE(0);
    if (size <= 0 || size > LARGEST_HEADER) {
      throw new Error("this is not a replay");
    }
    return parseHeader(await read(PREFIX_BYTES + size));
  } finally {
    await file.close();
  }
}
