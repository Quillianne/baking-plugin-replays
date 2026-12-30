/**
 * Tries the download with a real account, away from the app: `node tools/try-download.ts`,
 * with `limited` for the limited link.
 *
 * Opens a page on this PC only, where the user pastes what Epic shows. Keeps at most
 * three replays and a report without names in `try-download`, then ends the access.
 */

import { randomBytes } from "node:crypto";
import { access, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Epic, Refused, type Link } from "../src/download/epic.ts";
import { NotAccepted, download, lastMatches } from "../src/download/history.ts";
import { SIGN_IN, codeIn } from "../src/download/page.ts";
import { KNOWN, latest } from "../src/download/version.ts";
import { parseHeader } from "../src/header.ts";
import { identifier } from "../src/matching.ts";

const PATIENCE = 20 * 60_000;
const folder = join(process.cwd(), "try-download");
const report: Record<string, unknown> = { date: new Date().toISOString(), node: process.version };
const days = (until: number) => Math.round((until - Date.now()) / 8_640_000) / 10;

// How many matches the servers give, and the names of their fields, never what they hold.
const parse = JSON.parse;
JSON.parse = (text: string) => {
  const value = parse(text);
  const matches = value?.Result?.Matches;
  if (matches !== undefined) {
    report.received = Array.isArray(matches) ? matches.length : String(matches);
    report.fields = Array.isArray(matches) && matches[0] ? Object.keys(matches[0]) : [];
  }
  return value;
};

/** Waits for what the user pastes, on a page that only this PC can open. */
function askCode(): Promise<string> {
  const path = `/${randomBytes(12).toString("hex")}`;
  return new Promise((resolve, reject) => {
    const server = createServer(async (request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.setHeader("Referrer-Policy", "no-referrer");
      if (request.url !== path) return void response.writeHead(404).end();
      if (request.method !== "POST") return void response.end(PAGE);
      let body = "";
      for await (const part of request) if (body.length < 10_000) body += part;
      const code = codeIn(new URLSearchParams(body).get("code") ?? "");
      if (!code) return void response.end(`<p>Aucun code dans ce texte, réessaie.</p>${PAGE}`);
      response.end("<p>C’est bon, tu peux fermer cette page. / You can close this page.</p>");
      clearTimeout(timer);
      server.close();
      resolve(code);
    });
    const timer = setTimeout(() => (server.close(), reject(new Error("nobody came"))), PATIENCE);
    server.listen(0, "127.0.0.1", () => {
      console.log(`PAGE: http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
    });
  });
}
const PAGE = `<!doctype html><meta charset="utf-8"><title>Try the download</title>
<style>body{max-width:40em;margin:3em auto;padding:0 1em;font:18px/1.6 system-ui}input,button{font:inherit;padding:.4em}</style>
<ol><li><a href="${SIGN_IN.replaceAll("&", "&amp;")}" target="_blank" rel="noreferrer">Epic</a> : connecte-toi avec le compte secondaire / sign in with the other account.</li>
<li>Copie tout le texte affiché / copy all the text that it shows.</li>
<li><form method="post"><input type="password" name="code" autocomplete="off" aria-label="Code"> <button>OK</button></form></li></ol>`;

const epic = new Epic();
const isLimited = process.argv[2] === "limited";

async function limited(): Promise<Link> {
  report.step = "sign in";
  const invitation = await epic.invite();
  console.log(`PAGE: ${invitation.url}\nCODE: ${invitation.code}`);
  const given = await epic.wait(invitation, new AbortController().signal);
  if (!given) throw new Error("nobody came");
  return given;
}

async function lasting(): Promise<Link> {
  // A code that cannot be right: the answer tells whether Epic listens at all.
  report.step = "reach Epic";
  const answer = await epic.link("0".repeat(32)).then(() => "", (error: unknown) => (error instanceof Refused ? error.code : String(error)));
  report.reached = answer;
  if (!answer.includes("oauth")) throw new Error("Epic does not listen");
  report.step = "sign in";
  return epic.link(await askCode());
}

let link: Link | null = null;
try {
  link = isLimited ? await limited() : await lasting();
  report.linkDays = days(link.refreshUntil);
  report.step = "renew";
  link = await epic.renew(link);
  report.renewedDays = days(link.refreshUntil);
  report.step = "game access";
  const pass = await epic.pass(link);
  report.step = "history";
  const matches = await lastMatches(pass, KNOWN)
    .catch(async (error: unknown) => {
      const found = error instanceof NotAccepted ? await latest() : null;
      if (!found) throw error;
      report.newerVersion = found.game !== KNOWN.game;
      return lastMatches(pass, found);
    })
    .finally(() => epic.end(pass, link as Link).catch(() => {}));
  const some = matches.filter(({ replay }) => replay);
  report.matches = matches.length;
  report.withReplay = some.length;
  report.step = "download";
  await mkdir(folder, { recursive: true });
  // The same account gives the same matches with both links.
  const pathOf = (id: string) => join(folder, `${identifier(id)}.replay`);
  const before = await Promise.all(matches.map(({ id }) => access(pathOf(id)).then(() => 1, () => 0)));
  report.alreadyHere = before.reduce<number>((sum, one) => sum + one, 0);
  const files: object[] = [];
  report.files = files;
  for (const match of some.slice(0, 3)) {
    const address = new URL(match.replay ?? "");
    const file = await download(address.href);
    const header = parseHeader(file);
    await writeFile(pathOf(match.id), file);
    files.push({
      from: `${address.protocol}//${address.hostname}`,
      kilobytes: Math.round(file.length / 1024),
      sameId: identifier(header.guid ?? "") === identifier(match.id),
      sameScore: header.score.join() === match.score.join(),
      minutesApart: header.playedAt && Math.round((header.playedAt - match.startedAt) / 60_000),
    });
  }
  report.step = files.length ? "done" : "nothing to download";
} catch (error) {
  // A code at most, never what a server answered.
  report.error = error instanceof Refused ? error.code : error instanceof Error ? error.message : "unknown";
} finally {
  report.unlinked = link && (await epic.unlink(link).then(() => true, () => false));
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
