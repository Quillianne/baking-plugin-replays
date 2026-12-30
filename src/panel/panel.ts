import { connect, type GameState, type SourceInfo, type Stop } from "@bakingcore/sdk";
import {
  CONTRACT,
  PATH,
  THIS_PC,
  type Analysis,
  type Answer,
  type Happening,
  type Inputs,
  type Presence,
  type ReplayInfo,
  type Settings,
  type Shown,
} from "../contract.ts";
import { clockAt } from "../clock.ts";
import { LEAD } from "../lead.ts";
import { EVENT_KINDS, PLAY_KINDS, highlights, isPlay, items, type Item, type ItemKind } from "./items.ts";
import { placesOf } from "../front.ts";
import { WHOLE, colorOf, drawFront, drawHeat, type Period } from "./map.ts";
import { create, find, option, teamColor, update } from "./page.ts";
import { prepareMe } from "./me.ts";
import { THEMES, playersOf, showCard, showTable, themesOf, type Sorting, type Theme } from "./players.ts";
import { showTeams } from "./teams.ts";
import { followDownload } from "./download.ts";
import { prepareProgress } from "./progress.ts";
import { followUpload } from "./upload.ts";
import { language, notice, text, translatePage } from "./text.ts";
import { showToolbar } from "./toolbar.ts";

const PROBLEM_MS = 6_000;

translatePage();
const baking = await connect();

let shown: Shown | null = null;
/** Changes with what is shown, so that nothing carries over to the next. */
let subject = "";
let selected: number | null = null;
let position: number | null = null;
/** The kinds that are not looked at. The plays came later than the others. */
const hidden = new Set<ItemKind>(
  (await baking.storage.get<ItemKind[]>("hiddenKinds")) ?? [
    ...((await baking.storage.get<ItemKind[]>("hidden")) ?? ["demolition"]),
    "duel",
    "pass",
  ],
);
/** The only player whose moments are shown, when there is one. */
let only = "";
let sources: SourceInfo[] = [];

async function call<Name extends keyof Inputs, Output = unknown>(
  name: Name,
  input: Inputs[Name],
): Promise<Output | undefined> {
  try {
    return await baking.call<Output>(`${CONTRACT}/${name}`, input, { timeoutMs: 40_000 });
  } catch (error) {
    showProblem(text.failed(error instanceof Error ? error.message : String(error)));
    return undefined;
  }
}

let problemTimer = 0;
function showProblem(problem: string): void {
  find("problem").textContent = problem;
  clearTimeout(problemTimer);
  problemTimer = window.setTimeout(() => (find("problem").textContent = ""), PROBLEM_MS);
}

// The moments

/** What the timeline shows, among what the user looks at. */
function listed(): Item[] {
  return shown?.analysis ? items(shown.analysis, hidden, only) : [];
}

/** `selected` is any event of the moment, which can grow during a match. */
const isSelected = ({ ids }: Item) => selected !== null && ids.includes(selected);

function length(): number {
  const { seconds = null, events = [] } = shown?.analysis ?? {};
  return Math.max(seconds ?? 0, events.at(-1)?.seconds ?? 0, 1);
}

/** On the clock of the match. */
const timeOf = (seconds: number) => clockAt(shown?.analysis ?? {}, seconds);

/** The game follows, when it shows this replay. */
function select(item: Item): void {
  selected = item.id;
  if (shown?.inGame) {
    void call("go", {
      seconds: item.start - LEAD,
      player: item.player,
      team: item.team,
    });
  } else if (shown?.kind === "replay") {
    position = item.seconds;
    requestMap();
  }
  showMoments();
}

function step(by: 1 | -1): void {
  const list = listed();
  const at = list.findIndex(isSelected);
  const current = selected === null ? null : (list[at] ?? everything().find(isSelected));
  // The one that is shown may not be among them, such as from the page of a player.
  const next =
    at >= 0 || !current
      ? current
        ? list[at + by]
        : by === 1
          ? list[0]
          : list.at(-1)
      : by === 1
        ? list.find(({ seconds }) => seconds > current.seconds)
        : list.findLast(({ seconds }) => seconds < current.seconds);
  if (next) select(next);
}

