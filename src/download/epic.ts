/**
 * Signs in to Epic, from a code that its own page gives: neither the name nor the
 * password of the user ever comes here.
 *
 * Epic offers no access to the matches of a player. This asks as its launcher and the
 * game do, following what the community found out, see https://github.com/dank/rlapi
 * and https://github.com/derrod/legendary.
 *
 * What is kept is the access of the launcher, which reaches much more than the game.
 * It only serves to get the one of the game, which lasts as long as one download.
 */

const LAUNCHER = "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth";
const GAME = "https://api.epicgames.dev/epic/oauth/v2";
/** As Epic knows its launcher and Rocket League. The same for every player. */
const LAUNCHER_CLIENT = "34a02cf8f4414e29b15921876da36f9a:daafbccc737745039dffe53d94fc76cf";
const GAME_CLIENT = "xyza7891p5D7s9R6Gm6moTHWGloerp7B:Knh18du4NVlFs+3uQ+ZPpDCVto0WYf4yXP8+OcwVt1o";
const DEPLOYMENT = "da32ae9c12ae40e8a112c52e1f17f3ba";
const TIMEOUT = 30_000;

/** The access of the launcher. */
export interface Link {
  access: string;
  accessUntil: number;
  /** Gives a new link, once. */
  refresh: string;
  refreshUntil: number;
}

/** The access of the game. */
export interface Pass {
  account: string;
  access: string;
}

/** Epic says no, which trying again would not change. */
export class Refused extends Error {
  readonly code: string;

  constructor(code: string) {
    // Never the answer itself, which may hold something private.
    super(`Epic refused: ${code}`);
    this.code = code;
  }
}

type Fields = Record<string, unknown>;

export class Epic {
  readonly #launcher: string;
  readonly #game: string;

  constructor(launcher = LAUNCHER, game = GAME) {
    this.#launcher = launcher;
    this.#game = game;
  }

  link(code: string): Promise<Link> {
    return this.#link({ grant_type: "authorization_code", code });
  }

  renew({ refresh }: Link): Promise<Link> {
    return this.#link({ grant_type: "refresh_token", refresh_token: refresh });
  }

  async pass({ access }: Link): Promise<Pass> {
    const exchange = await ask(`${this.#launcher}/exchange`, { headers: { Authorization: `bearer ${access}` } });
    const answer = await ask(
      `${this.#game}/token`,
      form(GAME_CLIENT, {
        grant_type: "exchange_code",
        exchange_code: needed(exchange.code),
        deployment_id: DEPLOYMENT,
        scope: "basic_profile",
      }),
    );
    return { account: needed(answer.account_id), access: needed(answer.access_token) };
  }

  /** Ends the access of the game. */
  async end({ access }: Pass): Promise<void> {
    await ask(`${this.#game}/revoke`, form(GAME_CLIENT, { token: access }));
  }

  /** Ends the access of the launcher that was given here, and no other. */
  async unlink({ access }: Link): Promise<void> {
    await ask(`${this.#launcher}/sessions/kill/${encodeURIComponent(access)}`, {
      method: "DELETE",
      headers: { Authorization: `bearer ${access}` },
    });
  }

  async #link(content: Record<string, string>): Promise<Link> {
    const answer = await ask(
      `${this.#launcher}/token`,
      form(LAUNCHER_CLIENT, { ...content, token_type: "eg1" }),
    );
    const access = needed(answer.access_token);
    const accessUntil = after(answer.expires_in);
    return {
      access,
      accessUntil,
      refresh: needed(answer.refresh_token),
      refreshUntil: after(answer.refresh_expires),
    };
  }
}

function form(client: string, content: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(client).toString("base64")}` },
    body: new URLSearchParams(content),
  };
}

async function ask(url: string, request: RequestInit): Promise<Fields> {
  const response = await fetch(url, { ...request, signal: AbortSignal.timeout(TIMEOUT) });
  const answer: unknown = await response.json().catch(() => null);
  const fields = typeof answer === "object" && answer !== null ? (answer as Fields) : {};
  if (response.ok) return fields;
  if (response.status >= 500 || response.status === 429) {
    throw new Error(`Epic does not answer well (${response.status})`);
  }
  throw new Refused(text(fields.errorCode) ?? text(fields.error) ?? String(response.status));
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
function needed(value: unknown): string {
  const known = text(value);
  if (known === null) throw new Error("Epic gave an incomplete answer");
  return known;
}
const after = (seconds: unknown) => Date.now() + (typeof seconds === "number" ? seconds : 0) * 1000;
