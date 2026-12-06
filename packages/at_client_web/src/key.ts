import { AtError } from './error.js';
import type { AtKey } from './index.js';

/** [value] when it is a non-empty string; throws `invalid_argument` naming [field] otherwise. */
function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new AtError(`AtKey.${field}: must be a non-empty string`, 'invalid_argument');
  }
  return value;
}

/**
 * The atKey text `notify` takes for [key]:
 * `[@recipient:]name[.namespace]@owner`.
 *
 * The namespace is [key.namespace] (lowercased), else [namespace]; it is left
 * off when [key.noNamespace] is true, and a namespace given beside that flag
 * is ignored. The owner is [key.sharedBy], else [atSign]. A `public` or
 * `cached` key cannot be sent as a notification, and throws `AtError`
 * `invalid_argument` naming the flag; a key part that is empty or not a
 * string — the name, `sharedWith`, `sharedBy` or a used `namespace` — throws
 * it naming the field; a [key] that is not an object throws it naming `AtKey`.
 */
export function toKeyText(key: AtKey, namespace: string, atSign: string): string {
  if (typeof key !== 'object' || key === null || Array.isArray(key)) {
    throw new AtError('AtKey: must be an object', 'invalid_argument');
  }
  if (key.public === true) {
    throw new AtError('AtKey.public: cannot be sent in a notification', 'invalid_argument');
  }
  if (key.cached === true) {
    throw new AtError('AtKey.cached: cannot be sent in a notification', 'invalid_argument');
  }
  const name = text(key.key, 'key');
  const sharedWith = key.sharedWith === undefined ? undefined : text(key.sharedWith, 'sharedWith');
  const sharedBy = key.sharedBy === undefined ? undefined : text(key.sharedBy, 'sharedBy');
  const recipient = sharedWith === undefined ? '' : `${sharedWith}:`;
  const qualified =
    key.noNamespace === true
      ? name
      : `${name}.${(key.namespace === undefined ? namespace : text(key.namespace, 'namespace')).toLowerCase()}`;
  return `${recipient}${qualified}${sharedBy ?? atSign}`;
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
