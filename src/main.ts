import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BakingError, connect, type Caller } from "@bakingcore/sdk";
import { ACCOUNTS, Accounts, type List } from "./accounts.ts";
import { Camera, type Me } from "./camera.ts";
import { downloads } from "./download/index.ts";
import { CONTRACT, THIS_PC, type Analysis, type Answer, type Clues, type Found, type Inputs, type Progress, type ReplayInfo, type Settings } from "./contract.ts";
import { decode } from "./decode.ts";
import { Desk, problemOf } from "./desk.ts";
import { ReplayFolders, documentFolders, gameFolders, lastUsed } from "./folders.ts";
import { keysOf, press } from "./keys.ts";
import type { Answers } from "./matching.ts";
import { Measurer } from "./measure.ts";
import { Codes, callThere, openPage, propose } from "./newer.ts";
import { ownHandler } from "./own.ts";
import { PlayedMatches } from "./played.ts";
import { Progression } from "./progress.ts";
import { Shelf } from "./shelf.ts";
import { uploads } from "./upload/index.ts";

/** The page draws again this often at most during a match. */
const PUBLISH_EVERY = 1_000;
const KEYS_EVERY = 250;
const CAMERA_EVERY = 200;
const NAMES_EVERY = 60_000;
const PLAYED_EVERY = 10_000;
/** Where an account is looked for. */
const SEARCHED = 1_000;
/** While the user of another PC is asked, and while it is away. */
const RETRY_EVERY = 3_000;
const READ_TIMEOUT = 30_000;

const baking = await connect();
const report = (error: Error) => baking.log.error(error.message);

const data = process.env.BAKING_DATA;
const downloaded = data ? join(data, "downloaded") : null;
const ofGame = gameFolders(await documentFolders());
const folders = new ReplayFolders(
  [...ofGame, ...(downloaded ? [downloaded] : [])],
  downloaded,
);
const decoder = await WebAssembly.compile(await readFile(new URL("decoder.wasm", import.meta.url)));
const measurer = new Measurer(
  decoder,
  new URL("measurer.js", import.meta.url),
  data ? join(data, "measures") : null,
);
const shelf = new Shelf(
  folders,
  (file) => decode(decoder, file),
  measurer,
  (message) => baking.log.warn(message),
);

/** Turns what the user can solve into a value, since only messages reach the caller. */
async function answer<T>(value: Promise<T>): Promise<Answer<T>> {
  try {
    return { value: await value, problem: null };
  } catch (error) {
    const problem = error instanceof BakingError ? problemOf(error.code, Codes) : null;
    if (problem === null) throw error;
    return { value: null, problem };
  }
}

/** The same function of this plugin, on the PC of the game. */
function there<T>(name: "list" | "read" | "find" | "path" | "progress" | "startsOnMe", input: object, source: string): Promise<T> {
  return callThere<T>(baking, `${CONTRACT}/${name}Here`, input, source, READ_TIMEOUT);
}

const list = (source: string) =>
  answer(source === THIS_PC ? shelf.list() : there<ReplayInfo[]>("list", {}, source));
const read = (source: string, name: string, quick = false) =>
  answer(source === THIS_PC ? shelf.read(name, quick) : there<Analysis>("read", { name, quick }, source));
const find = (source: string, match: Clues, answers: Answers | null) =>
  answer(
    source === THIS_PC
      ? shelf.find(match, answers)
      : there<Found>("find", { match, answers }, source),
  );

const camera = new Camera(
  {
    send: (command, source) => baking.game.send(command, source),
    remember: (accounts) => {
      baking.storage.set("accounts", accounts).catch(report);
      publishSettings();
    },
    put: (source) => {
      baking.publish(`${CONTRACT}/cameraPut`, { source, at: Date.now() }).catch(report);
    },
  },
  (await baking.storage.get<Partial<Settings>>("settings")) ?? {},
  (await baking.storage.get<Me[]>("accounts")) ?? [],
);
function publishSettings(): void {
  baking
    .publish(`${CONTRACT}/settings`, { ...camera.settings, knowsMe: camera.knowsMe })
    .catch(report);
}

