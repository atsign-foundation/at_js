import {
  AtError,
  toAtError,
} from './error.js';
import { readAtKeysDocument } from './keys-file.js';
import {
  keyFromParts,
  toKeyText,
} from './key.js';
import { openCollection, type Collection } from './collection.js';
import {
  loadBridge,
  type BridgeEnrollment,
  type BridgeNotification,
  type BridgeOptions,
  type BridgeSession,
} from './loader.js';
import { openStream } from './subscription.js';

export { AtError };
export type { AtErrorCode, AtErrorDetails, AtErrorFailure, CollectionErrorCode } from './error.js';
export type {
  Ancestor,
  Collection,
  CollectionEvent,
  Item,
  ItemAddress,
  Listing,
  UnreadableItem,
  Where,
  WhereOp,
} from './collection.js';

/** What `AtClient.create` takes to name the atSign, its keys and its scope. */
export interface AtClientOptions {
  /**
   * The atSign to open, such as `@alice`. Must start with `@`, have more than
   * that one character, and contain no whitespace or `:`; anything else is
   * rejected with `invalid_argument` naming `AtClientOptions.atSign`. Passed
   * to the bridge unchanged, not normalised here.
   */
  atSign: `@${string}`;
  /**
   * Required at runtime: the namespace the session works in. The bridge
   * lower-cases it, and it may hold only letters, digits and _. `create` rejects
   * a missing or empty one with `invalid_argument`. Optional in the type only
   * so callers get that named error instead of a type error.
   * The namespace of keys that give none; a key's own wins, `noNamespace` sends none only when it is `true`.
   */
  namespace?: string;
  /**
   * The atSign's `.atKeys` document, as its JSON text or as an object: the
   * `.atKeys` file the SDK writes as it is, or the plain document. Each of
   * the four RSA key fields present is base64 of a DER SEQUENCE, or encrypted
   * under the document's `selfEncryptionKey`; `selfEncryptionKey` and
   * `apkamSymmetricKey` are raw AES keys. The four fields the SDK encrypts are
   * decrypted in the browser. Passphrase-protected files are not supported
   * yet.
   */
  keys: string | Record<string, unknown>;
  /** The atDirectory to look atSigns up at, `host` or `host:port` (port 64 by default); `root.atsign.org` when left out. */
  rootDomain?: string;
}

/** A key as a `subscribe` event carries it, built from the notification's key parts and its verified sender. */
export interface AtKey {
  /** The key's name, without namespace or atSigns. */
  key: string;
  /** The atSign that owns the key: the verified sender. Set on every event. */
  sharedBy?: string;
  /** The atSign the key is shared with; absent for a public key; a key kept to oneself may omit it or name the owner. */
  sharedWith?: string;
  /** The key's namespace; absent when `noNamespace` is true. */
  namespace?: string;
  /** A public key (`public:`). */
  public?: boolean;
  /** A key cached from another atSign (`cached:`). */
  cached?: boolean;
  /** The key has no namespace; `namespace` is absent when this is true. */
  noNamespace?: boolean;
}

/**
 * What `notify` sends: a `sharedWith` atSign and the key to send it, with no
 * `sharedBy`, `public` or `cached` field. The owner is always the session
 * atSign.
 * `AtKey` is what a `subscribe` event carries.
 */
export interface NotifyKey {
  /** The key's name: no `@`, `:`, whitespace or ASCII control character, and no leading or trailing `.`. */
  key: string;
  /** The atSign to notify: `@` followed by characters other than `@`, `:` and whitespace. Required. */
  sharedWith: `@${string}`;
  /** The namespace that qualifies the key; the client's when left out. One segment. */
  namespace?: string;
  /** Send the key with no namespace; a `namespace` beside it is ignored. */
  noNamespace?: true;
}

/** One notification delivered to a `subscribe` iterator. */
export interface AtEvent {
  /** What happened to the key. */
  operation: 'update' | 'delete';
  /**
   * The verified sender, in `@name` form; the authority for the key's owner.
   * It is set from the authenticated sender, not from the key text.
   */
  from: string;
  /**
   * The key that changed, built from the notification's key parts; its owner
   * is the verified sender.
   */
  key: AtKey;
  /**
   * The new value; absent when the notification carries none. It is a string:
   * these are the values the pinned bridge emits.
   */
  value?: string;
}

/** An enrollment request awaiting `approve` or `deny`. */
export interface PendingEnrollment {
  /** The id to pass to `approve` or `deny`. */
  id: string;
  /** The app the requesting device enrolls for. */
  appName: string;
  /** The name the requesting device gave itself. */
  deviceName: string;
  /** Each requested namespace with its access, `r` or `rw`. */
  namespaces: Record<string, string>;
}

/** Maps a rejected or thrown bridge failure to an `AtError`. */
async function bridged<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw toAtError(error);
  }
}

