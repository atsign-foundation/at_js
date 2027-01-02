import { AtError } from './error.js';
import type { BridgeCollection, BridgeEvent, BridgeItem, BridgeListing } from './loader.js';
import { openStream } from './subscription.js';

/** One stored item. */
export interface Item<T> {
  /**
   * The item's id, folded to lower case; unique per collection and owner. A
   * new item id is 1 to 64 characters of a-z, 0-9, `-` and `_`, starting with
   * a letter or digit.
   */
  id: string;
  /** The atSign that owns the item. */
  owner: string;
  /** The item's type tag, at most 128 characters on one line; `n/a` when untagged. */
  type: string;
  /**
   * The item's data: an object with no prototype, so a field named `__proto__`
   * or `toString` is data. `{ ...item.data }` gives a plain object (prototype
   * `Object.prototype`) with the same own enumerable fields, including one
   * named `__proto__`; nested objects have no prototype either.
   */
  data: T;
  /** The atSigns the item is shared with; on another atSign's item, only the copies this device holds. */
  sharedWith: string[];
  /** Milliseconds since the epoch. */
  createdAt: number;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  /** Milliseconds since the epoch; a read reports null when the time has passed, and reads leave out an item whose time is in the future. */
  availableAt: number | null;
}

/** Names an item: its id and owner, which defaults to the client's own atSign. */
export interface ItemAddress {
  /** The item's id. */
  id: string;
  /** The atSign that owns the item; the client's own atSign when left out. */
  owner?: string;
}

/** A record this device cannot read. */
export interface UnreadableItem {
  /** The item's id. */
  id: string;
  /** The atSign that owns the item. */
  owner: string;
  /** The bridge's code for the record: `COLLECTION_ITEM_UNREADABLE` or `COLLECTION_ITEM_TOO_DEEP`. */
  code: 'COLLECTION_ITEM_UNREADABLE' | 'COLLECTION_ITEM_TOO_DEEP';
}

/** What `list` and `query` resolve with. */
export interface Listing<T> {
  /** The readable items, sorted by item key and owner. */
  items: Item<T>[];
  /** One entry per record that could not be read; such a record does not fail the call. A record whose key names no atSign is in neither list, and a read that fails in transit rejects `COLLECTION_FAILED`. */
  unreadable: UnreadableItem[];
}

/** The operators of a `query` clause. */
export type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'isNull' | 'isNotNull';

/** One `query` clause: a dotted path into the item's data, an operator and a value. */
export interface Where {
  /** The dotted path into the item's data. */
  path: string;
  /** The operator the clause compares with. */
  op: WhereOp;
  /** Not used by `isNull` and `isNotNull`. */
  value?: unknown;
}

/** One ancestor of the sub-item the event names; `ancestry` runs from the root item to its direct parent. */
export interface Ancestor {
  /** The ancestor item's id. */
  id: string;
  /** The sub-item name under that ancestor. */
  subName: string;
  /** The atSign that owns the ancestor, or null as the bridge sends it. */
  owner: string | null;
}

/**
 * One event `watch` delivers; every kind names the item's `id` and `owner`.
 * These are the kinds the pinned bridge can deliver; any other kind arrives
 * as `unknown` with the other fields the bridge sent (for an unknown kind,
 * type, id and owner).
 */
export type CollectionEvent =
  /** An item was updated. */
  | { type: 'updated'; id: string; owner: string }
  /** An item was deleted; `wasExpired` is the bridge's flag. */
  | { type: 'deleted'; id: string; owner: string; wasExpired: boolean }
  /** A read receipt carrying the bridge's `from` and `readAt`. */
  | { type: 'readReceipt'; id: string; owner: string; from: string; readAt: number }
  /** A sub-item was updated; `ancestry` runs from the root item to its parent. */
  | { type: 'subItemUpdated'; id: string; owner: string; ancestry: Ancestor[] }
  /** A sub-item was deleted; `ancestry` runs from the root item to its parent. */
  | { type: 'subItemDeleted'; id: string; owner: string; ancestry: Ancestor[] }
  /**
   * An event kind this package does not know; the other fields are kept
   * (type, id and owner for a kind the bridge does not know).
   */
  | { type: 'unknown'; id: string; owner: string; [field: string]: unknown };

/**
 * A set of items under one namespace; `T` is the shape of an item's data.
 * `create` and `update` stamp items with the collection's type, `share` keeps
 * the item's own, and reads return items of any type. The name is folded to
 * lower case; a name takes ASCII letters and digits, `-`, `_`, single inner
 * dots, `'`, `"`, `*`, and certain symbols and emoji, and other characters
 * may be refused. Reopening a namespace with another type, or the same
 * `eventSource` with another expiration, rejects `COLLECTION_INVALID_ARGUMENT`.
 */
