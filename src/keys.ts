/** The keys for the Stream Deck plugin, whose contract explains what each one can show. */

import type { Desk } from "./desk.ts";
import { LEAD } from "./lead.ts";
import type { Happening } from "./contract.ts";

const STEPS = { previous: -1, next: 1 } as const;
const NAMES = {
  previous: { en: "Previous", fr: "Précédent" },
  next: { en: "Next", fr: "Suivant" },
};
const KINDS: Record<Happening["kind"], { en: string; fr: string }> = {
  goal: { en: "Goal", fr: "But" },
  save: { en: "Save", fr: "Arrêt" },
  shot: { en: "Shot", fr: "Tir cadré" },
  crossbar: { en: "Crossbar", fr: "Barre" },
  demolition: { en: "Demolition", fr: "Démolition" },
  highlight: { en: "Highlight", fr: "Temps fort" },
};

export function keysOf(desk: Pick<Desk, "neighbour">) {
  const look = (key: keyof typeof STEPS) => {
    const moment = desk.neighbour(STEPS[key]);
    return {
      title: NAMES[key],
      subtitle: moment ? KINDS[moment.kind] : { en: "Moment", fr: "Moment" },
      disabled: moment === null,
    };
  };
  return { previous: look("previous"), next: look("next") };
}

export async function press(desk: Pick<Desk, "neighbour" | "go">, key: string): Promise<void> {
  if (key !== "previous" && key !== "next") throw new Error(`there is no key ${key}`);
  const moment = desk.neighbour(STEPS[key]);
  if (!moment) throw new Error("no moment that way, or no replay is open");
  await desk.go(moment.seconds - LEAD, { player: moment.player, team: moment.team });
}
