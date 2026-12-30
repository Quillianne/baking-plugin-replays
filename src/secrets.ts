/** Texts that the app keeps locked. The published SDK has no name for them yet. */

import { BakingError, type Baking } from "@bakingcore/sdk";
import { Codes } from "./newer.ts";

const UNKNOWN_METHOD = -32601;

export interface Secrets {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** The app is too old, or the system keeps nothing. */
export class NoSecrets extends Error {
  readonly problem: "oldApp" | "noSecrets";

  constructor(problem: "oldApp" | "noSecrets") {
    super("the app cannot keep a secret");
    this.problem = problem;
  }
}

export function secretsOf(baking: Baking): Secrets {
  const ask = async <T>(method: string, input: Record<string, string>): Promise<T> => {
    try {
      return (await baking.request(`secrets.${method}`, input)) as T;
    } catch (error) {
      if (error instanceof BakingError && error.code === UNKNOWN_METHOD) throw new NoSecrets("oldApp");
      if (error instanceof BakingError && error.code === Codes.Unavailable) throw new NoSecrets("noSecrets");
      throw error;
    }
  };
  return {
    get: (key) => ask("get", { key }),
    set: (key, value) => ask("set", { key, value }),
    delete: (key) => ask("delete", { key }),
  };
}