const accounts = new Accounts({
  call: (name, account) => baking.call(`${ACCOUNTS}/${name}`, account),
  own: () => camera.accounts,
  replays: () => folders.list(SEARCHED),
  replay: (name) => folders.find(name),
  changed: (mine) => {
    camera.give(mine);
    void publishPlayed().catch(report);
    void accounts.name().catch(report);
  },
  warn: (message) => baking.log.warn(message),
});
baking.watch<List>(`${ACCOUNTS}/list`, (list) => void accounts.receive(list).catch(report));

const desk = new Desk({
  send: (command, source) => baking.game.send(command, source),
  read,
  changed: () => publishSoon(),
  opened: (source) => {
    // This plugin on another PC does it for its own user.
    if (source === THIS_PC) camera.opens(source, null);
  },
  moved: (source, player, team) => camera.moment(source, player, team),
});

const progression = new Progression({
  folders,
  measurer,
  accounts: () => camera.accounts,
  isPlaying: () => desk.isPlaying(THIS_PC),
  warn: (message) => baking.log.warn(message),
});

const played = new PlayedMatches({
  folders,
  decode: (file) => decode(decoder, file),
  accounts: () => camera.accounts,
  warn: (message) => baking.log.warn(message),
});

let playedMark = "";
let playedRevision = 0;
/** The user may also say that another account is theirs. */
async function publishPlayed(): Promise<void> {
  const mark = JSON.stringify([await folders.mark(), camera.accounts]);
  if (mark === playedMark) return;
  playedMark = mark;
  // Goes up even if the clock of the PC goes back.
  playedRevision = Math.max(Date.now(), playedRevision + 1);
  await baking.publish(`${CONTRACT}/playedRevision`, playedRevision);
}

let publishedAt = 0;
let waiting: NodeJS.Timeout | undefined;
let published = "";
function publishSoon(): void {
  waiting ??= setTimeout(
    () => {
      waiting = undefined;
      publishedAt = Date.now();
      const { shown } = desk;
      const text = JSON.stringify(shown);
      if (text === published) return;
      published = text;
      baking.publish(`${CONTRACT}/shown`, shown).catch(report);
    },
    // At once when the user waits for it.
    desk.shown.kind === "live" ? Math.max(publishedAt + PUBLISH_EVERY - Date.now(), 0) : 0,
  );
}

let shownFigures = "";
function publishFigures(): void {
  const { figures } = desk;
  const text = JSON.stringify(figures);
  if (text === shownFigures) return;
  shownFigures = text;
  baking.publish(`${CONTRACT}/figures`, figures).catch(report);
}

let shownKeys = "";
function publishKeys(): void {
  const looks = keysOf(desk);
  const text = JSON.stringify(looks);
  if (text === shownKeys) return;
  shownKeys = text;
  baking.publish(`${CONTRACT}/keys`, looks).catch(report);
}

function handle<Name extends keyof Inputs>(
  name: Name,
  action: (input: Inputs[Name], caller: Caller) => unknown,
): void {
  baking.handle<Inputs[Name]>(`${CONTRACT}/${name}`, action);
}

/** Of a replay that is not in the folder of the game. */
async function pathOf(source: string, name: string): Promise<string | null> {
  if (source === THIS_PC) return downloaded && folders.pathIn(downloaded, name);
  // The plugin there may be older, and then has no such replay.
  return there<string | null>("path", { name }, source).catch(() => null);
}

function startsOnMe(source: string): boolean | null {
  const game = [...desk.games()].find((game) => game.source === source);
  return camera.startsOnMe(source, game?.match ?? null, game?.replay ?? null);
}

// Asked by this plugin on another PC, or by any plugin there that may use this one.
baking.handle(`${CONTRACT}/listHere`, () => shelf.list());
baking.handle<{ name: string; quick?: boolean }>(`${CONTRACT}/readHere`, ({ name, quick }) =>
  shelf.read(name, quick),
);
baking.handle<{ match: Clues; answers: Answers | null }>(`${CONTRACT}/findHere`, (input) =>
  shelf.find(input.match, input.answers),
);

baking.handle(`${CONTRACT}/progressHere`, () => progression.read());
baking.handle<{ name: string }>(`${CONTRACT}/pathHere`, ({ name }) => pathOf(THIS_PC, name));
baking.handle(`${CONTRACT}/startsOnMeHere`, () => startsOnMe(THIS_PC));

