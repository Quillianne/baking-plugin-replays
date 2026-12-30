/** Writes the times as the players saw them, on the clock of the match. */

import type { Analysis } from "./contract.ts";

/** `+0:32` in overtime. Without the clock, the time since the start. */
export function clockAt({ clock }: Pick<Analysis, "clock">, seconds: number): string {
  const tick = clock?.findLast(([at]) => at <= seconds) ?? clock?.[0];
  if (!tick) return clockText(seconds);
  const [, shown, overtime] = tick;
  return `${overtime ? "+" : ""}${clockText(shown)}`;
}

function clockText(seconds: number): string {
  const whole = Math.max(Math.floor(seconds), 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
