/**
 * The network guard policy, free of Playwright so it can be unit tested.
 *
 * The loopback policy keeps a test on loopback hosts.
 */
import { INSECURE_HOST } from './base-url.mjs';

export interface GuardPolicy {
  /** True when a request to this URL may continue. */
  allowRequest(url: URL): boolean;
  /** True when a WebSocket to this URL is allowed; false records it as a violation. */
  allowSocket(url: URL): boolean;
}

/** The host names the e2e server answers on. */
const loopbackHosts = new Set(['127.0.0.1', 'localhost', INSECURE_HOST]);

/** Allows the loopback hosts and no socket at all. */
export const loopbackPolicy: GuardPolicy = {
  allowRequest: (url) => loopbackHosts.has(url.hostname),
  allowSocket: () => false,
};
