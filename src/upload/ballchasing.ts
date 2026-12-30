/** Sends replays to ballchasing.com, with its documented API: https://ballchasing.com/doc/api */

const API = "https://ballchasing.com/api";
const TIMEOUT = 60_000;

export type Visibility = "private" | "unlisted" | "public";
export const VISIBILITIES: Visibility[] = ["private", "unlisted", "public"];

/** The key of the user is not, or no longer, one of the site. */
export class BadKey extends Error {}
/** The site does not want this replay, now or later. */
export class NotTaken extends Error {}

export class Ballchasing {
  readonly #api: string;

  constructor(api = API) {
    this.#api = api;
  }

  /** Fails when the key is not a good one. */
  async check(key: string): Promise<void> {
    await this.#ask("/", key, {});
  }

  /** Gives the address of the replay on the site, even if it was already there. */
  async send(key: string, name: string, file: Uint8Array, visibility: Visibility): Promise<string> {
    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(file)]), `${name}.replay`);
    const answer = await this.#ask(`/v2/upload?visibility=${visibility}`, key, { method: "POST", body });
    const { id } = answer;
    if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) throw new Error("ballchasing.com gave no replay");
    return `https://ballchasing.com/replay/${id}`;
  }

  async #ask(path: string, key: string, request: RequestInit): Promise<Record<string, unknown>> {
    const response = await fetch(this.#api + path, {
      ...request,
      headers: { Authorization: key },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const { status } = response;
    if (status === 401 || status === 403) throw new BadKey("ballchasing.com refuses the key");
    // 409 is for a replay that the site already has.
    if (!response.ok && status !== 409) {
      const said = `ballchasing.com answered ${status}`;
      throw status >= 500 || status === 429 ? new Error(said) : new NotTaken(said);
    }
    const answer: unknown = await response.json().catch(() => null);
    return typeof answer === "object" && answer !== null ? (answer as Record<string, unknown>) : {};
  }
}
