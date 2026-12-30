/**
 * The accounts of the user, which BakingCore keeps for every plugin. Nothing comes from
 * an older BakingCore: this plugin then goes on with those it saw playing.
 */

import { sameAccount, type Me } from "./camera.ts";
import type { MatchPlayer } from "./contract.ts";
import type { SavedReplay } from "./folders.ts";

export const ACCOUNTS = "baking.accounts@1";

interface Account {
  id: string;
  name: string | null;
}

export interface List {
  mine: Account[];
}

export interface AccountsOutside {
  /** Of the contract of BakingCore. */
  call(name: "add" | "propose", account: { id: string; name?: string }): Promise<unknown>;
  /** Those that this plugin found by itself. */
  own: () => Me[];
  /** The replays of this PC, the most recent first. */
  replays: () => Promise<SavedReplay[]>;
  replay: (name: string) => Promise<SavedReplay | null>;
  changed: (mine: Me[]) => void;
  warn: (message: string) => void;
}

export class Accounts {
  readonly #outside: AccountsOutside;
  #list: List | null = null;
  /** Certain, but BakingCore was not heard yet. */
  #certain: string | null = null;
  #started: Promise<void> | null = null;

  constructor(outside: AccountsOutside) {
    this.#outside = outside;
  }

  /** BakingCore gives its list: at the start, then after each change. */
  async receive(list: List): Promise<void> {
    this.#list = list;
    // Before anything is replaced, so that the user has nothing to do again.
    this.#started ??= this.#give();
    await this.#started;
    this.#outside.changed(this.#list.mine);
  }

  /** The user signed in to this account of Epic. */
  async linked(account: string): Promise<void> {
    const id = `Epic|${account}`;
    if (this.#list) await this.#add({ id });
    else this.#certain = id;
  }

  /** The players of a replay that have an account. Null when BakingCore keeps none. */
  async playersOf(name: string): Promise<MatchPlayer[] | null> {
    if (!this.#list) return null;
    return (await this.#players(name)).map(({ name, team, account }) => ({
      name,
      team,
      isMe: this.#isMine(account),
    }));
  }

  /** The user says that this player is them. BakingCore then asks them to confirm. */
  async propose(replay: string, { name, team }: Pick<MatchPlayer, "name" | "team">): Promise<void> {
    const players = await this.#players(replay);
    const player = players.find((player) => player.name === name && player.team === team);
    if (!player) throw new Error("this player has no account");
    await this.#outside.call("propose", { id: player.account, name });
  }

  /** Finds in the replays how the accounts without a name are called. */
  async name(): Promise<void> {
    const nameless = this.#list?.mine.filter(({ name }) => name === null) ?? [];
    if (nameless.length === 0) return;
    const players = (await this.#outside.replays()).flatMap(({ header }) => header?.players ?? []);
    for (const { id } of nameless) {
      const name = players.find(({ account }) => account && sameAccount(id, account))?.name;
      if (name) await this.#add({ id, name });
    }
  }

  async #give(): Promise<void> {
    // Those that the user removed stay so.
    const known = this.#outside.own().map(({ id }) => id);
    if (this.#certain) known.push(this.#certain);
    for (const id of known) await this.#add({ id });
  }

  async #add(account: { id: string; name?: string }): Promise<void> {
    await this.#outside.call("add", account).catch((error: Error) => {
      this.#outside.warn(`an account could not be added: ${error.message}`);
    });
  }

  #isMine(account: string): boolean {
    return this.#list?.mine.some(({ id }) => sameAccount(id, account)) ?? false;
  }

  /** Without those that nothing tells apart. */
  async #players(replay: string) {
    const found = await this.#outside.replay(replay);
    const players = found?.header?.players ?? [];
    return players.flatMap((player) => {
      const same = players.filter(({ name, team }) => name === player.name && team === player.team);
      return player.account && !player.bot && same.length === 1 ? [{ ...player, account: player.account }] : [];
    });
  }
}
