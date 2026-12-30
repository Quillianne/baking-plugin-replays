/** Runs the decoder of `decoder/`, which reads the whole file. */

export interface DecodedPlayer {
  name: string;
  team: number | null;
  /** Points of the gauge that were used. */
  boost: number;
  /** In play with a car, and the sum of its speeds over them. */
  seconds: number;
  speeds: number;
}

export interface Decoded {
  frames: number;
  players: DecodedPlayer[];
  events: { frame: number; kind: string; player: number | null; other?: number }[];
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
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(size: number): number;
  run(file: number, size: number): number;
}

export class Decoder {
  readonly #module: Promise<WebAssembly.Module>;

  constructor(code: Uint8Array<ArrayBuffer>) {
    this.#module = WebAssembly.compile(code);
  }

  async decode(file: Uint8Array): Promise<Decoded> {
    // A new memory each time, which goes away as a whole.
    const { exports } = await WebAssembly.instantiate(await this.#module, {});
    const { memory, alloc, run } = exports as unknown as Exports;
    const start = alloc(file.length);
    new Uint8Array(memory.buffer).set(file, start);
    const answer = run(start, file.length);
    const size = new DataView(memory.buffer).getUint32(answer, true);
    const text = new TextDecoder().decode(new Uint8Array(memory.buffer, answer + 4, size));
    const story = JSON.parse(text) as Omit<Decoded, "ball" | "cars"> | { error: string };
    if ("error" in story) throw new Error(story.error);

    const numbers = Math.ceil((answer + 4 + size) / 4) * 4;
    const { frames, players } = story;
    const take = (at: number, length: number) =>
      new Float32Array(memory.buffer.slice(numbers + at * 4, numbers + (at + length) * 4));
    return {
      ...story,
      ball: take(0, frames * 6),
      cars: players.map((_, index) => take(frames * (6 + index * 3), frames * 3)),
    };
  }
}
