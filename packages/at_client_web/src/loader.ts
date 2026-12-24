import { AtError } from './error.js';
import type { BridgeKeyParts } from './key.js';

/** A bridge notification as the Dart side delivers it. */
export interface BridgeNotification {
  id: string;
  from: string;
  key: string;
  keyParts: BridgeKeyParts;
  value: string | null;
  epochMillis: number;
  operation: 'update' | 'delete';
}

export interface BridgeEnrollment {
  id: string;
  appName: string;
  deviceName: string;
  namespaces: Record<string, string>;
}

/** The options the bridge takes; its passkey options are left out on purpose, as this package does not support passkeys. */
export interface BridgeOptions {
  atSign: string;
  namespace: string;
  /** The `.atKeys` document, as its JSON text or as an object. */
  keys: string | Record<string, unknown>;
  rootDomain?: string;
}

/** A failure the bridge answers with in place of a throw, which would reach this side without a code. */
export interface BridgeFailure {
  code: string;
  message: string;
  [detail: string]: unknown;
}

/** An item as the bridge delivers it; `data` has no prototype. */
export interface BridgeItem {
  id: string;
  owner: string;
  type: string;
  data: Record<string, unknown>;
  sharedWith: string[];
  createdAt: number;
  expiresAt: number;
  availableAt: number | null;
}

export interface BridgeListing {
  items: BridgeItem[];
  unreadable: Array<{ id: string; owner: string; code: string }>;
}

/** A collection event as the bridge delivers it: its `type`, `id`, `owner` and the fields of that type. */
export interface BridgeEvent {
  type: string;
  id: string;
  owner: string;
  [field: string]: unknown;
}

/** One open collection on the Dart side. */
export interface BridgeCollection {
  create(
    data: Record<string, unknown>,
    options?: { id?: string; sharedWith?: string[] },
  ): Promise<BridgeItem>;
  get(address: { id: string; owner?: string }): Promise<BridgeItem | null>;
  list(): Promise<BridgeListing>;
  query(where: Array<{ path: string; op: string; value?: unknown }>): Promise<BridgeListing>;
  update(address: { id: string; owner?: string }, data: Record<string, unknown>): Promise<BridgeItem>;
  share(address: { id: string; owner?: string }, atSigns: string[]): Promise<BridgeItem>;
  remove(address: { id: string; owner?: string }, options?: { cascade?: boolean }): Promise<unknown>;
  /** The function that stops watching, or the failure when it cannot start. */
  watch(
    onEvent: (event: BridgeEvent) => void,
    onError?: (error: BridgeFailure) => void,
  ): (() => void) | BridgeFailure;
}

/** One open client on the Dart side. */
export interface BridgeSession {
  /** The atSign this session is open for, in canonical form. */
  atSign(): string;
  notify(key: string, value: string): Promise<boolean>;
  /** The function that unsubscribes, or the failure when it cannot subscribe. */
  subscribe(
    regex: string,
    listener: (notification: BridgeNotification) => void,
    onError?: (error: BridgeFailure) => void,
  ): (() => void) | BridgeFailure;
  /** The latest connection status. */
  status(): string;
  /** The function that stops `listener`, or the failure when it cannot start. */
  onStatus(listener: (status: string) => void): (() => void) | BridgeFailure;
  collection(
    name: string,
    options: { type: string; eventSource?: string; expiration?: number },
  ): Promise<BridgeCollection>;
  otp(): Promise<string>;
  pendingEnrollments(): Promise<BridgeEnrollment[]>;
  approve(id: string): Promise<unknown>;
  deny(id: string): Promise<unknown>;
  close(): Promise<unknown>;
}

/** The static the Dart bundle installs at `globalThis.__atsignAtClientWeb`. */
export interface Bridge {
  create(options: BridgeOptions): Promise<BridgeSession>;
}

export type BridgeLoader = () => Promise<Bridge>;

const bridgeGlobal = '__atsignAtClientWeb';
const bundleLoadTimeoutMs = 60_000;
const installTimeoutMs = 5_000;
const installPollMs = 10;

/** The bridge on the page's global, or undefined while nothing there has a `create` function. */
function installed(): Bridge | undefined {
  const value = (globalThis as Record<string, unknown>)[bridgeGlobal] as Partial<Bridge> | null | undefined;
  return typeof value?.create === 'function' ? (value as Bridge) : undefined;
}

/**
 * Injects the dart2js bundle beside this module once per attempt and resolves
 * with the bridge it installs; an installed bridge is reused.
 */
function injectBundle(): Promise<Bridge> {
  const existing = installed();
  if (existing) return Promise.resolve(existing);
  if (typeof document === 'undefined') {
    return Promise.reject(new AtError('the bridge needs a page with a document', 'unsupported'));
  }
  return new Promise((resolve, reject) => {
    let script: HTMLScriptElement | undefined;
    let settled = false;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      if (loadTimer !== undefined) clearTimeout(loadTimer);
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      // `script.remove()` does not stop an in-flight script: a late `onload`
      // must not start a poll for a load that has already ended.
      if (script) {
        script.onload = null;
        script.onerror = null;
      }
      outcome();
    };
    const fail = (message: string, code: 'internal' | 'timeout') =>
      settle(() => {
        script?.remove();
        reject(new AtError(message, code));
      });
    try {
      script = document.createElement('script');
      script.src = new URL('./dart/at_client.js', import.meta.url).href;
      script.async = true;
      loadTimer = setTimeout(
        () => fail(`the bridge bundle did not load within ${bundleLoadTimeoutMs / 1000} s`, 'timeout'),
        bundleLoadTimeoutMs,
      );
      script.onerror = () => fail(`could not load ${script!.src}`, 'internal');
      script.onload = () => {
        const installDeadline = performance.now() + installTimeoutMs;
        const poll = () => {
          const bridge = installed();
          if (bridge) settle(() => resolve(bridge));
          else if (performance.now() >= installDeadline) fail(`${script!.src} did not install the bridge`, 'internal');
          else pollTimer = setTimeout(poll, installPollMs);
        };
        poll();
      };
      document.head.appendChild(script);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      fail(`could not add the bridge script to the page: ${reason}`, 'internal');
    }
  });
}

let loader: BridgeLoader = injectBundle;
let loading: Promise<Bridge> | undefined;

/** The bridge, shared while the load is pending or after it succeeded; a failed load is forgotten. */
export function loadBridge(): Promise<Bridge> {
  if (loading) return loading;
  let attempt: Promise<Bridge>;
  try {
    attempt = loader().catch((error: unknown) => {
      // A loader set meanwhile owns `loading` now; only forget our own failure.
      if (loading === attempt) loading = undefined;
      throw error;
    });
  } catch (error) {
    return Promise.reject(error);
  }
  loading = attempt;
  return attempt;
}

/** Replaces how the bridge loads, or restores the default, which reuses an installed bridge. */
export function setBridgeLoader(replacement?: BridgeLoader): void {
  loader = replacement ?? injectBundle;
  loading = undefined;
}
