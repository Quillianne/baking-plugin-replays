/** How the user plays from one match to the next. */

import { THIS_PC, type Answer, type Inputs, type Progress, type ProgressMatch } from "../contract.ts";
import { create, find, option, update } from "./page.ts";
import { language, text } from "./text.ts";

/** Enough to see a change, and few enough to be about now. */
const SHOWN = 20;
const LAST = 5;
const AGAIN = 2_000;
const WIDTH = 220;
const HEIGHT = 40;
const EDGE = 6;
const SVG = "http://www.w3.org/2000/svg";

interface Figure {
  name: string;
  of: (match: ProgressMatch) => number | null | undefined;
  write: (value: number) => string;
}

const decimal = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 });
const whole = (value: number) => Math.round(value).toLocaleString(language);
const percent = (value: number) => `${Math.round(value * 100)} %`;
const part = (value: number, all: number) => (all > 0 ? value / all : null);

const { columns, progress: words } = text;
const FIGURES: Figure[] = [
  { name: columns.score, of: ({ player }) => player.score, write: whole },
  { name: columns.goals, of: ({ player }) => player.goals, write: decimal },
  { name: columns.assists, of: ({ player }) => player.assists, write: decimal },
  { name: columns.saves, of: ({ player }) => player.saves, write: decimal },
  { name: columns.shots, of: ({ player }) => player.shots, write: decimal },
  { name: columns.passes, of: ({ player }) => player.measures?.passes, write: decimal },
  { name: words.duels, of: ({ player: { measures } }) => measures && part(measures.duelsWon, measures.duels), write: percent },
  { name: columns.speed, of: ({ player }) => player.speed, write: (value) => `${whole(value)} km/h` },
  { name: columns.supersonic, of: ({ player }) => player.measures?.supersonic, write: percent },
  // The matches do not all last as long.
  { name: words.boost, of: ({ player: { measures } }) => measures && part(measures.boost * 60, measures.seconds), write: whole },
  { name: words.empty, of: ({ player: { measures } }) => measures && part(measures.empty, measures.seconds), write: percent },
  { name: columns.behindBall, of: ({ player }) => player.measures?.behindBall, write: percent },
];

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const day = (at: number) => new Date(at).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

export interface Row {
  name: string;
  /** Of the oldest match first. */
  points: { at: number; value: number }[];
  average: number;
  /** Of the last ones and of those before, with enough of both. */
  last: number | null;
  before: number | null;
}

/** The most recent match comes first in `matches`. */
export function rowsOf(matches: ProgressMatch[], figures = FIGURES): Row[] {
  return figures.flatMap(({ name, of }) => {
    const points = matches.flatMap((match) => {
      const value = of(match);
      return value == null ? [] : [{ at: match.playedAt, value }];
    }).reverse();
    if (points.length === 0) return [];
    const values = points.map(({ value }) => value);
    const isEnough = values.length >= LAST * 2;
    return [{
      name,
      points,
      average: mean(values),
      last: isEnough ? mean(values.slice(-LAST)) : null,
      before: isEnough ? mean(values.slice(0, -LAST)) : null,
    }];
  });
}

