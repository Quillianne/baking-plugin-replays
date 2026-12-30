/**
 * Asks the servers of the game for the last matches of the user, each with the
 * address of its replay.
 *
 * Only these two requests are made: to sign in, and to read the matches. The
 * servers may keep one connection for each player, so never do this while the user
 * plays.
 */

import { createHmac } from "node:crypto";
import type { Pass } from "./epic.ts";
import { buildOf, type Version } from "./version.ts";

const API = "https://api.rlpp.psynet.gg/rpc";
/** Signs what the game sends. The same for every player. */
const SIGNING = "c338bd36fb8c42b1a431d30add939fc7";
const TIMEOUT = 20_000;
const LARGEST_REPLAY = 64 * 1024 * 1024;

export interface PastMatch {
  /** As the replay has it. */
  id: string;
  /** Milliseconds since the Unix epoch. */
  startedAt: number;
  playlist: number;
  score: [number, number];
  /** Where its replay is, when the servers have it. */
  replay: string | null;
}

/** The servers do not accept the request: the game may have been updated. */
export class NotAccepted extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`the servers of the game refused: ${reason}`);
    this.reason = reason;
  }
}

export async function lastMatches(pass: Pass, version: Version, api = API): Promise<PastMatch[]> {
  const socket = await connect(await signIn(pass, version, api), version);
  try {
    const answer = await request(socket, "Matches/GetMatchHistory v1", {
      PlayerID: `Epic|${pass.account}|0`,
    });
    return readMatches(answer);
  } finally {
    socket.close();
  }
}

interface Session {
  url: string;
  token: string;
  id: string;
}

async function signIn(pass: Pass, version: Version, api: string): Promise<Session> {
  const body = JSON.stringify({
    Platform: "Epic",
    PlayerName: "",
    PlayerID: pass.account,
    Language: "INT",
    AuthTicket: pass.access,
    BuildRegion: "",
    FeatureSet: version.features,
    Device: "PC",
    LocalFirstPlayerID: `Epic|${pass.account}|0`,
    bSkipAuth: false,
    bSetAsPrimaryAccount: true,
    EpicAuthTicket: pass.access,
    EpicAccountID: pass.account,
  });
  const response = await fetch(`${api}/Auth/AuthPlayer/v2`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": `RL Win/${version.game} gzip (x86_64-pc-win32) curl-7.67.0 Schannel`,
      PsyBuildID: buildOf(version.game),
      PsyEnvironment: "Prod",
      PsyRequestID: "PsyNetMessage_X_0",
      PsySig: sign(body),
      PsyBuildSecret: version.secret,
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (response.status >= 500) throw new Error(`the servers of the game do not answer well (${response.status})`);
  if (!response.ok) throw new NotAccepted(String(response.status));
  const result = resultOf(await response.json());
  const [url, token, id] = [result.PerConURLv2, result.PsyToken, result.SessionID];
  if (typeof url !== "string" || typeof token !== "string" || typeof id !== "string") {
    throw new Error("the servers of the game gave an incomplete answer");
  }
  return { url, token, id };
}

/** Node's own, which can send headers, unlike what its types say. */
const Socket = WebSocket as unknown as new (
  url: string,
  options: { headers: Record<string, string> },
) => WebSocket;

function connect({ url, token, id }: Session, version: Version): Promise<WebSocket> {
  const socket = new Socket(url, {
    headers: {
      PsyBuildID: buildOf(version.game),
      "User-Agent": `RL Win/${version.game} gzip`,
      PsyEnvironment: "Prod",
      PsyToken: token,
      PsySessionID: id,
    },
  });
  return within(socket, (resolve) => (socket.onopen = () => resolve(socket)));
}

/** One line for each header, an empty one, then the content. */
function request(socket: WebSocket, service: string, content: object): Promise<Record<string, unknown>> {
  const id = "PsyNetMessage_X_1";
  const body = JSON.stringify(content);
  const answer = within<Record<string, unknown>>(socket, (resolve, reject) => {
    socket.onmessage = ({ data }) => {
      const [head = "", ...rest] = String(data).split("\r\n\r\n");
      // Others tell what happens to the friends of the user, and so on.
      if (!head.split("\r\n").some((line) => /^PsyResponseID:\s*(.*)$/.exec(line)?.[1]?.trim() === id)) return;
      try {
        resolve(resultOf(JSON.parse(rest.join("\r\n\r\n"))));
      } catch (error) {
        reject(error);
      }
    };
  });
  socket.send(`PsyService: ${service}\r\nPsyRequestID: ${id}\r\nPsySig: ${sign(body)}\r\n\r\n${body}`);
  return answer;
}

function within<T>(
  socket: WebSocket,
  start: (resolve: (value: T) => void, reject: (error: unknown) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (why: string) => {
      clearTimeout(timer);
      socket.close();
      reject(new Error(why));
    };
    const timer = setTimeout(() => fail("the servers of the game do not answer"), TIMEOUT);
    socket.onerror = () => fail("the connection to the servers of the game failed");
    socket.onclose = () => fail("the servers of the game closed the connection");
    start(
      (value) => (clearTimeout(timer), resolve(value)),
      (error) => (clearTimeout(timer), reject(error)),
    );
  });
}

export function sign(body: string): string {
  return createHmac("sha256", SIGNING).update(`-${body}`).digest("base64");
}

function resultOf(answer: unknown): Record<string, unknown> {
  const { Result, Error: error } = answer as { Result?: unknown; Error?: { Type?: unknown } | null };
  if (error) throw new NotAccepted(String(error.Type ?? "unknown"));
  if (typeof Result !== "object" || Result === null) {
    throw new Error("the servers of the game gave an incomplete answer");
  }
  return Result as Record<string, unknown>;
}

/** The most recent first. */
export function readMatches({ Matches }: Record<string, unknown>): PastMatch[] {
  if (!Array.isArray(Matches)) return [];
  return Matches.flatMap(({ ReplayUrl, Match }): PastMatch[] => {
    if (typeof Match?.MatchGUID !== "string" || !/^[\w-]{1,64}$/.test(Match.MatchGUID)) return [];
    const number = (value: unknown) => (typeof value === "number" ? value : 0);
    return [{
      id: Match.MatchGUID,
      startedAt: number(Match.RecordStartTimestamp) * 1000,
      playlist: number(Match.Playlist),
      score: [number(Match.Team0Score), number(Match.Team1Score)],
      replay: typeof ReplayUrl === "string" && URL.canParse(ReplayUrl) ? ReplayUrl : null,
    }];
  }).sort((a, b) => b.startedAt - a.startedAt);
}

/** Its content, checked by the caller before it is kept. */
export async function download(url: string, get: typeof fetch = fetch): Promise<Buffer> {
  const address = new URL(url);
  // The servers give an address without encryption, and answer with it too.
  if (address.hostname.endsWith(".psynet.gg")) address.protocol = "https:";
  if (address.protocol !== "https:") throw new Error("the address of the replay is not safe");
  const response = await get(address, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) throw new Error(`the replay could not be downloaded (${response.status})`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > LARGEST_REPLAY) throw new Error("this is not a replay");
    parts.push(part);
  }
  return Buffer.concat(parts);
}
