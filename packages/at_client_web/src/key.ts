import { AtError } from './error.js';
import type {
  AtKey,
  NotifyKey,
} from './index.js';

/** [value] when it is a non-empty string; throws `invalid_argument` naming [field] otherwise. */
function part(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new AtError(`NotifyKey.${field}: must be a non-empty string`, 'invalid_argument');
  }
  return value;
}

/** [value] when it is a key name with no delimiter and no leading or trailing dot. */
function name(value: unknown): string {
  const key = part(value, 'key');
  if (/[@:\s\x00-\x1f\x7f]/.test(key) || key.startsWith('.') || key.endsWith('.')) {
    throw new AtError(
      "NotifyKey.key: must have no '@', ':', whitespace or control character and no leading or trailing '.'",
      'invalid_argument',
    );
  }
  return key;
}

/** [value] when it is `@` followed by characters other than `@`, `:` and whitespace. */
function recipient(value: unknown): string {
  const sharedWith = part(value, 'sharedWith');
  if (!/^@[^@:\s]+$/.test(sharedWith)) {
    throw new AtError(
      "NotifyKey.sharedWith: must be one @atSign with no ':' or whitespace",
      'invalid_argument',
    );
  }
  return sharedWith;
}

/** [value] when it is one namespace segment. */
function segment(value: unknown): string {
  const namespace = part(value, 'namespace');
  if (!/^\w+$/.test(namespace)) {
    throw new AtError("NotifyKey.namespace: must be one word of letters, digits or '_'", 'invalid_argument');
  }
  return namespace;
}

/**
 * The atKey text `notify` takes for [key]:
 * `[@recipient:]name[.namespace]@owner`.
 *
 * `sharedWith` is required. The namespace is [key.namespace] (lowercased),
 * else [namespace]; it is left off when [key.noNamespace] is true, and a
 * namespace given beside that flag is ignored and not validated; a dotted
 * name's last segment then reads as the namespace. The owner is always
 * [atSign], the session atSign. Local checks cover delimiters and shape: a
 * field mistake throws `AtError` `invalid_argument` naming `NotifyKey.<field>`
 * for a name with `@`, `:` or whitespace or an ASCII control character, or a
 * leading or trailing dot; a `sharedWith` that is not `@` followed by
 * characters other than `@`, `:` and whitespace; a `namespace` that is not one
 * word when [key.noNamespace] is not true; a `sharedBy` other than the session
 * atSign as passed to `create`, ignoring case; or a truthy `public` or `cached`
 * flag. The bridge refuses other key text with `bad_key` when it is sent. A
 * [key] that is not an object throws `invalid_argument` naming `NotifyKey`.
 */
export function toKeyText(key: NotifyKey, namespace: string, atSign: string): string {
  if (typeof key !== 'object' || key === null || Array.isArray(key)) {
    throw new AtError('NotifyKey: must be an object', 'invalid_argument');
  }
  const input = key as NotifyKey & { sharedBy?: unknown; public?: unknown; cached?: unknown };
  if (input.public) {
    throw new AtError('NotifyKey.public: cannot be sent in a notification', 'invalid_argument');
  }
  if (input.cached) {
    throw new AtError('NotifyKey.cached: cannot be sent in a notification', 'invalid_argument');
  }
  const keyName = name(input.key);
  const sharedWith = recipient(input.sharedWith);
  if (input.sharedBy !== undefined && part(input.sharedBy, 'sharedBy').toLowerCase() !== atSign.toLowerCase()) {
    throw new AtError('NotifyKey.sharedBy: must be the session atSign', 'invalid_argument');
  }
  const qualified =
    input.noNamespace === true
      ? keyName
      : `${keyName}.${(input.namespace === undefined ? namespace : segment(input.namespace)).toLowerCase()}`;
  return `${sharedWith}:${qualified}${atSign}`;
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
 * namespace is marked `noNamespace`; the `public` and `cached` flags are kept.
 * Throws `AtError` `bad_key` unless `name` is a non-empty string and
 * `namespace` and `sharedWith` are each a non-empty string or null.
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
