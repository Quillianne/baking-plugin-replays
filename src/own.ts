import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, type Inputs } from "./contract.ts";

/** For what only the page of this plugin may ask: another one has no reason to. */
export function ownHandler(baking: Baking) {
  return <Name extends keyof Inputs>(name: Name, action: (input: Inputs[Name]) => unknown): void => {
    baking.handle<Inputs[Name]>(`${CONTRACT}/${name}`, (input, caller) => {
      if (`${caller.plugin}@1` !== CONTRACT) throw new Error("only for the page of this plugin");
      return action(input);
    });
  };
}