/** The `.atKeys` document for [keys]; an `AtError` passes through, anything else becomes `bad_key`. */
async function readKeys<T>(keys: T): Promise<T> {
  try {
    return await readAtKeysDocument(keys);
  } catch (error) {
    if (error instanceof AtError) throw error;
    throw new AtError('AtKeys: the keys document could not be read; expected the .atKeys JSON text or an object', 'bad_key');
  }
}

type Page = { isSecureContext?: boolean };

function page(): Page | undefined {
  return (globalThis as { window?: Page }).window;
}

/** Refuses anything but a secure browser page. */
function requireSecureBrowser(): void {
  const current = page();
  if (current === undefined) throw new AtError('AtClient runs in browsers only', 'unsupported');
  if (current.isSecureContext !== true) {
    throw new AtError('AtClient needs a secure context (HTTPS)', 'unsupported');
  }
}

/** [value] when it is a non-empty string; throws `invalid_argument` with [message] otherwise. */
function requireString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value === '') throw new AtError(message, 'invalid_argument');
  return value;
}

/** The bridge's options for [opts]. */
function bridgeOptions(opts: AtClientOptions): BridgeOptions {
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new AtError('AtClientOptions: must be an object', 'invalid_argument');
  }
  for (const field of ['passkey', 'rpId', 'rpName'] as const) {
    if (field in opts) throw new AtError('passkey sign-in is not supported in v1', 'invalid_argument');
  }
  const atSign = requireString(opts.atSign, 'AtClientOptions.atSign: must be a non-empty string');
  if (!atSign.startsWith('@') || atSign.length < 2 || /[\s:]/.test(atSign)) {
    throw new AtError(
      "AtClientOptions.atSign: must start with @ and contain no whitespace or ':'",
      'invalid_argument',
    );
  }
  const namespace = requireString(
    opts.namespace,
    'AtClientOptions.namespace: must be a non-empty string',
  );
  const { keys } = opts;
  const keysShapeOk = typeof keys === 'string' || (typeof keys === 'object' && keys !== null && !Array.isArray(keys));
  if (!keysShapeOk) {
    throw new AtError('AtClientOptions.keys: must be an .atKeys JSON object or its text', 'invalid_argument');
  }
  const options: BridgeOptions = { atSign, namespace, keys };
  if (opts.rootDomain !== undefined) options.rootDomain = opts.rootDomain;
  return options;
}

/** Where the client's connection to its atServer is. */
export type ConnectionStatus =
  /** Not connected yet. */
  | 'connecting'
  | 'connected'
  /** The browser is offline. */
  | 'waiting:network'
  /** The browser is online and the atServer is not reachable. */
  | 'waiting:server'
  /** The atServer refused this client's keys. */
  | 'waiting:auth';

/**
 * An open session on one atSign. Obtain one from `create`. A promise-returning
 * call rejects with `AtError`; `onStatus` throws one synchronously; `status` is a plain getter.
 * `subscribe` throws one synchronously.
 * A collection's `watch` throws one synchronously.
 *
 * Notifications sent while this page is closed or reloading are never
 * delivered to it.
 */
export class AtClient {
  private readonly streams = new Set<{ end(): void }>();
  private closed = false;
  private closing?: Promise<void>;

  private constructor(
    private readonly session: BridgeSession,
    private readonly namespace: string,
    private readonly atSign: string,
  ) {}

  /** Opens the session for [opts]: the atSign, its `.atKeys` and the namespace. Call `close()` when done with it. */
  static async create(opts: AtClientOptions): Promise<AtClient> {
    requireSecureBrowser();
    const options = bridgeOptions(opts);
    options.keys = await readKeys(options.keys);
    const session = await bridged(async () => (await loadBridge()).create(options));
    return new AtClient(
      session,
      options.namespace.toLowerCase(),
      options.atSign.toLowerCase(),
    );
  }

  /**
   * Opens the collection `name` (lowercased, and qualified with the client's
   * namespace unless it already ends in it): `create` and `update` stamp items
   * with `options.type`, `share` keeps the item's own, and reads return items
   * of any type. `T` is the shape of an item's data. `eventSource` picks what
   * `watch` follows: `data`, `notifs` or `both` (the default); a write made
   * through the same collection is delivered with any of them; with `both` one
   * change can arrive twice. `expiration` is how long items live, in
   * milliseconds (seven days by default).
   */
  collection<T extends object = Record<string, unknown>>(
    name: string,
    options: { type: string; eventSource?: 'data' | 'notifs' | 'both'; expiration?: number },
  ): Promise<Collection<T>> {
    return this.bridgedOpen(async () => {
      const opened = await this.session.collection(name, options);
      return openCollection<T>(opened, {
        assertOpen: () => this.assertOpen(),
        bridged,
        streams: this.streams,
      });
    });
  }

  /** The connection status now; the latest change wins. */
  get status(): ConnectionStatus {
    return this.session.status() as ConnectionStatus;
  }

