/** Reads the whole file. */

import { tell } from "./wasm.ts";

export interface DecodedPlayer {
  name: string;
  team: number | null;
  /** Points of the gauge that were used. */
  boost: number;
  /** In play with a car, and the sum of its speeds over them. */
  seconds: number;
  speeds: number;
  /** Counted by the game. `null` when its version does not. */
  demolitions: number | null;
  touches: number | null;
}

export interface Decoded {
  frames: number;
  players: DecodedPlayer[];
  /** The name of each team, blue then orange. `null` for the usual one. */
  teams: [string | null, string | null];
  events: { frame: number; kind: string; player: number | null; other?: number }[];
  /** As numbered by the game. */
  playlist: number | null;
  /** The clock of the match when it changes: the frame, its seconds, and whether this is overtime. */
  clock: [number, number, boolean][];
  /** In seconds, while the ball was in play. For each team when there are two. */
  playSeconds: number;
  /** The frames of each of these times: the first one, then the one after the last. */
  play: [number, number][];
  possession: [number, number];
  territory: [number, number];
  /** Six numbers for each frame: the place of the ball, then its speed. */
  ball: Float32Array;
  /** For each player, three numbers for each frame. Not a number when they have no car. */
  cars: Float32Array[];
  /** For each player, three numbers for each frame: how fast their car goes. */
  speeds: Float32Array[];
  /** For each player, one number for each frame: the percentage of their tank, or not a number. */
  boosts: Float32Array[];
}

export async function decode(module: WebAssembly.Module, file: Uint8Array): Promise<Decoded> {
  const { story, memory, numbers } = await tell<Omit<Decoded, "ball" | "cars" | "speeds" | "boosts">>(module, "run", file);
  const { frames, players } = story;
  const take = (at: number, length: number) =>
    new Float32Array(memory.buffer.slice(numbers + at * 4, numbers + (at + length) * 4));
  return {
    ...story,
    ball: take(0, frames * 6),
    cars: players.map((_, index) => take(frames * (6 + index * 3), frames * 3)),
    speeds: players.map((_, index) => take(frames * (6 + (players.length + index) * 3), frames * 3)),
    boosts: players.map((_, index) => take(frames * (6 + players.length * 6 + index), frames)),
  };
}
