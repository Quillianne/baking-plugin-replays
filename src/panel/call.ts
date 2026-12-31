/** Asks the process of the plugin, and says on the page why it could not. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, type Inputs } from "../contract.ts";
import { find } from "./page.ts";
import { text } from "./text.ts";

const PROBLEM_MS = 6_000;

export type Call = <Name extends keyof Inputs, Output = unknown>(
  name: Name,
  input: Inputs[Name],
) => Promise<Output | undefined>;

export function caller(baking: Baking): Call {
  return async <Name extends keyof Inputs, Output>(name: Name, input: Inputs[Name]) => {
    try {
      return await baking.call<Output>(`${CONTRACT}/${name}`, input, { timeoutMs: 40_000 });
    } catch (error) {
      showProblem(text.failed(error instanceof Error ? error.message : String(error)));
      return undefined;
    }
  };
}

let problemTimer = 0;
export function showProblem(problem: string): void {
  find("problem").textContent = problem;
  clearTimeout(problemTimer);
  problemTimer = window.setTimeout(() => (find("problem").textContent = ""), PROBLEM_MS);
}
