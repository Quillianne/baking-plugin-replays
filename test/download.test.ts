/** Signing in and reading the matches, against servers that answer as the real ones. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { Epic, Refused, type Pass } from "../src/download/epic.ts";
import { NotAccepted, download, lastMatches, readMatches, sign } from "../src/download/history.ts";
import { SIGN_IN, codeIn } from "../src/download/page.ts";
import { KNOWN, buildOf, latest, parse } from "../src/download/version.ts";

const PASS: Pass = { account: "abc", access: "access" };

async function serve(context: TestContext, answer: RequestListener, socket?: (request: IncomingMessage, stream: Duplex) => void) {
  const server = createServer(answer);
  if (socket) server.on("upgrade", socket);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function bodyOf(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const part of request) body += part;
  return body;
}

/** The smallest one that a client accepts: text only, in one part. */
function talk(request: IncomingMessage, stream: Duplex, reply: (text: string) => string[]): void {
  const key = `${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
  const accept = createHash("sha1").update(key).digest("base64");
  stream.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  stream.on("error", () => {});
  stream.on("data", (frame: Buffer) => {
    if ((frame[0] ?? 0) % 16 !== 1) return void stream.end();
    const long = (frame[1] ?? 0) % 128 === 126;
    const start = long ? 4 : 2;
    const mask = frame.subarray(start, start + 4);
    const text = frame.subarray(start + 4).map((byte, at) => byte ^ (mask[at % 4] ?? 0));
    for (const answer of reply(Buffer.from(text).toString())) {
      const content = Buffer.from(answer);
      const size = content.length < 126 ? [content.length] : [126, content.length >> 8, content.length % 256];
      stream.write(Buffer.concat([Buffer.from([0x81, ...size]), content]));
    }
  });
}

test("goes from the code of Epic to the access of the game", async (context) => {
  const asked: [string | undefined, Record<string, string>][] = [];
  const host = await serve(context, async (request, response) => {
    const body = Object.fromEntries(new URLSearchParams(await bodyOf(request)));
    asked.push([`${request.method} ${request.url}`, body]);
    const answers: Record<string, object> = {
      "/launcher/token": { access_token: "wide", refresh_token: "next", expires_in: 60, refresh_expires: 120 },
      "/launcher/exchange": { code: "exchange" },
      "/game/token": { account_id: "abc", access_token: "narrow" },
    };
    response.end(JSON.stringify(answers[request.url ?? ""] ?? {}));
  });
  const epic = new Epic(`http://${host}/launcher`, `http://${host}/game`);
  const link = await epic.link("code");
  assert.deepEqual([link.access, link.refresh], ["wide", "next"]);
  assert.ok(link.refreshUntil > link.accessUntil);
  const pass = await epic.pass(await epic.renew(link));
  assert.deepEqual(pass, { account: "abc", access: "narrow" });
  await epic.end(pass);
  await epic.unlink(link);
  assert.deepEqual(asked.map(([request]) => request), [
    "POST /launcher/token", "POST /launcher/token", "GET /launcher/exchange", "POST /game/token",
    "POST /game/revoke", "DELETE /launcher/sessions/kill/wide",
  ]);
  assert.equal(asked[0]?.[1].code, "code");
  assert.equal(asked[1]?.[1].refresh_token, "next");
  assert.equal(asked[3]?.[1].exchange_code, "exchange");
});

test("tells when Epic refuses, without what it said", async (context) => {
  const host = await serve(context, (_, response) => {
    response.writeHead(400).end(JSON.stringify({ errorCode: "errors.invalid", errorMessage: "for abc" }));
  });
  await assert.rejects(new Epic(`http://${host}`).link("code"), (error) => {
    assert.ok(error instanceof Refused);
    return error.code === "errors.invalid" && !error.message.includes("abc");
  });
});

test("finds the code in what the user copied", () => {
  const code = "0123456789abcdef0123456789abcdef";
  assert.equal(codeIn(` ${code}\n`), code);
  assert.equal(codeIn(`{"redirectUrl":"https://localhost/?code=x","authorizationCode":"${code}","sid":null}`), code);
  assert.equal(codeIn("hello"), null);
  assert.equal(codeIn('{"authorizationCode":null}'), null);
  assert.equal(new URL(SIGN_IN).hostname, "www.epicgames.com");
});

