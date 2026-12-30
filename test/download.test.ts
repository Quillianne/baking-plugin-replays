/** Signing in and reading the matches, against servers that answer as the real ones. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { Epic, Refused, type Pass } from "../src/download/epic.ts";
import { NotAccepted, download, lastMatches, readMatches, sign } from "../src/download/history.ts";
import { KNOWN, buildOf, latest, parse } from "../src/download/version.ts";

const PASS: Pass = { account: "abc", access: "access", accessUntil: 0, refresh: "refresh", refreshUntil: 0 };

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

test("waits until the user signed in on the page of Epic", async (context) => {
  const forms: URLSearchParams[] = [];
  const answers = [
    [400, { errorCode: "errors.com.epicgames.account.oauth.authorization_pending" }],
    [200, { account_id: "abc", access_token: "a", refresh_token: "r", expires_in: 60, refresh_expires_in: 120 }],
  ] as const;
  const host = await serve(context, async (request, response) => {
    if (request.url === "/deviceAuthorization") {
      const invitation = { verification_uri: "https://www.epicgames.com/activate", user_code: "ABCD", device_code: "secret", expires_in: 60, interval: 1 };
      return void response.end(JSON.stringify(invitation));
    }
    forms.push(new URLSearchParams(await bodyOf(request)));
    const [status, answer] = answers[forms.length - 1]!;
    response.writeHead(status).end(JSON.stringify(answer));
  });
  const epic = new Epic(`http://${host}`);
  const invitation = await epic.invite();
  assert.deepEqual([invitation.url, invitation.code], ["https://www.epicgames.com/activate", "ABCD"]);
  const pass = await epic.wait({ ...invitation, every: 5 }, new AbortController().signal);
  assert.deepEqual([pass?.account, pass?.access, pass?.refresh], ["abc", "a", "r"]);
  assert.equal(forms.length, 2);
  assert.equal(forms[1]?.get("device_code"), "secret");
});

test("stops waiting when the user gives up, or when Epic refuses", async (context) => {
  const host = await serve(context, (_, response) => {
    response.writeHead(400).end(JSON.stringify({ errorCode: "errors.access_denied", errorMessage: "for abc" }));
  });
  const epic = new Epic(`http://${host}`);
  const invitation = { url: "", code: "", secret: "", until: Date.now() + 60_000, every: 5 };
  await assert.rejects(epic.wait(invitation, new AbortController().signal), (error) => {
    assert.ok(error instanceof Refused);
    return !error.message.includes("abc");
  });
  assert.equal(await epic.wait(invitation, AbortSignal.abort()), null);
});

test("only shows a page of Epic", async (context) => {
  const host = await serve(context, (_, response) => {
    response.end(JSON.stringify({ verification_uri: "https://epicgames.com.example.org/", user_code: "A", device_code: "B" }));
  });
  await assert.rejects(new Epic(`http://${host}`).invite());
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
