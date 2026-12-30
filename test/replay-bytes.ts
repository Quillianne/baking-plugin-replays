/** Writes the beginning of a `.replay` file as the game does, for the tests. */

import type { HeaderPlayer } from "../src/header.ts";

type Property = [key: string, type: string, value: number | string | boolean | Property[][] | Struct];

interface Struct {
  struct: string;
  properties: Property[];
}

export interface Sample {
  title?: string;
  guid?: string;
  date?: string;
  /** Milliseconds since 1970. */
  startedAt?: number;
  type?: string;
  seconds?: number;
  /** As the game writes it: -1 when the match was not finished. */
  winner?: number;
  forfeit?: boolean;
  score?: [number, number];
  frames?: number;
  goals?: { frame: number; player: string; team: number }[];
  highlights?: number[];
  players?: HeaderPlayer[];
}

export function replayBytes({
  title,
  guid,
  date,
  startedAt,
  type,
  seconds,
  winner,
  forfeit,
  score = [0, 0],
  frames = 9000,
  goals = [],
  highlights = [],
  players = [],
}: Sample): Buffer {
  const properties: Property[] = [["TeamSize", "IntProperty", 2]];
  if (title !== undefined) {
    properties.push(["ReplayName", "StrProperty", title]);
  }
  if (guid !== undefined) properties.push(["MatchGUID", "StrProperty", guid]);
  if (date !== undefined) properties.push(["Date", "StrProperty", date]);
  if (startedAt !== undefined) properties.push(["MatchStartEpoch", "QWordProperty", startedAt / 1000]);
  if (type !== undefined) properties.push(["MatchType", "NameProperty", type]);
  if (seconds !== undefined) properties.push(["TotalSecondsPlayed", "FloatProperty", seconds]);
  // The game leaves out a zero.
  if (winner) properties.push(["WinningTeam", "IntProperty", winner]);
  if (forfeit) properties.push(["bForfeit", "BoolProperty", true]);
  score.forEach((value, team) => {
    if (value > 0) properties.push([`Team${team}Score`, "IntProperty", value]);
  });
  properties.push(
    [
      "Goals",
      "ArrayProperty",
      goals.map(({ frame, player, team }) => [
        ["frame", "IntProperty", frame],
        ["PlayerName", "StrProperty", player],
        ["PlayerTeam", "IntProperty", team],
      ]),
    ],
    [
      "HighLights",
      "ArrayProperty",
      // The game counts the goals among them.
      [...goals.map(({ frame }) => frame), ...highlights].map((frame) => [
        ["frame", "IntProperty", frame],
        ["CarName", "NameProperty", "Car_TA_1"],
      ]),
    ],
    [
      "PlayerStats",
      "ArrayProperty",
      players.map(({ name, account, team, bot, score, goals, assists, saves, shots }) => {
        const [platform = "Unknown", id = "0"] = account?.split("|") ?? [];
        return [
        [
          "PlayerID",
          "StructProperty",
          {
            struct: "UniqueNetId",
            properties: [
              ["Uid", "QWordProperty", 0],
              ["EpicAccountId", "StrProperty", platform === "Epic" ? id : ""],
              ["Dummy", "ByteProperty", 0],
              ["Platform", "ByteProperty", `OnlinePlatform_${platform}`],
            ],
          },
        ],
        ["Platform", "ByteProperty", `OnlinePlatform_${platform}`],
        ["OnlineID", "QWordProperty", platform === "Epic" ? 0 : Number(id)],
        ["Name", "StrProperty", name],
        ["Team", "IntProperty", team],
        ["Score", "IntProperty", score],
        ["Goals", "IntProperty", goals],
        ["Assists", "IntProperty", assists],
        ["Saves", "IntProperty", saves],
        ["Shots", "IntProperty", shots],
        ["bBot", "BoolProperty", bot],
      ];
      }),
    ],
    ["RecordFPS", "FloatProperty", 30],
    ["MapName", "NameProperty", "Stadium_P"],
    ["NumFrames", "IntProperty", frames],
  );
  const header = Buffer.concat([
    int(868),
    int(32),
    int(10),
    text("TAGame.Replay_Soccar_TA"),
    list(properties),
  ]);
  // The rest of the file is of no interest here.
  return Buffer.concat([int(header.length), int(0), header, Buffer.alloc(64, 7)]);
}

function int(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);
  return bytes;
}

function text(value: string): Buffer {
  // The game uses UTF-16 when a character needs it.
  const wide = /[^\x00-\xff]/.test(value);
  const bytes = Buffer.from(`${value}\0`, wide ? "utf16le" : "latin1");
  return Buffer.concat([int(wide ? -bytes.length / 2 : bytes.length), bytes]);
}

function list(properties: Property[]): Buffer {
  const all = properties.map(([key, type, value]) =>
    Buffer.concat([text(key), text(type), ...content(type, value)]),
  );
  return Buffer.concat([...all, text("None")]);
}

/** The size, a number that is always zero here, then the value. */
function content(type: string, value: Property[2]): Buffer[] {
  // What comes before the value of some types is not in their size.
  const sized = (bytes: Buffer, before: Buffer = Buffer.alloc(0)) => [
    int(bytes.length),
    int(0),
    before,
    bytes,
  ];
  if (Array.isArray(value)) {
    return sized(Buffer.concat([int(value.length), ...value.map(list)]));
  }
  if (typeof value === "object") {
    return sized(list(value.properties), text(value.struct));
  }
  switch (type) {
    case "FloatProperty": {
      const bytes = Buffer.alloc(4);
      bytes.writeFloatLE(Number(value));
      return sized(bytes);
    }
    case "QWordProperty": {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(BigInt(Number(value)));
      return sized(bytes);
    }
    case "BoolProperty":
      return sized(Buffer.alloc(0), Buffer.from([value ? 1 : 0]));
    case "ByteProperty":
      // A plain number has no name for its values.
      return typeof value === "number"
        ? sized(Buffer.from([value]), text("None"))
        : sized(text(String(value)), text("OnlinePlatform"));
    case "IntProperty":
      return sized(int(Number(value)));
    default:
      return sized(text(String(value)));
  }
}