test("reads the last matches as the game does", async (context) => {
  let headers: IncomingMessage["headers"] = {};
  let host = "";
  host = await serve(
    context,
    async (request, response) => {
      const body = await bodyOf(request);
      assert.equal(request.url, "/Auth/AuthPlayer/v2");
      assert.equal(request.headers.psysig, sign(body));
      assert.equal(JSON.parse(body).PlayerID, "abc");
      const Result = { PerConURLv2: `ws://${host}/`, PsyToken: "token", SessionID: "session" };
      response.end(JSON.stringify({ Result }));
    },
    (request, stream) => {
      ({ headers } = request);
      talk(request, stream, (text) => {
        assert.match(text, /^PsyService: Matches\/GetMatchHistory v1\r\nPsyRequestID: PsyNetMessage_X_1\r\n/);
        const Match = { MatchGUID: "ABC", RecordStartTimestamp: 1000, Playlist: 13, Team0Score: 2, Team1Score: 1 };
        const Result = { Matches: [{ ReplayUrl: "https://example.org/a", Match }] };
        return [
          'PsyService: Friends/News v1\r\n\r\n{"Result":{}}',
          `PsyResponseID: PsyNetMessage_X_1\r\n\r\n${JSON.stringify({ Result })}`,
        ];
      });
    },
  );
  assert.deepEqual(await lastMatches(PASS, KNOWN, `http://${host}`), [
    { id: "ABC", startedAt: 1_000_000, playlist: 13, score: [2, 1], replay: "https://example.org/a" },
  ]);
  assert.deepEqual([headers.psytoken, headers.psysessionid, headers.psybuildid], ["token", "session", buildOf(KNOWN.game)]);
  assert.equal(headers["user-agent"], `RL Win/${KNOWN.game} gzip`);
});

test("tells a refusal from a failure", async (context) => {
  const refuses = await serve(context, (_, response) => {
    response.end(JSON.stringify({ Error: { Type: "InvalidVersion", Message: "" } }));
  });
  await assert.rejects(lastMatches(PASS, KNOWN, `http://${refuses}`), NotAccepted);
  const fails = await serve(context, (_, response) => void response.writeHead(503).end());
  await assert.rejects(lastMatches(PASS, KNOWN, `http://${fails}`), (error) => !(error instanceof NotAccepted));
});

test("leaves out what cannot be a match, and keeps the last one first", () => {
  const match = (MatchGUID: unknown, RecordStartTimestamp: number) => ({ ReplayUrl: "", Match: { MatchGUID, RecordStartTimestamp } });
  const matches = readMatches({ Matches: [match("A", 1), match("../B", 2), match(null, 3), match("C", 4)] });
  assert.deepEqual(matches.map(({ id, replay }) => [id, replay]), [["C", null], ["A", null]]);
  assert.deepEqual(readMatches({}), []);
});

test("downloads only from a safe address", async () => {
  await assert.rejects(download("http://example.org/a"));
  const asked: string[] = [];
  const get = async (url: unknown) => (asked.push(String(url)), new Response("replay"));
  await download("http://api.rlpp.psynet.gg/Match.replay?Signature=a%2Fb", get as typeof fetch);
  assert.deepEqual(asked, ["https://api.rlpp.psynet.gg/Match.replay?Signature=a%2Fb"]);
  assert.equal((await download("https://example.org/a", get as typeof fetch)).toString(), "replay");
});

test("knows the builds of the game", async (context) => {
  assert.equal(buildOf("260316.80791.512269"), "1210528741");
  assert.equal(buildOf("260506.26700.517210"), "-1652286008");
  const secret = "0".repeat(64);
  const source = `const (\n\tgameVersion  = "1.2.3"\n\tfeatureSet   = "Update_1"\n\tbuildSecret  = "${secret}"\n)`;
  assert.deepEqual(parse(source), { game: "1.2.3", features: "Update_1", secret });
  assert.equal(parse(source.replace("1.2.3", '1.2.3\\r\\nX')), null);
  const host = await serve(context, (_, response) => void response.writeHead(404).end());
  assert.equal(await latest(`http://${host}/`), null);
});