const everything = () => (shown?.analysis ? items(shown.analysis, new Set()) : []);

/** The same mark on the bar and in the nets. */
function mark(event: Pick<Happening, "seconds" | "team"> & { kind: ItemKind }, name: string, item: Item): HTMLButtonElement {
  const button = create("button", `mark ${event.kind}`);
  const title = `${timeOf(event.seconds)} ${name}`;
  button.title = title;
  button.setAttribute("aria-label", title);
  button.setAttribute("aria-pressed", String(isSelected(item)));
  button.style.setProperty("--team", teamColor(event.team));
  button.append(create("span"));
  button.onclick = () => select(item);
  return button;
}

const labels = ({ tags }: Item) => tags.map((tag) => create("span", "tag", text.tags[tag]));

/** One line for each, which goes to it. */
function showList(list: HTMLElement, all: Item[]): void {
  update(list, [all, all.map(({ seconds }) => timeOf(seconds))], () =>
    all.map((item) => {
      const button = create("button", `moment ${item.kind}`);
      button.style.setProperty("--team", teamColor(item.team));
      const words = create("span", "words");
      words.append(create("span", "", item.name), ...labels(item));
      button.append(create("strong", "", timeOf(item.seconds)), create("span", "sign"), words);
      button.onclick = () => select(item);
      button.dataset.id = String(item.id);
      const line = create("li");
      line.append(button);
      return line;
    }),
  );
  showSelected(list, all);
}

/** Without drawing the list again, so that the focus stays. */
function showSelected(list: HTMLElement, all: Item[]): void {
  const current = all.find(isSelected);
  for (const button of list.querySelectorAll<HTMLElement>("[data-id]")) {
    button.setAttribute("aria-pressed", String(button.dataset.id === String(current?.id)));
  }
}

function showMoments(): void {
  const list = listed();
  const total = length();
  const analysis = shown?.analysis;
  find("timeline").classList.toggle("two", list.some(({ kind }) => isPlay(kind)));
  find("marks").replaceChildren(
    ...list.map((item) => {
      const button = mark(item, item.name, item);
      button.classList.toggle("below", isPlay(item.kind));
      button.style.left = `${(item.seconds / total) * 100}%`;
      return button;
    }),
  );
  for (const net of [0, 1]) {
    find(`net-${net}`).replaceChildren(
      // Every one of them, since each has its own place.
      ...list.flatMap((item) =>
        item.events.flatMap((event) => {
          if (event.spot?.net !== net) return [];
          const button = mark(event, text.tell(event), item);
          // The buttons above already offer the same to the keyboard.
          button.tabIndex = -1;
          button.style.left = `${event.spot.x * 100}%`;
          button.style.bottom = `${event.spot.y * 100}%`;
          return [button];
        }),
      ),
    );
  }
  const current = list.find(isSelected) ?? (selected === null ? undefined : everything().find(isSelected));
  find("moment-time").textContent = timeOf(current?.seconds ?? position ?? 0);
  find("moment-name").textContent = current ? current.name : list.length ? "" : text.noMoment;
  find("moment-tags").replaceChildren(...(current ? labels(current) : []));
  const at = list.findIndex(isSelected);
  find<HTMLButtonElement>("previous").disabled = list.length === 0 || at === 0;
  find<HTMLButtonElement>("next").disabled = list.length === 0 || at === list.length - 1;
  showList(find("moments"), list);
  find("no-moment").hidden = list.length > 0;
  if (analysis) showHighlights(analysis);
  if (analysis && opened) showList(find("player-moments"), items(analysis, new Set(), opened));
  showPosition();
}

function showHighlights(analysis: Analysis): void {
  const all = highlights(analysis);
  const list = find("highlights");
  find("highlights-card").hidden = all.length === 0;
  update(list, [all, all.map(({ seconds }) => timeOf(seconds))], () =>
    all.map((item) => {
      const button = create("button", "moment");
      const words = create("span", "words");
      words.append(create("span", "", item.name), ...labels(item));
      button.style.setProperty("--team", teamColor(item.team));
      button.append(
        create("strong", "", timeOf(item.seconds)),
        create("span", "sign"),
        words,
        create("strong", "result", item.score),
      );
      button.classList.add(item.kind);
      button.onclick = () => select(item);
      button.dataset.id = String(item.id);
      const line = create("li");
      line.append(button);
      return line;
    }),
  );
  showSelected(list, all);
}

