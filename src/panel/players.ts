/** The tables of the players, and the page of each one. */

import type { Analysis, Measures, Result } from "../contract.ts";
import { create, teamColor, update } from "./page.ts";
import { language, text } from "./text.ts";

type Player = Result & { team: 0 | 1 };
interface Column {
  name: string;
  of: (player: Player) => number | null | undefined;
  write?: (value: number, player: Player) => string;
}

const measure = (key: keyof Measures) => (player: Player) => player.measures?.[key];
const whole = (value: number) => Math.round(value).toLocaleString(language);
const percent = (value: number) => `${Math.round(value * 100)} %`;
const seconds = (value: number) => `${Math.round(value)} s`;
const decimal = (value: number, digits: number) =>
  value.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const { columns } = text;
const COUNTS: Column[] = [
  { name: columns.score, of: ({ score }) => score },
  { name: columns.goals, of: ({ goals }) => goals },
  { name: columns.assists, of: ({ assists }) => assists },
  { name: columns.saves, of: ({ saves }) => saves },
  { name: columns.shots, of: ({ shots }) => shots },
];
const BOOST: Column = { name: columns.used, of: ({ boost }) => boost };
const SPEED: Column = { name: columns.speed, of: ({ speed }) => speed, write: (value) => `${whole(value)} km/h` };
const PLAYS: Column[] = [
  {
    name: columns.duels,
    of: measure("duelsWon"),
    write: (value, { measures }) => text.outOf(value, measures?.duels ?? value),
  },
  { name: columns.passes, of: measure("passes") },
  { name: columns.expected, of: measure("expected"), write: (value) => decimal(value, 1) },
];

export interface Theme {
  id: "main" | "boost" | "moves" | "place";
  columns: Column[];
}
export const THEMES: Theme[] = [
  { id: "main", columns: [...COUNTS, ...PLAYS] },
  {
    id: "boost",
    columns: [
      BOOST,
      { name: columns.collected, of: measure("collected") },
      { name: columns.stolen, of: measure("stolen") },
      { name: columns.bigPads, of: measure("bigPads") },
      { name: columns.smallPads, of: measure("smallPads") },
      { name: columns.empty, of: measure("empty"), write: seconds },
      { name: columns.full, of: measure("full"), write: seconds },
    ],
  },
  {
    id: "moves",
    columns: [
      SPEED,
      { name: columns.distance, of: measure("distance"), write: (value) => `${decimal(value / 1000, 1)} km` },
      { name: columns.supersonic, of: measure("supersonic"), write: percent },
      { name: columns.ground, of: measure("ground"), write: percent },
      { name: columns.lowAir, of: measure("lowAir"), write: percent },
      { name: columns.highAir, of: measure("highAir"), write: percent },
    ],
  },
  {
    id: "place",
    columns: [
      { name: columns.behindBall, of: measure("behindBall"), write: percent },
      { name: columns.first, of: measure("first"), write: percent },
      { name: columns.second, of: measure("second"), write: percent },
      { name: columns.third, of: measure("third"), write: percent },
    ],
  },
];

/** Blue then orange, the best score first. */
export function playersOf({ players }: Analysis): Player[] {
  return players
    .filter((player): player is Player => player.team === 0 || player.team === 1)
    .toSorted((a, b) => a.team - b.team || b.score - a.score);
}

/** Those that say something here: live, the game gives much less. */
const known = (theme: Theme, players: Player[]) =>
  theme.columns.filter(({ of }) => players.some((player) => of(player) != null));

export function themesOf(players: Player[]): Theme[] {
  return THEMES.filter((theme) => known(theme, players).length > 0);
}

const written = ({ of, write = whole }: Column, player: Player): string => {
  const value = of(player);
  return value == null ? "–" : write(value, player);
};
const most = ({ of }: Column, players: Player[]) =>
  Math.max(...players.map((player) => of(player) ?? 0));
/** As a part of the longest one. */
const width = (value: number | null | undefined, longest: number) =>
  `${longest > 0 ? ((value ?? 0) / longest) * 100 : 0}%`;

export interface Sorting {
  column: string;
  ascending: boolean;
}

export function showTable(
  table: HTMLElement,
  players: Player[],
  theme: Theme,
  sorting: Sorting | null,
  actions: { sort(column: string): void; open(player: string): void },
): void {
  const columns = known(theme, players);
  const by = columns.find(({ name }) => name === sorting?.column);
  const sorted = by
    ? players.toSorted((a, b) => ((by.of(b) ?? -1) - (by.of(a) ?? -1)) * (sorting?.ascending ? -1 : 1))
    : players;
  update(table, [theme.id, sorting, sorted, columns.length], () => {
    const head = create("thead");
    const titles = create("tr");
    const corner = create("th", "", text.player);
    corner.scope = "col";
    titles.append(
      corner,
      ...columns.map((column) => {
        const cell = create("th");
        const isSorted = column === by;
        cell.scope = "col";
        if (isSorted) cell.ariaSort = sorting?.ascending ? "ascending" : "descending";
        const button = create("button", "plain", column.name);
        button.onclick = () => actions.sort(column.name);
        cell.append(button);
        return cell;
      }),
    );
    head.append(titles);
    const body = create("tbody");
    body.append(
      ...sorted.map((player) => {
        const row = create("tr");
        row.style.setProperty("--team", teamColor(player.team));
        const who = create("th");
        who.scope = "row";
        const button = create("button", "plain name", nameOf(player));
        button.onclick = () => actions.open(player.name);
        who.append(button);
        row.append(
          who,
          ...columns.map((column) => {
            const longest = most(column, players);
            const cell = create("td", longest > 0 && column.of(player) === longest ? "most" : "");
            const bar = create("div", "gauge");
            const part = create("div");
            part.style.width = width(column.of(player), longest);
            bar.append(part);
            cell.append(create("span", "", written(column, player)), bar);
            return cell;
          }),
        );
        return row;
      }),
    );
    return [head, body];
  });
}

const nameOf = ({ name, bot }: Player) => (bot ? `${name} (${text.bot})` : name);

/** The main figures of a player, then each theme beside the average of the match. */
export function showCard(
  { name, counts, figures }: Record<"name" | "counts" | "figures", HTMLElement>,
  player: Player,
  players: Player[],
): void {
  name.textContent = nameOf(player);
  name.style.setProperty("--team", teamColor(player.team));
  update(counts, [player], () =>
    COUNTS.map((column) => {
      const count = create("span");
      count.append(create("strong", "", written(column, player)), ` ${column.name.toLowerCase()}`);
      return count;
    }),
  );
  const parts = [...THEMES.slice(1), { id: "plays" as const, columns: PLAYS }];
  figures.style.setProperty("--team", teamColor(player.team));
  update(figures, [player.name, players], () =>
    parts.flatMap(({ id, columns }) => {
      const some = columns.filter(({ of }) => of(player) != null);
      if (some.length === 0) return [];
      const list = create("dl");
      list.append(
        ...some.map((column) => {
          const row = create("div");
          const bar = create("dd", "gauge");
          const longest = most(column, players);
          const values = players.flatMap((other) => column.of(other) ?? []);
          const part = create("div");
          part.style.width = width(column.of(player), longest);
          const average = create("i");
          const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
          average.style.left = width(mean, longest);
          bar.append(part, average);
          bar.ariaHidden = "true";
          row.append(create("dt", "", column.name), bar, create("dd", "", written(column, player)));
          return row;
        }),
      );
      return [create("h3", "", text.themes[id]), list];
    }),
  );
}