handle("list", (input) => list(input?.source ?? THIS_PC));
handle("read", ({ source = THIS_PC, name, quick }) => read(source, name, quick));
handle("find", async ({ source = THIS_PC, match }) =>
  find(source, match, await baking.storage.get<Answers>(`answer ${match.key}`)),
);
handle("progress", (input) => {
  const source = input?.source ?? THIS_PC;
  return answer(source === THIS_PC ? progression.read() : there<Progress>("progress", {}, source));
});
handle("played", () => played.list());
handle("playedMatch", ({ name }) => played.read(name));
handle("answer", async ({ key, name, yes }) => {
  const known = (await baking.storage.get<Answers>(`answer ${key}`)) ?? { yes: null, no: [] };
  const next: Answers = yes
    ? { yes: name, no: known.no.filter((other) => other !== name) }
    : { yes: known.yes === name ? null : known.yes, no: [...new Set([...known.no, name])] };
  await baking.storage.set(`answer ${key}`, next);
});
handle("propose", async ({ source }) => {
  const asked = await answer(propose(baking, source));
  if (asked.problem === null) desk.asked(source);
  return { problem: asked.problem };
});
handle("open", async ({ source = THIS_PC, name, evenPlaying = false }) => {
  if (!evenPlaying && desk.isPlaying(source)) return { opened: false, playing: true, problem: null };
  // Its name is enough for the game, which finds the file by itself in its own folder.
  const path = await pathOf(source, name);
  const Data = path ? { Path: path } : { FileName: name };
  const sent = await answer(baking.game.send({ Command: "LoadReplay", Data }, source));
  if (sent.problem === null) camera.opens(source, name);
  return { opened: sent.problem === null, playing: false, problem: sent.problem };
});
handle("show", async ({ source = THIS_PC, name, analysis, open = true }) => {
  if (name !== undefined) desk.choose({ source, name });
  else if (analysis) desk.choose({ source, analysis });
  if (open) await openPage(baking, "analysis");
});
handle("seen", ({ source = THIS_PC, key }) => desk.seen(key, source));
handle("follow", () => desk.choose(null));
handle("go", ({ seconds, ...moment }) => desk.go(seconds, moment));
handle("startsOnMe", (input) => {
  const source = input?.source ?? THIS_PC;
  const here = startsOnMe(source);
  // Over there, the replay may also start on the user of that PC.
  if (source === THIS_PC || here) return { value: here, problem: null };
  return answer(there<boolean | null>("startsOnMe", {}, source));
});
handle("configure", async (changes) => {
  camera.settings = { ...camera.settings, ...changes };
  publishSettings();
  await baking.storage.set("settings", camera.settings);
});
handle("pressKey", ({ key }) => press(desk, key));

const own = ownHandler(baking);
own("matchPlayers", ({ name }) => accounts.playersOf(name));
own("thatIsMe", ({ name, player, team }) => accounts.propose(name, { name: player, team }));

await baking.publish(`${CONTRACT}/shown`, desk.shown);
await baking.publish(`${CONTRACT}/cameraPut`, null);
publishKeys();
publishFigures();
publishSettings();
await publishPlayed();
setInterval(() => void publishPlayed().catch(report), PLAYED_EVERY);
baking.game.onSources((sources) => {
  desk.follow(sources);
  // The PC that was away may be back.
  void desk.retry().catch(report);
});
baking.game.onState(
  (state, source) => {
    if (source === THIS_PC) camera.learn(state);
    desk.update(state, source);
  },
  { source: "all", maxRate: 10 },
);
baking.game.onEvent((event, source) => desk.event(event, source), { source: "all" });
setInterval(publishKeys, KEYS_EVERY);
setInterval(publishFigures, PUBLISH_EVERY);
setInterval(() => {
  for (const { source, match, replay } of desk.games()) camera.follow(source, match, replay);
}, CAMERA_EVERY);
// The replay that has the name may come later.
setInterval(() => void accounts.name().catch(report), NAMES_EVERY);
setInterval(() => void desk.retry().catch(report), RETRY_EVERY);
if (downloaded) {
  await downloads(baking, downloaded, {
    saved: () => shelf.identifiers(),
    doubles: () => shelf.doubles(),
    gameFolder: () => lastUsed(ofGame),
    linked: (account) => void accounts.linked(account).catch(report),
    placed: (names) => (folders.dated = new Set(names.map((name) => name.toLowerCase()))),
  });
}
await uploads(baking, folders, () => desk.isPlaying(THIS_PC));
await baking.ready();