function showPosition(): void {
  const seconds = (shown?.kind === "live" ? length() : position) ?? 0;
  cursor.max = String(length());
  cursor.value = String(seconds);
  cursor.disabled = shown?.kind !== "replay";
  cursor.style.setProperty("--done", String(Math.min(seconds / length(), 1)));
  cursor.setAttribute("aria-valuetext", timeOf(seconds));
  if (selected === null) find("moment-time").textContent = timeOf(seconds);
}

const cursor = find<HTMLInputElement>("cursor");
cursor.setAttribute("aria-label", text.cursor);
/** The game takes a moment to go where the user went. */
const ARRIVES_MS = 1_500;
let heldUntil = 0;
const isHeld = () => heldUntil === Infinity;
cursor.oninput = () => {
  heldUntil = Infinity;
  position = Number(cursor.value);
  if (selected !== null) {
    selected = null;
    showMoments();
  } else showPosition();
  requestMap();
};
cursor.onchange = () => {
  heldUntil = Date.now() + ARRIVES_MS;
  requestMap();
  if (shown?.inGame) void call("go", { seconds: Number(cursor.value) });
};

find("previous").onclick = () => step(-1);
find("next").onclick = () => step(1);

for (const kind of [...EVENT_KINDS, ...PLAY_KINDS]) {
  const button = create("button", `chip ${kind}`);
  button.append(create("span"), text.kinds[kind], create("b"));
  button.dataset.kind = kind;
  button.setAttribute("aria-pressed", String(!hidden.has(kind)));
  button.onclick = () => {
    if (hidden.has(kind)) hidden.delete(kind);
    else hidden.add(kind);
    button.setAttribute("aria-pressed", String(!hidden.has(kind)));
    void baking.storage.set("hiddenKinds", [...hidden]);
    showMoments();
  };
  find("kinds").append(button);
}
const onlyOf = find<HTMLSelectElement>("only");
onlyOf.onchange = () => {
  only = onlyOf.value;
  showMoments();
};

/** How many of each there are, and who can be chosen. */
function showFilters({ events, plays = [], players }: Analysis): void {
  for (const button of find("kinds").querySelectorAll<HTMLElement>("[data-kind]")) {
    const count = [...events, ...plays].filter(({ kind }) => kind === button.dataset.kind).length;
    button.querySelector("b")?.replaceChildren(String(count));
    button.hidden = count === 0;
  }
  const names = players.filter(({ team }) => team === 0 || team === 1).map(({ name }) => name);
  if (!names.includes(only)) only = "";
  update(onlyOf, names, () => [option("", text.everybody), ...names.map((name) => option(name, name))]);
  onlyOf.value = only;
}

// The map

const mapOf = find<HTMLSelectElement>("map-of");
let mapChoices = "";
/** What the map shows now. */
let drawn = "";
let presence: Presence[] | null = null;
let presenceKey = "";

/** Both teams, rather than one of the presences. */
const BOTH = "both";
const LAST_SECONDS = 30;
const mapTime = find<HTMLSelectElement>("map-time");
mapTime.append(
  option("now", text.atCursor), option("match", text.wholeMatch), option("until", text.untilCursor), option("last", text.lastSeconds),
);
mapOf.setAttribute("aria-label", text.mapOf);
mapTime.setAttribute("aria-label", text.mapTime);
mapTime.value = "match";
mapTime.onchange = () => {
  // Without the game to follow, there would be nothing before the start.
  if (mapTime.value !== "match" && mapTime.value !== "now" && !position) {
    position = length();
    showPosition();
  }
  showMap();
};

let mapRequested = false;
/** At most once for each picture on the screen. */
function requestMap(): void {
  if (mapRequested || mapTime.value === "match") return;
  mapRequested = true;
  requestAnimationFrame(() => {
    mapRequested = false;
    showMap();
  });
}

