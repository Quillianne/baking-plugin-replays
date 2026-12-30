import { connect, type GameState, type SourceInfo, type Stop } from "@bakingcore/sdk";
import {
  CONTRACT,
  GRID,
  type Analysis,
  type Answer,
  type Happening,
  type Inputs,
  type Kind,
  type ReplayInfo,
  type Settings,
  type Shown,
  type TeamFigures,
} from "../contract.ts";
import { LEAD } from "../lead.ts";
import { moments as grouped, type Told } from "../moments.ts";
import { clockText, create, find, option, teamColor } from "./page.ts";
import { language, notice, text, translatePage } from "./text.ts";
import { showToolbar } from "./toolbar.ts";

const KINDS: Kind[] = ["goal", "save", "shot", "crossbar", "demolition", "highlight"];
const PROBLEM_MS = 6_000;

translatePage();
const baking = await connect();

let shown: Shown | null = null;
/** Changes with what is shown, so that nothing carries over to the next. */
let subject = "";
let selected: number | null = null;
let position: number | null = null;
const hidden = new Set<Kind>((await baking.storage.get<Kind[]>("hidden")) ?? ["demolition"]);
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

/** One for each attack, among the kinds that the user looks at. */
function moments(): Told[] {
  return grouped(shown?.analysis?.events.filter(({ kind }) => !hidden.has(kind)) ?? []);
}

/** `selected` is any event of the moment, which can grow during a match. */
const isSelected = ({ events }: Told) => selected !== null && events.includes(selected);

function length(): number {
  const { seconds = null, events = [] } = shown?.analysis ?? {};
  return Math.max(seconds ?? 0, events.at(-1)?.seconds ?? 0, 1);
}

/** The game follows, when it shows this replay. */
function select({ event, start }: Told): void {
  selected = event.id;
  if (shown?.inGame) {
    void call("go", {
      seconds: start - LEAD,
      player: event.player,
      team: event.team,
    });
  }
  showMoments();
}

function step(by: 1 | -1): void {
  const list = moments();
  const at = list.findIndex(isSelected);
  const next = at < 0 ? (by === 1 ? list[0] : list.at(-1)) : list[at + by];
  if (next) select(next);
}

/** The same mark on the bar and in the nets. */
function mark(event: Happening, moment: Told): HTMLButtonElement {
  const button = create("button", `mark ${event.kind}`);
  const name = `${clockText(event.seconds)} ${text.tell(event)}`;
  button.title = name;
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-pressed", String(isSelected(moment)));
  button.style.setProperty("--team", teamColor(event.team));
  button.append(create("span"));
  button.onclick = () => select(moment);
  return button;
}

function showMoments(): void {
  const list = moments();
  const total = length();
  find("marks").replaceChildren(
    ...list.map((moment) => {
      const { event } = moment;
      const button = mark(event, moment);
      const name = `${clockText(event.seconds)} ${text.tellMoment(moment)}`;
      button.title = name;
      button.setAttribute("aria-label", name);
      button.style.left = `${(event.seconds / total) * 100}%`;
      return button;
    }),
  );
  for (const net of [0, 1]) {
    find(`net-${net}`).replaceChildren(
      // Every one of them, since each has its own place.
      ...list.flatMap((moment) =>
        [...moment.before, moment.event, ...moment.after].flatMap((event) => {
          if (event.spot?.net !== net) return [];
          const button = mark(event, moment);
          // The buttons above already offer the same to the keyboard.
          button.tabIndex = -1;
          button.style.left = `${event.spot.x * 100}%`;
          button.style.bottom = `${event.spot.y * 100}%`;
          return [button];
        }),
      ),
    );
  }
  const current = list.find(isSelected);
  find("moment-time").textContent = clockText(current?.event.seconds ?? position ?? 0);
  find("moment-name").textContent = current ? text.tellMoment(current) : list.length ? "" : text.noMoment;
  const at = list.findIndex(isSelected);
  find<HTMLButtonElement>("previous").disabled = list.length === 0 || at === 0;
  find<HTMLButtonElement>("next").disabled = list.length === 0 || at === list.length - 1;
  showPosition();
}

function showPosition(): void {
  const seconds = shown?.kind === "live" ? length() : position;
  find("done").style.width = `${Math.min((seconds ?? 0) / length(), 1) * 100}%`;
  if (selected === null) find("moment-time").textContent = clockText(seconds ?? 0);
}

find("previous").onclick = () => step(-1);
find("next").onclick = () => step(1);

for (const kind of KINDS) {
  const button = create("button", `chip ${kind}`);
  button.append(create("span"), text.kinds[kind]);
  button.setAttribute("aria-pressed", String(!hidden.has(kind)));
  button.onclick = () => {
    if (hidden.has(kind)) hidden.delete(kind);
    else hidden.add(kind);
    button.setAttribute("aria-pressed", String(!hidden.has(kind)));
    void baking.storage.set("hidden", [...hidden]);
    showMoments();
  };
  find("kinds").append(button);
}

// The map

const mapOf = find<HTMLSelectElement>("map-of");
let mapChoices = "";

