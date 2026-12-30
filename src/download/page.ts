/** The page of Epic, once the user signed in there, shows a code to copy here. */

const CODE = "https://www.epicgames.com/id/api/redirect?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code";
export const SIGN_IN = `https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(CODE)}`;

/** Finds the code in what the user copied, which is often the whole page. */
export function codeIn(text: string): string | null {
  const named = /"authorizationCode"\s*:\s*"([0-9a-z]{16,64})"/i.exec(text)?.[1];
  return named ?? /^\s*"?([0-9a-z]{16,64})"?\s*$/i.exec(text)?.[1] ?? null;
}