function showMapChoices(analysis: Analysis): void {
  const live = analysis.presence.length === 0;
  const choices: [string, string][] = live
    ? [["all", text.everyone], ["0", text.blue], ["1", text.orange]]
    : analysis.presence.map(({ player, team }, index) => [
        String(index),
        player || (team === null ? text.ball : team === 0 ? text.blue : text.orange),
      ]);
  if (analysis.presence.some(({ team, path }) => team !== null && path)) {
    choices.splice(1, 0, [BOTH, text.bothTeams]);
  }
  const next = JSON.stringify(choices);
  if (next === mapChoices) return;
  mapChoices = next;
  const before = mapOf.value;
  mapOf.replaceChildren(...choices.map(([value, name]) => option(value, name)));
  if (choices.some(([value]) => value === before)) mapOf.value = before;
}

/** The part of the paths that the user looks at, in steps. */
function period(): Period {
  if (mapTime.value === "match") return WHOLE;
  const to = Math.ceil((position ?? 0) * PATH.perSecond);
  return [mapTime.value === "last" ? Math.max(to - LAST_SECONDS * PATH.perSecond, 0) : 0, to];
}

/** On the field, from 0 to 1, with its team. */
type Dot = [x: number, y: number, team: number | null];

function showMap(): void {
  const analysis = shown?.analysis;
  if (!analysis) return;
  const live = analysis.presence.length === 0;
  find("map-card").hidden = live && analysis.touches.length === 0 && shown?.kind === "replay";
  find("map-title").textContent = live ? text.mapLive : text.mapReplay;
  showMapChoices(analysis);
  const known = analysis.presence.some(({ path }) => path);
  mapTime.hidden = !known;
  if (!known) mapTime.value = "match";
  const both = !live && mapOf.value === BOTH;
  // One place at one time says nothing: only the front has this choice.
  for (const choice of mapTime.options) if (choice.value === "now") choice.hidden = choice.disabled = !both;
  if (!both && mapTime.value === "now") mapTime.value = "match";
  const instant = mapTime.value === "now";
  if (both) find("map-title").textContent = text.mapFront;
  find("map-note").textContent = live ? text.mapLiveNote : instant ? text.frontNote : text.frontTimeNote;
  find("map-note").hidden = !live && !both;

  find("heat").hidden = live;
  find("map-scale").hidden = live;
  // The page is told of every change in the game, and this takes some time to draw.
  if (analysis.presence !== presence) {
    presence = analysis.presence;
    presenceKey = JSON.stringify(presence);
  }
  const drawing = live ? "" : [mapOf.value, mapTime.value, ...period(), colorOf("--ground"), isHeld(), presenceKey].join(" ");
  if (drawing && drawing !== drawn && both) {
    drawFront(find("heat"), find("map-scale"), { presence: analysis.presence, period: period(), instant });
  } else if (drawing && drawing !== drawn) {
    drawHeat(find("heat"), find("map-scale"), {
      presence: analysis.presence,
      of: mapOf.value,
      period: period(),
      quick: isHeld(),
      isShort: mapTime.value === "last",
    });
  }
  drawn = drawing;
  const [, now] = period();
  const dots: Dot[] = live
    ? analysis.touches.filter(([, , team]) => mapOf.value === "all" || String(team) === mapOf.value)
    : instant
      ? [0, 1, null].flatMap((team) =>
          placesOf(analysis.presence, team, now).map(([column, row]): Dot => [
            (column + 0.5) / PATH.columns, (row + 0.5) / PATH.rows, team,
          ]),
        )
      : [];
  find("touches").classList.toggle("cars", instant);
  find("touches").replaceChildren(
    ...dots.map(([x, y, team]) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(x * 120));
      dot.setAttribute("cy", String(y * 82));
      dot.setAttribute("r", instant ? (team === null ? "1.2" : "1.7") : "0.9");
      dot.style.fill = instant && team === null ? "var(--text)" : teamColor(team);
      return dot;
    }),
  );
}

