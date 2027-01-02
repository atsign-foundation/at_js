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
