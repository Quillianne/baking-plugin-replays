/** The app refuses the functions that the contract does not name, only once they are called. */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("the contract names every function, and opens the right ones to other PCs", async () => {
  const main = await read("../src/main.ts");
  const { functions } = JSON.parse(await read("../contracts/replays.json"));
  const handled = [...main.matchAll(/\bhandle\("(\w+)"/g), ...main.matchAll(/\$\{CONTRACT\}\/(\w+Here)`/g)].map(([, name]) => name!);
  assert.ok(handled.length > 10);
  assert.deepEqual(handled.filter((name) => !(name in functions)), []);
  const remote = Object.keys(functions).filter((name) => functions[name].remote);
  assert.deepEqual(remote.sort(), handled.filter((name) => name.endsWith("Here")).sort());
});
