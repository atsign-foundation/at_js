// The e2e server's port and base URL: one owner for the default port and its URL rules.
const DEFAULT_PORT = 4173;

/** A name mapped to loopback that Chromium, unlike localhost, treats as insecure over http. */
export const INSECURE_HOST = 'insecure.test';

/**
 * The e2e port from [env]: E2E_PORT, or DEFAULT_PORT when it is unset. An empty
 * value counts as unset. Throws when it is anything but a whole number from 0
 * to 65535.
 */
export function e2ePort(env = process.env) {
  const raw = env.E2E_PORT;
  if (raw === undefined || raw === '') return DEFAULT_PORT;
  if (!/^\d+$/.test(raw) || Number(raw) > 65_535) {
    throw new Error(`E2E_PORT is ${JSON.stringify(raw)}; expected a whole number from 0 to 65535`);
  }
  return Number(raw);
}
/** The external e2e base URL from [env]: E2E_BASE_URL when set and non-empty, else undefined. */
export function externalBaseUrl(env = process.env) {
  return env.E2E_BASE_URL !== undefined && env.E2E_BASE_URL !== '' ? env.E2E_BASE_URL : undefined;
}

/** The e2e base URL from [env]: the external base URL when set, else the local server's URL. */
export function e2eBaseUrl(env = process.env) {
  return externalBaseUrl(env) ?? localBaseUrl(env);
}
/** The local e2e server's base URL from [env], ignoring E2E_BASE_URL. */
function localBaseUrl(env = process.env) {
  return `http://localhost:${e2ePort(env)}`;
}
