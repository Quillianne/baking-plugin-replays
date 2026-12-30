/** The version of the game, which its servers want to know. It changes with each update. */

const LATEST = "https://raw.githubusercontent.com/dank/rlapi/master/psynet.go";
const TIMEOUT = 15_000;

export interface Version {
  game: string;
  features: string;
  secret: string;
}

/** The last one known when this was written. */
export const KNOWN: Version = {
  game: "261215.33795.537503",
  features: "PrimeUpdate61_FD47A7FCEE3748DC1C12691FB9E6E99A",
  secret: "e7d7c4d132aabb2d49aa1cdc89bea2023ef1506c98b32a6f635b9a04952c0be5",
};

/** What the community found since. Only read, never run. */
export async function latest(url = LATEST): Promise<Version | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null);
  return response?.ok ? parse(await response.text()) : null;
}

export function parse(source: string): Version | null {
  const [game, features, secret] = [
    /^\s*gameVersion\s*=\s*"(\d+\.\d+\.\d+)"/m,
    /^\s*featureSet\s*=\s*"(\w{1,100})"/m,
    /^\s*buildSecret\s*=\s*"([0-9a-f]{64})"/m,
  ].map((shape) => shape.exec(source)?.[1]);
  return game && features && secret ? { game, features, secret } : null;
}

/** The game calls its builds by a number: the CRC-32 of their version, in UTF-16. */
export function buildOf(game: string): string {
  let sum = 0xffffffff;
  for (const byte of Buffer.from(game, "utf16le")) {
    sum ^= byte << 24;
    for (let bit = 0; bit < 8; bit++) sum = sum & 0x80000000 ? (sum << 1) ^ 0x04c11db7 : sum << 1;
  }
  return String((sum ^ 0xffffffff) | 0);
}