export interface Collection<T> {
  /** Creates an item owned by this atSign; rejects with `COLLECTION_ITEM_ALREADY_EXISTS` when `id` exists. */
  create(data: T, options?: { id?: string; sharedWith?: string[] }): Promise<Item<T>>;
  /** The item at `address`, or null. A string is an id owned by this atSign. */
  get(address: string | ItemAddress): Promise<Item<T> | null>;
  /** Every readable item. */
  list(): Promise<Listing<T>>;
  /** The readable items matching every clause. */
  query(where: Where[]): Promise<Listing<T>>;
  /** Replaces the item's data, keeping its recipients and times. */
  update(address: string | ItemAddress, data: T): Promise<Item<T>>;
  /** Adds `atSigns` to the item's recipients; never removes one. */
  share(address: string | ItemAddress, atSigns: string[]): Promise<Item<T>>;
  /** Deletes the item; with `cascade` its self-owned sub-items too. */
  remove(address: string | ItemAddress, options?: { cascade?: boolean }): Promise<void>;
  /**
   * Events of the collection as an `AsyncIterable`. It registers when
   * called, buffers up to 4096 events and stream errors and stops when the
   * loop is left by `break`, `return` or a throw in its body, when `return()`
   * is called, or when the client closes; a stream error thrown out of a
   * `for await` loop does not stop it. An error on the stream rejects one
   * `next()` with an `AtError` and the stream carries on; overflow ends it as
   * for `AtClient.subscribe`. An event that is not an object (`null` and arrays
   * included) rejects one `next()` with code `internal`, and the watch goes on.
   * Throws `AtError('closed')` after `AtClient.close()`.
   */
  watch(): AsyncIterable<CollectionEvent>;
}

const address = (value: string | ItemAddress): { id: string; owner?: string } =>
  typeof value === 'string' ? { id: value } : value;

const item = <T>(raw: BridgeItem): Item<T> => raw as unknown as Item<T>;

const listing = <T>(raw: BridgeListing): Listing<T> => ({
  items: raw.items.map((i) => item<T>(i)),
  unreadable: raw.unreadable as UnreadableItem[],
});

/** The event kinds the pinned bridge can deliver; any other kind is delivered as `unknown`. */
const knownKinds = new Set(['updated', 'deleted', 'readReceipt', 'subItemUpdated', 'subItemDeleted', 'unknown']);

const collectionEvent = (event: unknown): CollectionEvent => {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    throw new AtError('watch event: must be an object', 'internal');
  }
  const record = event as BridgeEvent;
  return knownKinds.has(record.type)
    ? (record as unknown as CollectionEvent)
    : ({ ...record, type: 'unknown' } as CollectionEvent);
};

/** What a collection needs of the client that opened it. */
export interface CollectionHost {
  /** Throws `AtError('closed')` after `close()`. */
  assertOpen(): void;
  /** Maps a failed bridge call to an `AtError`. */
  bridged<R>(call: () => Promise<R>): Promise<R>;
  /** The open streams the client ends when it closes. */
  streams: Set<{ end(): void }>;
}

/** The `Collection` over the bridge's [collection]. */
export function openCollection<T>(collection: BridgeCollection, host: CollectionHost): Collection<T> {
  const call = <R>(run: () => Promise<R>): Promise<R> => {
    try {
      host.assertOpen();
    } catch (error) {
      return Promise.reject(error);
    }
    return host.bridged(run);
  };
  return {
    create: (data, options) => call(async () => item<T>(await collection.create(data as Record<string, unknown>, options))),
    get: (a) =>
      call(async () => {
        const found = await collection.get(address(a));
        return found === null ? null : item<T>(found);
      }),
    list: () => call(async () => listing<T>(await collection.list())),
    query: (where) => call(async () => listing<T>(await collection.query(where))),
    update: (a, data) =>
      call(async () => item<T>(await collection.update(address(a), data as Record<string, unknown>))),
    share: (a, atSigns) => call(async () => item<T>(await collection.share(address(a), atSigns))),
    remove: (a, options) =>
      call(async () => {
        await collection.remove(address(a), options);
      }),
    watch: () => {
      host.assertOpen();
      return openStream<CollectionEvent, BridgeEvent>(
        host.streams,
        (onEvent, onError) => collection.watch(onEvent, onError),
        collectionEvent,
      );
    },
  };
}
