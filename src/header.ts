/**
 * Reads the beginning of a `.replay` file: its name, score, length, goals,
 * highlights and the statistics of its players.
 *
 * The format is not documented by the game. This follows what the community
 * knows of it, see https://docs.rs/boxcars. The game's updates often change the
 * rest of the file, and rarely this part.
 */

export interface ReplayHeader {
  /** Given by the player who saved it. */
  title: string | null;
  map: string | null;
  /** The identifier of the match, when the game wrote it. */
  guid: string | null;
  /** When it was played, by the clock of the PC that saved it. */
  playedAt: number | null;
  /** When it began, by the clock of the game's servers. Missing from old files. */
  startedAt: number | null;
  /** Such as `Online`, `Private`, `Tournament` or `Training`. */
  type: string | null;
  /** On the clock of the match, with overtime. Missing from old files. */
  secondsPlayed: number | null;
  /** The team that won, or `null` without one. */
  winner: number | null;
  /** Blue then orange. The game leaves out a score of zero. */
  score: [number, number];
  frames: number;
  framesPerSecond: number;
  goals: { frame: number; player: string; team: number }[];
  /** Frames that the game keeps as highlights, without the goals. It does not say of what. */
  highlights: number[];
  /** As they were at the end. */
  players: HeaderPlayer[];
}

export interface HeaderPlayer {
  name: string;
  /** As BakingCore writes it, without the last part: `Steam|76561198000000000`. */
  account: string | null;
  team: number;
  bot: boolean;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
}

/** The lists that are read. The others are skipped. */
const LISTS = ["Goals", "HighLights", "PlayerStats"];

type Value = number | bigint | string | Properties | Properties[];
type Properties = Map<string, Value>;

/** Bytes to read before the header: its size, then a checksum. */
export const PREFIX_BYTES = 8;

export function parseHeader(file: Buffer): ReplayHeader {
  const reader = new Reader(file, PREFIX_BYTES);
  const major = reader.int();
  const minor = reader.int();
  if (major > 865 && minor > 17) {
    reader.int();
  }
  reader.text();
  const found = reader.properties();

  const epoch = found.get("MatchStartEpoch");
  const score: [number, number] = [number(found, "Team0Score"), number(found, "Team1Score")];

  const goals = list(found, "Goals").map((goal) => ({
    frame: number(goal, "frame"),
    player: text(goal, "PlayerName") ?? "",
    team: number(goal, "PlayerTeam"),
  }));
  return {
    title: text(found, "ReplayName"),
    map: text(found, "MapName"),
    guid: text(found, "MatchGUID"),
    playedAt: date(text(found, "Date")),
    startedAt: typeof epoch === "bigint" && epoch > 0n ? Number(epoch) * 1000 : null,
    type: text(found, "MatchType"),
    secondsPlayed: number(found, "TotalSecondsPlayed") || null,
    winner: winner(found, score),
    score,
    frames: number(found, "NumFrames"),
    framesPerSecond: number(found, "RecordFPS") || 30,
    goals,
    highlights: list(found, "HighLights")
      .map((highlight) => number(highlight, "frame"))
      .filter((frame) => !goals.some((goal) => goal.frame === frame)),
    players: list(found, "PlayerStats").map((player) => ({
      name: text(player, "Name") ?? "",
      account: account(player),
      team: number(player, "Team"),
      bot: number(player, "bBot") === 1,
      score: number(player, "Score"),
      goals: number(player, "Goals"),
      assists: number(player, "Assists"),
      saves: number(player, "Saves"),
      shots: number(player, "Shots"),
    })),
  };
}

/** The score does not tell it when a team gave up, or when the match was not finished. */
function winner(found: Properties, [blue, orange]: [number, number]): number | null {
  const told = found.get("WinningTeam");
  if (typeof told === "number") return told === 0 || told === 1 ? told : null;
  // Like the scores, the game leaves out a zero, which is the blue team.
  if (found.get("bForfeit") === 1) return 0;
  return blue === orange ? null : blue > orange ? 0 : 1;
}

