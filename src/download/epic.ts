/**
 * Signs in to Epic, on its own page: neither the name nor the password of the user ever
 * comes here.
 *
 * Epic offers no access to the matches of a player. This asks as its launcher and the
 * game do, following what the community found out, see https://github.com/dank/rlapi
 * and https://github.com/derrod/legendary.
 *
 * There are two ways, and the user chooses:
 * - `limited` is the access of the game. It ends when it is not renewed for 8 hours.
 * - `lasting` is the access of the launcher, which reaches much more than the game. It
 *   only serves to get the one of the game, which lasts as long as one download.
 */

const LAUNCHER = "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth";
const GAME = "https://api.epicgames.dev/epic/oauth/v2";
/** As Epic knows its launcher and Rocket League. The same for every player. */
const LAUNCHER_CLIENT = "34a02cf8f4414e29b15921876da36f9a:daafbccc737745039dffe53d94fc76cf";
const GAME_CLIENT = "xyza7891p5D7s9R6Gm6moTHWGloerp7B:Knh18du4NVlFs+3uQ+ZPpDCVto0WYf4yXP8+OcwVt1o";
const FOR_GAME = { deployment_id: "da32ae9c12ae40e8a112c52e1f17f3ba", scope: "basic_profile" };
/** Its servers turn away what does not say that it is the launcher. */
const LAUNCHER_NAME = "UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit";
const TIMEOUT = 30_000;

export interface Link {
  kind: "limited" | "lasting";
  account: string;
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

/** What the user has to do for a limited link. */
export interface Invitation {
  /** The page of Epic. */
  url: string;
  /** To check there that it is the same one. */
  code: string;
  /** Milliseconds since the Unix epoch. */
  until: number;
  every: number;
  secret: string;
}

type Fields = Record<string, unknown>;

export class Epic {
  readonly #launcher: string;
  readonly #game: string;

  constructor(launcher = LAUNCHER, game = GAME) {
    this.#launcher = launcher;
    this.#game = game;
  }

  async invite(): Promise<Invitation> {
    const [client_id = ""] = GAME_CLIENT.split(":");
    const answer = await ask(`${this.#game}/deviceAuthorization`, form(GAME_CLIENT, { client_id }));
    const url = needed(answer.verification_uri_complete ?? answer.verification_uri);
    if (!isOfEpic(url)) throw new Error("Epic gave no page to sign in");
    const every = typeof answer.interval === "number" ? answer.interval : 10;
    return {
      url,
      code: needed(answer.user_code),
      secret: needed(answer.device_code),
      until: after(answer.expires_in),
      every: Math.max(every, 1) * 1000,
    };
  }

  /** Waits for the user to finish on the page of Epic. `null` when they did not in time. */
  async wait(invitation: Invitation, signal: AbortSignal): Promise<Link | null> {
    let { every } = invitation;
    while (Date.now() + every < invitation.until) {
      if (!(await pause(every, signal))) return null;
      try {
        return await this.#limited({ grant_type: "device_code", device_code: invitation.secret });
      } catch (error) {
        if (!(error instanceof Refused)) continue;
        if (error.code.endsWith("slow_down")) every += 5000;
        // Any other one means that the user has not finished.
        else if (/denied|expired|cancel/.test(error.code)) throw error;
      }
    }
    return null;
  }

  /** A lasting link, from the code that the page of Epic shows: see `page.ts`. */
  link(code: string): Promise<Link> {
    return this.#lasting({ grant_type: "authorization_code", code });
  }

  renew({ kind, refresh }: Link): Promise<Link> {
    const content = { grant_type: "refresh_token", refresh_token: refresh };
    return kind === "limited" ? this.#limited(content) : this.#lasting(content);
  }

  async pass({ kind, account, access }: Link): Promise<Pass> {
    if (kind === "limited") return { account, access };
    const exchange = await ask(`${this.#launcher}/exchange`, { headers: { Authorization: `bearer ${access}` } });
    const answer = await ask(
      `${this.#game}/token`,
      form(GAME_CLIENT, {
        grant_type: "exchange_code",
        exchange_code: needed(exchange.code),
        ...FOR_GAME,
      }),
    );
    return { account: needed(answer.account_id), access: needed(answer.access_token) };
  }

  /** Ends the access of the game, unless it is the link itself. */
  async end({ access }: Pass, link: Link): Promise<void> {
    if (access !== link.access) await this.#revoke(access);
  }

  async #revoke(access: string): Promise<void> {
    await ask(`${this.#game}/revoke`, form(GAME_CLIENT, { token: access }));
  }

  /** Ends the access that was given here, and no other. */
  async unlink({ kind, access }: Link): Promise<void> {
    if (kind === "limited") return this.#revoke(access);
    await ask(`${this.#launcher}/sessions/kill/${encodeURIComponent(access)}`, {
      method: "DELETE",
      headers: { Authorization: `bearer ${access}` },
    });
  }

  async #limited(content: Record<string, string>): Promise<Link> {
    const answer = await ask(`${this.#game}/token`, form(GAME_CLIENT, { ...content, ...FOR_GAME }));
    return linkOf("limited", answer, answer.refresh_expires_in);
  }

  async #lasting(content: Record<string, string>): Promise<Link> {
    const answer = await ask(
      `${this.#launcher}/token`,
      form(LAUNCHER_CLIENT, { ...content, token_type: "eg1" }),
    );
    return linkOf("lasting", answer, answer.refresh_expires);
  }
}

function linkOf(kind: Link["kind"], answer: Fields, refreshSeconds: unknown): Link {
  return {
    kind,
    account: needed(answer.account_id),
    access: needed(answer.access_token),
    accessUntil: after(answer.expires_in),
    refresh: needed(answer.refresh_token),
    refreshUntil: after(refreshSeconds),
  };
}

function form(client: string, content: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(client).toString("base64")}` },
    body: new URLSearchParams(content),
  };
}

async function ask(url: string, request: RequestInit): Promise<Fields> {
  const headers = { ...request.headers, "User-Agent": LAUNCHER_NAME };
  const response = await fetch(url, { ...request, headers, signal: AbortSignal.timeout(TIMEOUT) });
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

function isOfEpic(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && /(^|\.)epicgames\.(com|dev)$/.test(hostname);
}

/** `false` when it was cut short. */
function pause(time: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const stop = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve(true);
    }, time);
    signal.addEventListener("abort", stop, { once: true });
  });
}
