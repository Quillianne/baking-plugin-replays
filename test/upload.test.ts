import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import type { SavedReplay } from "../src/folders.ts";
import type { ReplayHeader } from "../src/header.ts";
import { BadKey, Ballchasing, NotTaken } from "../src/upload/ballchasing.ts";
import { Uploader, type Tools } from "../src/upload/uploader.ts";

async function site(context: TestContext, answer: RequestListener): Promise<Ballchasing> {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  return new Ballchasing(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

test("sends the file with the key and the visibility", async (context) => {
  let seen = "";
  const ballchasing = await site(context, async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    seen = `${request.method} ${request.url} ${request.headers.authorization}\n${body}`;
    response.writeHead(201).end(JSON.stringify({ id: "abc-1", location: "https://elsewhere.org/" }));
  });
  const url = await ballchasing.send("key", "Final", Buffer.from("content"), "unlisted");
  assert.equal(url, "https://ballchasing.com/replay/abc-1");
  assert.match(seen, /^POST \/v2\/upload\?visibility=unlisted key\n/);
  assert.match(seen, /name="file"; filename="Final.replay"[^]*content/);
});

test("knows a replay that is already there, a bad key, a refusal and a failure", async (context) => {
  let status = 409;
  const ballchasing = await site(context, (request, response) => {
    request.resume();
    response.writeHead(status).end(JSON.stringify({ id: "abc", error: "duplicate replay" }));
  });
  const send = () => ballchasing.send("key", "a", Buffer.from("a"), "private");
  assert.equal(await send(), "https://ballchasing.com/replay/abc");
  status = 401;
  await assert.rejects(ballchasing.check("key"), BadKey);
  status = 400;
  await assert.rejects(send(), NotTaken);
  status = 429;
  await assert.rejects(send(), (error) => !(error instanceof BadKey) && !(error instanceof NotTaken));
});

const saved = (name: string, header: object | null = {}): SavedReplay => ({
  name, path: `/${name}`, savedAt: 0, header: header as ReplayHeader | null,
});

async function bench(changes: Partial<Tools> = {}) {
  const replays = [saved("old")];
  const sent: string[] = [];
  const secrets = new Map<string, string>();
  const stored = new Map<string, unknown>();
  const tools: Tools = {
    site: {
      check: async (key) => {
        if (key !== "good") throw new BadKey();
      },
      send: async (_, name, __, visibility) => (sent.push(`${name} ${visibility}`), `https://ballchasing.com/replay/${name}`),
    },
    secrets: {
      get: async (key) => secrets.get(key) ?? null,
      set: async (key, value) => void secrets.set(key, value),
      delete: async (key) => void secrets.delete(key),
    },
    storage: {
      get: async (key) => structuredClone(stored.get(key)) ?? null,
      set: async (key, value) => void stored.set(key, structuredClone(value)),
    },
    replays: async () => [...replays],
    find: async (name) => replays.find((replay) => replay.name === name) ?? null,
    contents: async () => Buffer.from("content"),
    isPlaying: () => false,
    changed: () => {},
    warn: () => {},
    between: 0,
    ...changes,
  };
  const uploader = new Uploader(tools);
  await uploader.start();
  return { uploader, tools, replays, sent, secrets, stored };
}

test("sends nothing while it is off or without a key", async () => {
  const { uploader, sent, replays } = await bench();
  replays.unshift(saved("new"));
  await uploader.look();
  await uploader.send("new");
  await uploader.configure({ key: "good" });
  await uploader.look();
  assert.deepEqual(sent, []);
});

test("sends what comes after it was turned on, once, and the others by hand", async () => {
  const { uploader, sent, replays, secrets, stored } = await bench();
  await uploader.configure({ enabled: true, key: " good " });
  assert.equal(secrets.get("ballchasing"), "good");
  assert.ok(!JSON.stringify([...stored]).includes("good"));
  replays.unshift(saved("second"), saved("first"), saved("being written", null));
  await uploader.look();
  await uploader.look();
  assert.deepEqual(sent, ["first private", "second private"]);
  await uploader.configure({ visibility: "public" });
  await uploader.send("old");
  assert.equal(sent.at(-1), "old public");
  assert.equal(uploader.state.links.old, "https://ballchasing.com/replay/old");
});

test("waits for the end of a match", async () => {
  let isPlaying = true;
  const { uploader, sent, replays } = await bench({ isPlaying: () => isPlaying });
  await uploader.configure({ enabled: true, key: "good" });
  replays.unshift(saved("new"));
  await uploader.look();
  assert.deepEqual(sent, []);
  isPlaying = false;
  await uploader.look();
  assert.deepEqual(sent, ["new private"]);
});

test("does not insist after a failure, and skips what the site refuses", async () => {
  const { uploader, tools, replays, sent } = await bench();
  await uploader.configure({ enabled: true, key: "good" });
  replays.unshift(saved("b"), saved("a"));
  const { send } = tools.site;
  tools.site = { ...tools.site, send: () => Promise.reject(new Error("no network")) };
  await uploader.look();
  assert.equal(uploader.state.problem, "network");
  tools.site = {
    ...tools.site,
    send: (key, name, file, visibility) => (name === "a" ? Promise.reject(new NotTaken()) : send(key, name, file, visibility)),
  };
  await uploader.look();
  assert.deepEqual(sent, []);
  await uploader.look(Date.now() + 600_000);
  assert.deepEqual(sent, ["b private"]);
  assert.equal(uploader.state.links.a, undefined);
});

test("refuses a bad key, and forgets it when asked", async () => {
  const { uploader, secrets } = await bench();
  await uploader.configure({ enabled: true, key: "bad" });
  assert.deepEqual([uploader.state.hasKey, uploader.state.problem, secrets.size], [false, "key", 0]);
  await uploader.configure({ key: "good" });
  assert.deepEqual([uploader.state.hasKey, uploader.state.problem], [true, null]);
  await uploader.configure({ key: "" });
  assert.deepEqual([uploader.state.hasKey, secrets.size], [false, 0]);
});