mapOf.onchange = () => {
  // The front is worth following as it moves.
  if (mapOf.value === BOTH) {
    mapTime.value = "now";
  }
  showMap();
};
for (const field of document.querySelectorAll(".field")) field.setAttribute("aria-label", text.field);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  showMap();
  showPlayers();
});

// The players

/** The one whose page is open. */
let opened = "";
let theme: Theme["id"] = "main";
let sorting: Sorting | null = null;
let cardMap = "";

function open(player: string): void {
  opened = player;
  showPlayers();
  showMoments();
}
find("all-players").onclick = () => open("");

for (const { id } of THEMES) {
  const button = create("button", "", text.themes[id]);
  button.dataset.theme = id;
  button.onclick = () => {
    theme = id;
    sorting = null;
    showPlayers();
  };
  find("themes").append(button);
}

function showPlayers(): void {
  const analysis = shown?.analysis;
  if (!analysis) return;
  const players = playersOf(analysis);
  const themes = themesOf(players);
  const current = themes.find(({ id }) => id === theme) ?? themes[0];
  const player = players.find(({ name }) => name === opened);
  if (!player) opened = "";
  find("players-card").hidden = player !== undefined || !current;
  find("player-card").hidden = !player;
  me.show(player ?? null);
  if (player) {
    showCard({ name: find("player-name"), counts: find("player-counts"), figures: find("player-figures") }, player, players);
    find("player-figures-card").hidden = find("player-figures").childElementCount === 0;
    const layer = analysis.presence.findIndex((one) => one.player === player.name && one.team === player.team);
    find("player-map").hidden = layer < 0;
    const drawing = [subject, layer, colorOf("--ground")].join(" ");
    if (layer >= 0 && drawing !== cardMap) {
      drawHeat(find("player-heat"), null, { presence: analysis.presence, of: String(layer), period: WHOLE });
    }
    cardMap = drawing;
    return;
  }
  if (!current) return;
  find("themes").hidden = themes.length < 2;
  for (const button of find("themes").querySelectorAll<HTMLElement>("[data-theme]")) {
    button.hidden = !themes.some(({ id }) => id === button.dataset.theme);
    button.setAttribute("aria-pressed", String(button.dataset.theme === current.id));
  }
  showTable(find("players"), players, current, sorting, {
    open,
    sort: (column) => {
      sorting = { column, ascending: sorting?.column === column && !sorting.ascending };
      showPlayers();
    },
  });
  find("players-note").textContent = `${analysis.measuring ? text.measuringNote : text.themeNotes[current.id]} ${text.tableNote}`;
}

// The parts of the page

const PARTS = ["summary", "players", "moments", "field"] as const;
let part: (typeof PARTS)[number] = "summary";
function showPart(): void {
  for (const id of PARTS) {
    find(`part-${id}`).hidden = id !== part;
    find(`tab-${id}`).setAttribute("aria-pressed", String(id === part));
  }
}
for (const id of PARTS) {
  find(`tab-${id}`).onclick = () => {
    part = id;
    // A second click goes back to all the players.
    open("");
    showPart();
  };
}
showPart();

// The whole page