/** The size of team that the user plays the most, here. */
export function usualSize(matches: ProgressMatch[]): number {
  const counts = new Map<number, number>();
  for (const { size } of matches) counts.set(size, (counts.get(size) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

export function prepareProgress(
  call: <Name extends keyof Inputs>(name: Name, input: Inputs[Name]) => Promise<unknown>,
  /** `canTell`: the user can say which player they are. */
  pcShown: () => { source: string; pc: string; canTell: boolean },
): void {
  const dialog = find<HTMLDialogElement>("progress");
  const sizes = find<HTMLSelectElement>("progress-size");
  const note = find("progress-note");
  let source = THIS_PC;
  let pc = "";
  let canTell = false;
  let read: Progress | null = null;
  let waiting: number | undefined;

  const show = () => {
    const matches = read?.matches ?? [];
    const size = Number(sizes.value);
    const some = matches.filter((match) => match.size === size).slice(0, SHOWN);
    const wins = some.filter(({ score: [mine, theirs] }) => mine > theirs).length;
    find("progress-size-label").hidden = sizes.options.length < 2;
    find("progress-summary").textContent = some.length > 0 ? words.summary(some.length, wins) : "";
    const said = !read ? words.reading : !read.knowsMe ? words.unknownMe : matches.length === 0 ? words.none : read.measuring ? words.measuring : "";
    const isLost = read !== null && matches.length === 0 && canTell && source === THIS_PC;
    note.textContent = isLost ? `${said} ${words.tellMe}` : said;
    note.hidden = said === "";
    update(find("progress-figures"), some, () => {
      if (some.length === 0) return [];
      const head = create("thead");
      const titles = create("tr");
      titles.append(...["", words.average, words.last(LAST), words.evolution].map((title) => create("th", "", title)));
      head.append(titles);
      const body = create("tbody");
      body.append(...rowsOf(some).map(rowOf));
      return [head, body];
    });
    update(find("progress-matches"), some, () =>
      some.map(({ name, title, playedAt, score: [mine, theirs] }) => {
        const button = create("button");
        const result = mine > theirs ? words.won : mine < theirs ? words.lost : words.drawn;
        button.append(
          create("span", "name", title ?? day(playedAt)),
          create("span", "result", `${result} ${mine} - ${theirs}`),
          create("span", "soft", title ? day(playedAt) : ""),
        );
        button.onclick = () => {
          dialog.close();
          void call("show", { source, name, open: false });
        };
        const item = create("li");
        item.append(button);
        return item;
      }),
    );
    find("progress-matches-title").hidden = some.length === 0;
  };

  const ask = async () => {
    const asked = source;
    const answer = (await call("progress", { source })) as Answer<Progress> | undefined;
    if (!dialog.open || asked !== source) return;
    if (!answer?.value) {
      const problem = answer?.problem;
      const how = problem && problem !== "commands" ? ` ${text[`${problem}Text`]}` : "";
      note.textContent = problem ? `${text[problem](pc)}.${how}` : words.unreachable;
      note.hidden = false;
      return;
    }
    const chosen = Number(sizes.value) || usualSize(answer.value.matches);
    read = answer.value;
    const played = [...new Set(read.matches.map(({ size }) => size))].sort();
    sizes.replaceChildren(...played.map((size) => option(String(size), words.size(size))));
    sizes.value = String(chosen);
    show();
    if (read.measuring) waiting = window.setTimeout(() => void ask(), AGAIN);
  };

  find("open-progress").onclick = () => {
    ({ source, pc, canTell } = pcShown());
    read = null;
    sizes.replaceChildren();
    dialog.showModal();
    show();
    void ask();
  };
  sizes.onchange = show;
  find("progress-close").onclick = () => dialog.close();
  dialog.onclose = () => clearTimeout(waiting);
}

function rowOf({ name, points, average, last, before }: Row): HTMLElement {
  const write = FIGURES.find((figure) => figure.name === name)?.write ?? whole;
  const row = create("tr");
  const title = create("th", "", name);
  title.scope = "row";
  const drawing = create("td", "line");
  drawing.append(...lineOf(points, average, write));
  const lately = create("td");
  if (last !== null && before !== null) {
    lately.append(create("strong", "", write(last)), " ", create("span", "soft small", words.before(write(before))));
  } else lately.textContent = "–";
  row.append(title, create("td", "", write(average)), lately, drawing);
  return row;
}

function shape(name: string, attributes: Record<string, string | number>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function lineOf(points: Row["points"], average: number, write: Figure["write"]): Element[] {
  const values = points.map(({ value }) => value);
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const x = (index: number) =>
    points.length === 1 ? WIDTH / 2 : EDGE + (index / (points.length - 1)) * (WIDTH - EDGE * 2);
  const y = (value: number) =>
    most === least ? HEIGHT / 2 : HEIGHT - EDGE - ((value - least) / (most - least)) * (HEIGHT - EDGE * 2);
  const svg = shape("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, width: WIDTH, height: HEIGHT, role: "img" });
  svg.setAttribute("aria-label", words.fromTo(write(least), write(most)));
  const dot = shape("circle", { r: 4, class: "dot" });
  const tip = create("span", "tip");
  const point = (index: number, isPointed: boolean) => {
    const one = points[index];
    if (!one) return;
    dot.setAttribute("cx", String(x(index)));
    dot.setAttribute("cy", String(y(one.value)));
    tip.hidden = !isPointed;
    tip.textContent = `${write(one.value)} · ${day(one.at)}`;
  };
  svg.append(
    shape("line", { x1: 0, x2: WIDTH, y1: y(average), y2: y(average), class: "average" }),
    shape("polyline", { points: points.map(({ value }, index) => `${x(index)},${y(value)}`).join(" ") }),
    dot,
  );
  svg.onpointermove = (event) => {
    const { left, width } = svg.getBoundingClientRect();
    const at = ((event.clientX - left) / width) * WIDTH;
    const index = Math.round(((at - EDGE) / (WIDTH - EDGE * 2)) * (points.length - 1));
    point(Math.min(Math.max(index, 0), points.length - 1), true);
  };
  svg.onpointerleave = () => point(points.length - 1, false);
  point(points.length - 1, false);
  return [svg, tip];
}