function number(from: Properties, key: string): number {
  const value = from.get(key);
  return typeof value === "number" ? value : 0;
}

function text(from: Properties, key: string): string | null {
  const value = from.get(key);
  return typeof value === "string" && value !== "" ? value : null;
}

function list(from: Properties, key: string): Properties[] {
  const value = from.get(key);
  return Array.isArray(value) ? value : [];
}

/** Written as `2026-12-28 21-14-05`, or with colons in some versions. */
function date(value: string | null): number | null {
  const parts = value?.match(/^(\d{4})-(\d\d)-(\d\d)[ T:](\d\d)[-:](\d\d)(?:[-:](\d\d))?/);
  if (!parts) return null;
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = parts
    .slice(1)
    .map((part) => Number(part ?? 0));
  return new Date(year, month - 1, day, hour, minute, second).getTime();
}

function account(player: Properties): string | null {
  const platform = text(player, "Platform")?.replace(/^OnlinePlatform_/, "");
  if (!platform) return null;
  const id = player.get("PlayerID");
  const epic = id instanceof Map ? text(id, "EpicAccountId") : null;
  if (epic) return `${platform}|${epic}`;
  const inside = id instanceof Map ? id.get("Uid") : undefined;
  const number = player.get("OnlineID") || inside;
  return typeof number === "bigint" && number !== 0n ? `${platform}|${number}` : null;
}

class Reader {
  readonly #file: Buffer;
  #at: number;

  constructor(file: Buffer, at: number) {
    this.#file = file;
    this.#at = at;
  }

  int(): number {
    return this.#file.readInt32LE(this.#skip(4));
  }

  /** The length counts the final zero. It is negative for UTF-16. */
  text(): string {
    const length = this.int();
    const bytes = length < 0 ? -length * 2 : length;
    const start = this.#skip(bytes);
    const encoding = length < 0 ? "utf16le" : "latin1";
    return this.#file.toString(encoding, start, start + bytes).replace(/\0+$/, "");
  }

  /**
   * Each value comes with its size, so those that are of no use here are skipped
   * without knowing their format, which changes with the game.
   */
  properties(): Properties {
    const found: Properties = new Map();
    for (let key = this.text(); key !== "None"; key = this.text()) {
      const type = this.text();
      const size = this.int();
      this.#skip(4);
      const value = this.#value(key, type, size);
      if (value !== undefined) {
        found.set(key, value);
      }
    }
    return found;
  }

  #value(key: string, type: string, size: number): Value | undefined {
    switch (type) {
      case "IntProperty":
        return this.int();
      case "FloatProperty":
        return this.#file.readFloatLE(this.#skip(4));
      case "QWordProperty":
        return this.#file.readBigUInt64LE(this.#skip(8));
      case "StrProperty":
      case "NameProperty":
        return this.text();
      case "ArrayProperty":
        if (LISTS.includes(key)) {
          const list: Properties[] = [];
          for (let left = this.int(); left > 0; left--) {
            list.push(this.properties());
          }
          return list;
        }
        break;
      // The size leaves out what comes before the value of these two, and a boolean.
      case "BoolProperty":
        return this.#file.readUInt8(this.#skip(1));
      case "StructProperty": {
        this.text();
        if (key !== "PlayerID") break;
        const end = this.#at + size;
        const fields = this.properties();
        this.#at = end;
        return fields;
      }
      case "ByteProperty": {
        const kind = this.text();
        // Old replays give the value alone.
        if (kind === "OnlinePlatform_Steam" || kind === "OnlinePlatform_PS4") {
          return kind;
        }
        // A plain number has no name for its values.
        if (kind === "None") break;
        return this.text();
      }
    }
    this.#skip(size);
    return undefined;
  }

  /** Moves forward, and gives the position before that. */
  #skip(bytes: number): number {
    const start = this.#at;
    if (bytes < 0 || start + bytes > this.#file.length) {
      throw new Error("the header is cut short");
    }
    this.#at = start + bytes;
    return start;
  }
}
