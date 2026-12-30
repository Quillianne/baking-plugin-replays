/** Which player is the user: a button on the page of each player, for the replays of this PC. */

import type { Baking } from "@bakingcore/sdk";
import { ACCOUNTS } from "../accounts.ts";
import { THIS_PC, type Inputs, type MatchPlayer, type Shown } from "../contract.ts";
import { find } from "./page.ts";
import { text } from "./text.ts";

type Named = Pick<MatchPlayer, "name" | "team">;

export function prepareMe(
  baking: Baking,
  call: <Name extends keyof Inputs, Output>(name: Name, input: Inputs[Name]) => Promise<Output | undefined>,
) {
  const button = find<HTMLButtonElement>("that-is-me");
  const said = find("me-note");
  let replay: string | null = null;
  let players: MatchPlayer[] = [];
  let player: Named | null = null;
  /** The one that BakingCore asks about. */
  let asked: Named | null = null;
  let isKept = false;

  const isSame = (a: Named | null, b: Named | null) => a?.name === b?.name && a?.team === b?.team;
  const draw = () => {
    const known = player && players.find((one) => isSame(one, player));
    const isAsked = known != null && isSame(asked, known);
    button.hidden = !known || known.isMe || isAsked;
    said.textContent = known?.isMe ? text.itIsYou : isAsked ? text.confirmMe : "";
  };
  const read = async () => {
    const wanted = replay;
    const found = wanted === null || !isKept ? null : await call<"matchPlayers", MatchPlayer[] | null>("matchPlayers", { name: wanted });
    if (replay !== wanted) return;
    players = found ?? [];
    draw();
  };

  button.onclick = async () => {
    if (replay === null || !player) return;
    const { name, team } = player;
    asked = player;
    draw();
    await call("thatIsMe", { name: replay, player: name, team });
  };
  // Nothing comes from a BakingCore that does not keep the accounts.
  baking.watch(`${ACCOUNTS}/list`, () => {
    isKept = true;
    asked = null;
    void read();
  });

  return {
    /** BakingCore keeps the accounts, so the button is there. */
    get isKept() {
      return isKept;
    },
    follow({ kind, source, name }: Shown): void {
      const next = kind === "replay" && source === THIS_PC ? name : null;
      if (next === replay) return;
      replay = next;
      players = [];
      asked = null;
      void read();
    },
    show(next: Named | null): void {
      // The user may have refused: coming back offers it again.
      if (!isSame(next, player)) asked = null;
      player = next;
      draw();
    },
  };
}
