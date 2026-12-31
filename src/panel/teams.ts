/** The teams side by side. */

import type { Analysis, Control, Measures, Play } from "../contract.ts";
import { create, update } from "./page.ts";
import { language, text } from "./text.ts";

type Pair = [blue: number, orange: number];

const whole = (value: number) => Math.round(value).toLocaleString(language);
const percent = (value: number) => `${Math.round(value * 100)} %`;
const speed = (value: number) => `${Math.round(value)} km/h`;
const tenth = (value: number) =>
  value.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function showTeams(rows: HTMLElement, note: HTMLElement, analysis: Analysis, isReplay: boolean): boolean {
  const { teams, control, plays, players, expected, fieldHeld, measuring = false } = analysis;
  const pair = (of: "boost" | "speed" | "possession" | "territory"): Pair | null => {
    const [blue, orange] = [teams?.[0][of] ?? null, teams?.[1][of] ?? null];
    return blue === null || orange === null ? null : [blue, orange];
  };
  const sum = (of: keyof Measures): Pair | null => {
    if (!players.some(({ measures }) => measures)) return null;
    const team = (number: number) =>
      players.reduce((all, player) => all + (player.team === number ? (player.measures?.[of] ?? 0) : 0), 0);
    return [team(0), team(1)];
  };
  const won = (kind: Play["kind"]): Pair | null => {
    if (!plays?.some((play) => play.kind === kind)) return null;
    const team = (number: number) => plays.filter((play) => play.kind === kind && play.team === number).length;
    return [team(0), team(1)];
  };
  const pending = measuring ? "pending" : null;
  const all: [name: string, values: Pair | "pending" | null, write: (value: number) => string][] = [
    // Better than the estimate, and never beside it: they are not the same thing.
    [text.possession, control ? null : pair("possession"), percent],
    // Not for the maps of another shape, nor from another PC with an older version.
    [text.fieldHeld, fieldHeld ?? (measuring && analysis.presence.length ? "pending" : null), percent],
    [text.territory, pair("territory"), percent],
    [text.expected, expected ?? null, tenth],
    [text.kickoffsWon, won("kickoff") ?? pending, whole],
    [text.duelsWon, won("duel") ?? pending, whole],
    [text.passesMade, won("pass") ?? pending, whole],
    [text.teamBoost, pair("boost") ?? pending, whole],
    [text.boostStolen, sum("stolen") ?? pending, whole],
    [text.teamSpeed, pair("speed") ?? pending, speed],
  ];
  const shown = all.filter(([, values]) => values !== null);
  update(rows, [control, shown], () => [
    ...(control ? [controlRow(control)] : []),
    ...shown.map(([name, values, write]) => {
      const row = create("div");
      const bar = create("dd", "bar");
      bar.ariaHidden = "true";
      if (values === "pending" || values === null) {
        bar.classList.add("empty");
        row.append(create("dt", "", name), create("dd", "blue", "…"), bar, create("dd", "orange", "…"));
        return row;
      }
      const [blue, orange] = values;
      const part = create("div");
      part.style.width = `${blue + orange === 0 ? 50 : (blue / (blue + orange)) * 100}%`;
      bar.append(part);
      // Both parts of a whole add up to 100 once rounded.
      const left = write === percent ? 1 - Math.round(blue * 100) / 100 : orange;
      row.append(create("dt", "", name), create("dd", "blue", write(blue)), bar, create("dd", "orange", write(left)));
      return row;
    }),
  ]);
  note.textContent = [
    measuring ? text.measuringNote : pair("boost") || isReplay ? text.boostNote : text.playingNote,
    control
      ? text.controlNote(percent(control.contested), percent(control.free))
      : isReplay
        ? text.possessionNote
        : text.estimateNote,
    fieldHeld ? text.fieldHeldNote : "",
    expected ? text.expectedNote : "",
  ].join(" ");
  return control != null || shown.length > 0;
}

function controlRow({ blue, orange }: Control): HTMLElement {
  const row = create("div");
  const name = create("dt", "", text.control);
  const bar = create("dd", "bar");
  const [ofBlue, neutral] = [create("div"), create("div", "neutral")];
  ofBlue.style.width = `${blue * 100}%`;
  // What is left once both are rounded, so that they add up.
  const rest = 100 - Math.round(blue * 100) - Math.round(orange * 100);
  neutral.style.width = `${(1 - blue - orange) * 100}%`;
  neutral.textContent = `${text.neutral} ${rest} %`;
  bar.append(ofBlue, neutral);
  row.append(name, create("dd", "blue", percent(blue)), bar, create("dd", "orange", percent(orange)));
  return row;
}
