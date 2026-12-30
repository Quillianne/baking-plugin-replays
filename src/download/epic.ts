/**
 * Signs in to Epic, on the page of Epic: neither the name nor the password of the
 * user ever comes here.
 *
 * Epic offers no access to the matches of a player. This asks as the game does,
 * following what the community found out, see https://github.com/dank/rlapi.
 */

const API = "https://api.epicgames.dev/epic/oauth/v2";
/** Rocket League, as Epic knows it. The same for every player, in the game itself. */
const CLIENT = "xyza7891p5D7s9R6Gm6moTHWGloerp7B";
const SECRET = "Knh18du4NVlFs+3uQ+ZPpDCVto0WYf4yXP8+OcwVt1o";
const DEPLOYMENT = "da32ae9c12ae40e8a112c52e1f17f3ba";
const TIMEOUT = 30_000;

/** What the user has to do. */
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

export interface Pass {
  account: string;
  access: string;
  accessUntil: number;
  /** Gives a new pass, once. */
  refresh: string;
  refreshUntil: number;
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

export class Epic {
  readonly #api: string;

  constructor(api = API) {
    this.#api = api;
  }

  async invite(): Promise<Invitation> {
    const answer = await this.#ask("deviceAuthorization", { client_id: CLIENT });
    const url = text(answer.verification_uri_complete) ?? text(answer.verification_uri);
    const [code, secret] = [text(answer.user_code), text(answer.device_code)];
    if (!url || !code || !secret || !isOfEpic(url)) throw new Error("Epic gave no page to sign in");
    return {
      url,
      code,
      secret,
      until: Date.now() + (number(answer.expires_in) ?? 600) * 1000,
      every: Math.max(number(answer.interval) ?? 10, 1) * 1000,
    };
  }

  /** Waits for the user to finish on the page of Epic. `null` when they did not in time. */
  async wait(invitation: Invitation, signal: AbortSignal): Promise<Pass | null> {
    let { every } = invitation;
    while (Date.now() + every < invitation.until) {
      if (!(await pause(every, signal))) return null;
      try {
        return await this.#pass({ grant_type: "device_code", device_code: invitation.secret });
      } catch (error) {
        if (!(error instanceof Refused)) continue;
        if (error.code.endsWith("slow_down")) every += 5000;
        // Any other one means that the user has not finished.
        else if (/denied|expired|cancel/.test(error.code)) throw error;
      }
    }
    return null;
  }

  refresh({ refresh }: Pass): Promise<Pass> {
    return this.#pass({ grant_type: "refresh_token", refresh_token: refresh });
  }

  /** Ends the pass at Epic too. */
  async revoke({ access }: Pass): Promise<void> {
    await this.#ask("revoke", { token: access });
  }

  async #pass(form: Record<string, string>): Promise<Pass> {
    const answer = await this.#ask("token", {
      ...form,
      deployment_id: DEPLOYMENT,
      scope: "basic_profile",
    });
    const [account, access] = [text(answer.account_id), text(answer.access_token)];
    const refresh = text(answer.refresh_token);
    if (!account || !access || !refresh) throw new Error("Epic gave an incomplete answer");
    const after = (seconds: unknown) => Date.now() + (number(seconds) ?? 0) * 1000;
    return {
      account,
      access,
      accessUntil: after(answer.expires_in),
      refresh,
      refreshUntil: after(answer.refresh_expires_in),
    };
  }

  async #ask(path: string, form: Record<string, string>): Promise<Record<string, unknown>> {
    const response = await fetch(`${this.#api}/${path}`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString("base64")}` },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const answer: unknown = await response.json().catch(() => null);
    const known = typeof answer === "object" && answer !== null ? (answer as Record<string, unknown>) : {};
    if (response.ok) return known;
    if (response.status >= 500 || response.status === 429) {
      throw new Error(`Epic does not answer well (${response.status})`);
    }
    throw new Refused(text(known.errorCode) ?? text(known.error) ?? String(response.status));
  }
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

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