  /** Calls [listener] with each later change of `status`; returns the function that stops it. Throws `AtError('closed')` after `close()`. */
  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.assertOpen();
    if (typeof listener !== 'function') {
      throw new AtError('onStatus listener must be a function', 'invalid_argument');
    }
    try {
      const off = this.session.onStatus((status) => listener(status as ConnectionStatus));
      if (typeof off !== 'function') throw off;
      return off;
    } catch (error) {
      throw toAtError(error);
    }
  }

  /**
   * Sends `value` to the key's `sharedWith` atSign as a notification. It
   * resolves true when the notification was delivered and false when delivery
   * was not confirmed; a notification reported false may still arrive. It
   * rejects `timeout` when the outcome is not known in time, and that
   * notification may still arrive too.
   *
   * The key is sent as atKey text, `[@recipient:]name[.namespace]@owner`:
   * `sharedWith` is required; the namespace is the key's own or the session's
   * unless `noNamespace` is `true`; the owner is always the session's atSign.
   * Local checks cover delimiters and shape: a name with `@`, `:`, whitespace
   * or an ASCII control character or a leading or trailing dot, a `sharedWith`
   * that is not `@` followed by characters other than `@`, `:` and whitespace,
   * a `namespace` that is not one word when `noNamespace` is not `true`, a
   * `sharedBy` other than the session atSign as passed to `create`, ignoring
   * case, or a truthy `public` or `cached` flag rejects `invalid_argument`
   * naming `NotifyKey.<field>` before anything is sent; other key text the
   * bridge refuses rejects `bad_key`. The value must be a string.
   */
  notify(key: NotifyKey, value: string): Promise<boolean> {
    return this.bridgedOpen(() =>
      this.session.notify(toKeyText(key, this.namespace, this.atSign), value),
    );
  }

  /**
   * Real-time notification subscription via AsyncIterable. Registers when
   * called, buffers up to 4096 events and stream errors and unsubscribes when
   * the loop is left by `break`, `return` or a throw in its body, when
   * `return()` is called, or when the client closes; a stream error
   * thrown out of a `for await` loop does not end the subscription, and
   * `close()` does. On overflow the subscription ends, buffered events are
   * discarded, and `next()` rejects with `AtError('overflow')`; subscribe
   * again. An error on the notification stream rejects one `next()` and the
   * stream carries on. A notification without a verified `@atSign` sender is
   * not delivered. Without `regex` it matches the client's namespace,
   * lowercased; an empty regex is passed through and matches every namespace.
   * Throws `AtError('closed')` after `close()`.
   */
  subscribe(regex?: string): AsyncIterable<AtEvent> {
    this.assertOpen();
    return openStream<AtEvent, BridgeNotification>(
      this.streams,
      (onEvent, onError) => this.session.subscribe(
        regex ?? `\\.${this.namespace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}@`,
        onEvent,
        onError,
      ),
      (notification) => this.event(notification),
    );
  }

  private assertOpen(): void {
    if (this.closed) throw new AtError('the session is closed', 'closed');
  }

  /** `bridged`, rejecting with `closed` first when the client is closed. */
  private bridgedOpen<R>(call: () => Promise<R>): Promise<R> {
    return bridged(() => {
      this.assertOpen();
      return call();
    });
  }

  /** A one-time code a new device quotes to ask for enrollment. Needs `__manage`. */
  otp(): Promise<string> {
    return this.bridgedOpen(() => this.session.otp());
  }

  /** The enrollment requests awaiting a decision. Needs `__manage`. */
  pendingEnrollments(): Promise<PendingEnrollment[]> {
    return this.bridgedOpen(async () =>
      (await this.session.pendingEnrollments()).map((e: BridgeEnrollment) => ({ ...e })),
    );
  }

  /** Approves the pending request [id] for what it asked for. Needs `__manage`. */
  async approve(id: string): Promise<void> {
    await this.bridgedOpen(() => this.session.approve(id));
  }

  /** Denies the pending request [id]. Needs `__manage`. */
  async deny(id: string): Promise<void> {
    await this.bridgedOpen(() => this.session.deny(id));
  }

  /**
   * Closes the session once and returns the same promise to every call, so a
   * failed close keeps rejecting.
   * It also ends every open `subscribe` iterator once.
   * It also ends every open `watch` once.
   */
  close(): Promise<void> {
    if (this.closing === undefined) {
      this.closed = true;
      for (const stream of [...this.streams]) stream.end();
      this.closing = bridged(async () => {
        await this.session.close();
      });
    }
    return this.closing;
  }

  private event(notification: BridgeNotification): AtEvent | undefined {
    const from = notification.from;
    if (typeof from !== 'string' || from.length <= 1 || !from.startsWith('@')) return undefined;
    const event: AtEvent = {
      operation: notification.operation,
      from: notification.from,
      key: keyFromParts(notification.keyParts, notification.from),
    };
    if (notification.value !== null && notification.value !== undefined) {
      event.value = notification.value;
    }
    return event;
  }
}