function showMapChoices(analysis: Analysis): void {
  const live = analysis.presence.length === 0;
  const choices: [string, string][] = live
    ? [["all", text.everyone], ["0", text.blue], ["1", text.orange]]
    : analysis.presence.map(({ player, team }, index) => [
        String(index),
        player || (team === null ? text.ball : team === 0 ? text.blue : text.orange),
      ]);
  const next = JSON.stringify(choices);
  if (next === mapChoices) return;
  mapChoices = next;
  const before = mapOf.value;
  mapOf.replaceChildren(...choices.map(([value, name]) => option(value, name)));
  if (choices.some(([value]) => value === before)) mapOf.value = before;
}

function showMap(): void {
  const analysis = shown?.analysis;
  if (!analysis) return;
  const live = analysis.presence.length === 0;
  find("map-card").hidden = live && analysis.touches.length === 0 && shown?.kind === "replay";
  find("map-title").textContent = live ? text.mapLive : text.mapReplay;
  find("map-note").textContent = live ? text.mapLiveNote : text.mapReplayNote;
  showMapChoices(analysis);

  const canvas = find<HTMLCanvasElement>("heat");
  canvas.hidden = live;
  const layer = analysis.presence[Number(mapOf.value)];
  const pen = canvas.getContext("2d");
  if (!live && layer && pen) {
    const color = getComputedStyle(document.documentElement).getPropertyValue(
      layer.team === null ? "--heat" : layer.team === 0 ? "--blue" : "--orange",
    );
    pen.clearRect(0, 0, GRID.columns, GRID.rows);
    pen.fillStyle = color.trim();
    for (const [index, value] of layer.cells.entries()) {
      if (value === 0) continue;
      pen.globalAlpha = value / 99;
      pen.fillRect(index % GRID.columns, Math.floor(index / GRID.columns), 1, 1);
    }
  }
  const dots = live
    ? analysis.touches.filter(([, , team]) => mapOf.value === "all" || String(team) === mapOf.value)
    : [];
  find("touches").replaceChildren(
    ...dots.map(([x, y, team]) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(x * 120));
      dot.setAttribute("cy", String(y * 82));
      dot.setAttribute("r", "0.9");
      dot.style.fill = teamColor(team);
      return dot;
    }),
  );
}

mapOf.onchange = showMap;
find("field").setAttribute("aria-label", text.field);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showMap);

// The teams

const COMPARED: { name: string; of: keyof TeamFigures; write: (value: number) => string }[] = [
  { name: text.teamBoost, of: "boost", write: (value) => Math.round(value).toLocaleString(language) },
  { name: text.teamSpeed, of: "speed", write: (value) => `${Math.round(value)} km/h` },
  { name: text.possession, of: "possession", write: (value) => `${Math.round(value * 100)} %` },
  { name: text.territory, of: "territory", write: (value) => `${Math.round(value * 100)} %` },
];

function showTeams({ teams }: Analysis, isReplay: boolean): void {
  const rows = COMPARED.flatMap(({ name, of, write }) => {
    const [blue, orange] = [teams?.[0][of] ?? null, teams?.[1][of] ?? null];
    if (blue === null || orange === null) return [];
    const row = create("div");
    const bar = create("dd", "bar");
    const part = create("div");
    part.style.width = `${blue + orange === 0 ? 50 : (blue / (blue + orange)) * 100}%`;
    bar.append(part);
    bar.setAttribute("aria-hidden", "true");
    row.append(create("dt", "", name), create("dd", "blue", write(blue)), bar, create("dd", "orange", write(orange)));
    return [row];
  });
  find("teams-card").hidden = rows.length === 0;
  find("teams").replaceChildren(...rows);
  find("teams-note").textContent = [
    teams?.[0].boost == null || teams[1].boost === null ? text.playingNote : text.boostNote,
    isReplay ? text.possessionNote : text.estimateNote,
  ].join(" ");
}

// The players

function showPlayers({ players }: Analysis): void {
  const sorted = players
    .filter(({ team }) => team === 0 || team === 1)
    .toSorted((a, b) => (a.team ?? 0) - (b.team ?? 0) || b.score - a.score);
  find("players-card").hidden = sorted.length === 0;
  find("players").replaceChildren(
    ...sorted.map(({ name, team, bot, score, goals, assists, saves, shots, boost, speed }) => {
      const row = create("tr");
      const who = create("th", "", bot ? `${name} (${text.bot})` : name);
      who.scope = "row";
      who.style.color = teamColor(team);
      const numbers = [score, goals, assists, saves, shots, boost, speed];
      row.append(
        who,
        ...numbers.map((value) => create("td", "", value == null ? "–" : String(Math.round(value)))),
      );
      return row;
    }),
  );
}

// The whole page

function show(next: Shown): void {
  const { kind, source, name, analysis } = next;
  const now = `${kind === "live" ? "match" : kind} ${source} ${name}`;
  if (now !== subject || (shown?.analysis && !analysis)) selected = null;
  if (now !== subject) position = null;
  // A match that begins right after another has the same place.
  if (kind === "live" && (analysis?.events.length ?? 0) < (shown?.analysis?.events.length ?? 0)) {
    if (!analysis?.events.some(({ id }) => id === selected)) selected = null;
  }
  subject = now;
  shown = next;
  if (kind === "live") {
    const last = moments().at(-1);
    // The last one, unless the user looks at another.
    if (selected === null || selected === lastSeen) selected = last?.main ?? null;
    lastSeen = last?.main ?? null;
  }
  follow(source);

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
  find("score").hidden = !analysis;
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
  showTeams(analysis, isReplay);
  showPlayers(analysis);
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
      if (seconds === position) return;
      position = seconds;
      showPosition();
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