function show(next: Shown): void {
  const { kind, source, name, analysis } = next;
  const now = `${kind === "live" ? "match" : kind} ${source} ${name}`;
  if (now !== subject || (shown?.analysis && !analysis)) selected = null;
  if (now !== subject) {
    position = null;
    heldUntil = 0;
    opened = "";
  }
  // A match that begins right after another has the same place.
  if (kind === "live" && (analysis?.events.length ?? 0) < (shown?.analysis?.events.length ?? 0)) {
    if (!analysis?.events.some(({ id }) => id === selected)) selected = null;
  }
  subject = now;
  shown = next;
  if (kind === "live") {
    const last = items(analysis ?? { events: [] }, hidden).findLast(({ kind }) => !isPlay(kind));
    // The last one, unless the user looks at another.
    if (selected === null || selected === lastSeen) selected = last?.id ?? null;
    lastSeen = last?.id ?? null;
  }
  follow(source);
  me.follow(next);
  showUpload(next);
  showDownload(next);

  const said = notice(next);
  find("notice").hidden = said === null;
  find("content").hidden = said !== null;
  if (said) {
    find("notice-title").textContent = said.title;
    find("notice-text").textContent = said.text;
    find("propose").hidden = !said.ask;
  }
  const state = { live: text.live, match: text.over, nothing: "", replay: next.inGame ? text.inGame : "" };
  const pc = next.pc && kind !== "nothing" ? next.pc : "";
  const title = analysis?.title ?? name;
  find("subtitle").textContent = [title, state[kind], pc].filter(Boolean).join(" · ");
  find("follow").hidden = !next.chosen;
  find("column").hidden = !analysis || said !== null;
  if (!analysis) return;

  find("blue").textContent = String(analysis.score[0]);
  find("orange").textContent = String(analysis.score[1]);
  find("open").hidden = kind !== "replay" || next.inGame;
  const isReplay = kind === "replay";
  find("timeline-note").textContent = isReplay
    ? analysis.complete
      ? next.inGame
        ? text.goesToMoment
        : text.opensToMove
      : text.partial
    : kind === "live"
      ? text.liveNote
      : text.matchNote;
  find("nets-note").textContent = isReplay ? text.netsReplayNote : text.netsLiveNote;
  find("nets-card").hidden = isReplay && !analysis.complete;
  showMap();
  find("teams-card").hidden = !showTeams(find("teams"), find("teams-note"), analysis, isReplay);
  showPlayers();
  showFilters(analysis);
  showMoments();
}
let lastSeen: number | null = null;

let followed: string | null = null;
let stopFollowing: Stop | undefined;
/** Where the game is in the replay. */
function follow(source: string): void {
  if (source === followed) return;
  followed = source;
  stopFollowing?.();
  stopFollowing = baking.game.onState(
    ({ match }: GameState) => {
      const place = match?.replayPosition;
      if (!shown?.inGame || !place) return;
      const fps = shown.analysis?.framesPerSecond;
      const seconds = place.frame !== null && fps ? place.frame / fps : place.seconds;
      if (seconds === position || Date.now() < heldUntil) return;
      // Once a second is enough for the map, but not to follow the players.
      const often = mapTime.value === "now" ? PATH.perSecond : 1;
      const isNew = Math.floor((seconds ?? 0) * often) !== Math.floor((position ?? 0) * often);
      position = seconds;
      showPosition();
      if (isNew) requestMap();
    },
    { source, maxRate: 10 },
  );
}

find("follow").onclick = () => call("follow", null);
find("propose").onclick = async () => {
  if (!shown) return;
  const pc = shown.pc || text.otherPc;
  const answer = await call<"propose", { problem: Shown["problem"] }>("propose", { source: shown.source });
  if (answer?.problem === "refused") showProblem(text.refused(pc));
  else if (answer?.problem === "offline") showProblem(text.offline(pc));
};

async function openInGame(evenPlaying = false): Promise<void> {
  if (!shown?.name) return;
  const { source, name, pc } = shown;
  const answer = await call<"open", { opened: boolean; playing: boolean; problem: Shown["problem"] }>(
    "open",
    { source, name, evenPlaying },
  );
  if (answer?.playing) find<HTMLDialogElement>("confirm").showModal();
  else if (answer?.problem === "offline") showProblem(text.offline(pc || text.thisPc));
  else if (answer?.problem) showProblem(text.commands(pc || text.otherPc));
}
find("open").onclick = () => openInGame();
find("confirm-no").onclick = () => find<HTMLDialogElement>("confirm").close();
find("confirm-yes").onclick = () => {
  find<HTMLDialogElement>("confirm").close();
  void openInGame(true);
};

// Choice of a replay

const picker = find<HTMLDialogElement>("picker");
const search = find<HTMLInputElement>("search");
const pcs = find<HTMLSelectElement>("pcs");
let replays: ReplayInfo[] = [];
/** The user of a PC may take a while to answer. */
const ASK_AGAIN = 3_000;
let waiting: number | undefined;

