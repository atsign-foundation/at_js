/** The e2e server's port and base URL: one owner for the default port and the URL rules. */

/** A name mapped to loopback that Chromium, unlike localhost, treats as insecure over http. */
export const INSECURE_HOST: string;

/**
 * The e2e port for [env]: `E2E_PORT`, or `DEFAULT_PORT` when it is unset or
 * empty. Throws for anything but a whole number from 0 to 65535.
 */
export function e2ePort(env?: Record<string, string | undefined>): number;
/** The external e2e base URL: `E2E_BASE_URL` when set and non-empty, else undefined. */
export function externalBaseUrl(env?: Record<string, string | undefined>): string | undefined;

/** The e2e base URL: the external base URL when set, else the local server's URL. */
export function e2eBaseUrl(env?: Record<string, string | undefined>): string;
