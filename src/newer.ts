/** What the app does and the published SDK has no name for yet. */

import { ErrorCode, type Baking } from "@bakingcore/sdk";

export const Codes = { ...ErrorCode, RefusedThere: 8, MissingThere: 9 } as const;

/** Calls the plugin of the PC where this game runs. */
export async function callThere<T>(
  baking: Baking,
  item: string,
  input: object,
  source: string,
  timeoutMs: number,
): Promise<T> {
  return (await baking.request("functions.call", { item, input, source, timeoutMs })) as T;
}

/** Asks the user of another PC to install this plugin there, or to share it. */
export async function propose(baking: Baking, source: string): Promise<void> {
  await baking.request("pcs.propose", { source });
}

/** Shows a page of this plugin to the user. */
export async function openPage(baking: Baking, page: string): Promise<void> {
  await baking.request("pages.open", { page });
}