async function listReplays(asked = false): Promise<void> {
  clearTimeout(waiting);
  const source = pcs.value;
  if (!asked) {
    replays = [];
    showReplays("…");
  }
  const answer = await call<"list", Answer<ReplayInfo[]>>("list", { source });
  if (pcs.value !== source || !answer) return;
  if (answer.problem !== null) {
    // The page itself explains it, and offers to ask.
    const pc = sources.find(({ id }) => id === source)?.name || text.otherPc;
    if (asked) {
      if (picker.open) waiting = window.setTimeout(() => void listReplays(true), ASK_AGAIN);
      return;
    }
    const said = answer.problem === "offline" ? text.offline(pc) : `${text[answer.problem](pc)}.`;
    showReplays(said);
    if (answer.problem === "missing" || answer.problem === "refused") showAsk(source);
    return;
  }
  replays = answer.value;
  showReplays();
}

function showAsk(source: string): void {
  const button = create("button", "main", text.propose);
  button.onclick = async () => {
    const answer = await call<"propose", { problem: Shown["problem"] }>("propose", { source });
    if (!answer || pcs.value !== source) return;
    // Refused for good, or away since.
    if (answer.problem !== null) return listReplays();
    const pc = sources.find(({ id }) => id === source)?.name || text.otherPc;
    showReplays(text.askedText(pc));
    waiting = window.setTimeout(() => void listReplays(true), ASK_AGAIN);
  };
  const item = create("li");
  item.append(button);
  find("replays").replaceChildren(item);
}

function showReplays(note?: string): void {
  const wanted = search.value.trim().toLowerCase();
  const found = replays.filter(({ title, name }) => (title ?? name).toLowerCase().includes(wanted));
  find("replays").replaceChildren(
    ...found.map(({ name, title, savedAt, score }) => {
      const button = create("button");
      const when = new Date(savedAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
      button.append(
        create("span", "name", title ?? name),
        create("span", "result", score?.join(" - ") ?? ""),
        create("span", "soft", when),
      );
      button.onclick = () => {
        picker.close();
        void call("show", { source: pcs.value, name, open: false });
      };
      const item = create("li");
      item.append(button);
      return item;
    }),
  );
  const said = note ?? (replays.length === 0 ? text.noReplay : found.length === 0 ? text.noResult : "");
  find("picker-note").textContent = said;
  find("picker-note").hidden = said === "";
  search.hidden = replays.length === 0;
}

search.placeholder = text.search;
search.setAttribute("aria-label", text.search);
search.oninput = () => showReplays();
pcs.onchange = () => void listReplays();
find("close").onclick = () => picker.close();
find("choose").onclick = () => {
  search.value = "";
  pcs.replaceChildren(
    ...sources.map(({ id, name }) => option(id, id === "local" ? text.thisPc : name || text.otherPc)),
  );
  if (shown) pcs.value = shown.source;
  find("pcs-label").hidden = sources.length < 2;
  picker.showModal();
  void listReplays();
};

// The camera

const cameraDialog = find<HTMLDialogElement>("camera");
const startOnMe = find<HTMLInputElement>("start-on-me");
const viewOfMoment = find<HTMLInputElement>("view-of-moment");
find("settings").onclick = () => cameraDialog.showModal();
find("camera-close").onclick = () => cameraDialog.close();
startOnMe.onchange = () => void call("configure", { startOnMe: startOnMe.checked });
viewOfMoment.onchange = () => void call("configure", { viewOfMoment: viewOfMoment.checked });
baking.watch<Settings & { knowsMe: boolean }>(`${CONTRACT}/settings`, (settings) => {
  startOnMe.checked = settings.startOnMe;
  viewOfMoment.checked = settings.viewOfMoment;
  find("start-on-me-note").textContent = settings.knowsMe ? text.startOnMeNote : text.unknownMe;
});

const me = prepareMe(baking, call);
prepareProgress(call, () => ({
  source: shown?.source ?? THIS_PC,
  pc: shown?.pc || text.otherPc,
  canTell: me.isKept,
}));
const showDownload = followDownload(baking, call);
const showUpload = followUpload(baking, call);

addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  if (target.matches("input, select") || document.querySelector("dialog[open]")) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "ArrowRight") step(1);
  else return;
  event.preventDefault();
});

baking.game.onSources((next) => (sources = next));
baking.watch<Shown>(`${CONTRACT}/shown`, show);
await showToolbar(baking);
