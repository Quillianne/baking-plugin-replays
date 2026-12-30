/** Calls the decoder of `decoder/`. */

interface Exports {
  memory: WebAssembly.Memory;
  alloc(size: number): number;
  run(file: number, size: number): number;
  run_measure(file: number, size: number): number;
}

export interface Told<T> {
  story: T;
  memory: WebAssembly.Memory;
  /** Where the numbers that follow the text start, in bytes. */
  numbers: number;
}

/** A new memory each time, which goes away as a whole. */
export async function tell<T extends object>(
  module: WebAssembly.Module,
  name: "run" | "run_measure",
  file: Uint8Array,
): Promise<Told<T>> {
  const { exports } = await WebAssembly.instantiate(module, {});
  const { memory, alloc, ...functions } = exports as unknown as Exports;
  const start = alloc(file.length);
  new Uint8Array(memory.buffer).set(file, start);
  const answer = functions[name](start, file.length);
  const size = new DataView(memory.buffer).getUint32(answer, true);
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, answer + 4, size));
  const story = JSON.parse(text) as T | { error: string };
  if ("error" in story) throw new Error(story.error as string);
  return { story, memory, numbers: Math.ceil((answer + 4 + size) / 4) * 4 };
}
