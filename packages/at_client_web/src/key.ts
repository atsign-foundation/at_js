import { AtError } from './error.js';
import type { AtKey } from './index.js';

/** A key as the bridge takes it: absent fields are left out. */
export interface BridgeKey {
  key: string;
  /** Absent for a key with no namespace (then [noNamespace] is true). */
  namespace?: string;
  sharedWith?: string;
  sharedBy?: string;
  public?: true;
  cached?: true;
  noNamespace?: true;
}

/** The bridge's form of [key], under [namespace] unless it names its own. */
export function toBridgeKey(key: AtKey, namespace: string): BridgeKey {
  const bridgeKey: BridgeKey = { key: key.key };
  if (key.noNamespace === true) bridgeKey.noNamespace = true;
  else bridgeKey.namespace = key.namespace ?? namespace;
  if (key.sharedWith !== undefined) bridgeKey.sharedWith = key.sharedWith;
  if (key.sharedBy !== undefined) bridgeKey.sharedBy = key.sharedBy;
  if (key.public === true) bridgeKey.public = true;
  if (key.cached === true) bridgeKey.cached = true;
  return bridgeKey;
}

/** The parts of a notification's key, as the bridge parses and verifies them. */
export interface BridgeKeyParts {
  name: string;
  namespace: string | null;
  sharedWith: string | null;
  sharedBy: string;
  isPublic: boolean;
  isCached: boolean;
}

/**
 * The `AtKey` a notification's [parts] name, owned by [from]. A key with no
 * namespace is marked `noNamespace`; the `public` and `cached` flags are kept,
 * so the result names the same record when passed back to the client. Parts
 * of another shape throw `AtError` `bad_key`.
 */
export function keyFromParts(parts: BridgeKeyParts, from: string): AtKey {
  const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
  const optional = (value: unknown): value is string | null => value === null || text(value);
  if (
    typeof parts !== 'object' || parts === null ||
    !text(parts.name) || !optional(parts.namespace) || !optional(parts.sharedWith)
  ) {
    throw new AtError('notification keyParts: missing or malformed', 'bad_key');
  }
  const key: AtKey = { key: parts.name };
  if (parts.namespace === null) key.noNamespace = true;
  else key.namespace = parts.namespace;
  if (parts.sharedWith !== null) key.sharedWith = parts.sharedWith;
  key.sharedBy = from;
  if (parts.isPublic === true) key.public = true;
  if (parts.isCached === true) key.cached = true;
  return key;
}
