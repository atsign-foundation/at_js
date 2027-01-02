/**
 * The `COLLECTION_*` codes the bridge reports.
 * Which of them a collection call reports depends on the call.
 */
export type CollectionErrorCode =
  /**
   * A well-formed value the collection refuses, such as a bad name or id, a
   * recipient that is not an atSign, or a query clause whose path, operator
   * or value it refuses.
   */
  | 'COLLECTION_INVALID_ARGUMENT'
  /** `update`, `share` or `remove` named an item that does not exist; `get` resolves null instead. */
  | 'COLLECTION_ITEM_NOT_FOUND'
  /** The item belongs to another atSign, which the call may not change. */
  | 'COLLECTION_ITEM_NOT_OWNER'
  /** `create` named an id that exists. */
  | 'COLLECTION_ITEM_ALREADY_EXISTS'
  /** `remove` without `cascade` on an item that has sub-items owned by this atSign. */
  | 'COLLECTION_ITEM_HAS_SUB_ITEMS'
  /** A record this device cannot decode, or a read the atServer refuses. */
  | 'COLLECTION_ITEM_UNREADABLE'
  /**
   * Item data stored in the collection nests more than 64 levels; data given
   * to `create` or `update` nested that deep is refused as `invalid_argument`.
   */
  | 'COLLECTION_ITEM_TOO_DEEP'
  /** An ordering clause (`<`, `<=`, `>`, `>=`) met a value of another type. */
  | 'COLLECTION_TYPE_MISMATCH'
  /** `update` on an item of another type. */
  | 'COLLECTION_ITEM_WRONG_TYPE'
  /** Some key-level writes of one call failed; `failures` lists them. */
  | 'COLLECTION_PARTIAL_FAILURE'
  /** Any other collection failure; `kind` names the underlying error. */
  | 'COLLECTION_FAILED';

/**
 * The codes an `AtError` carries; apps branch on these, never on message text.
 * The set is open: a later release may add codes, so handle a code you do not list
 * with a default branch.
 * A code this release does not know is reported as `internal`.
 */
export type AtErrorCode =
  /** The atServer refused this enrollment's PKAM login. */
  | 'pkam_refused'
  /**
   * The session did not come online.
   * Also: a `notify` could not reach the atServer.
   */
  | 'offline'
  /** A wait expired: the bridge bundle load, or a `notify` outcome. */
  | 'timeout'
  /** Sending the notification failed. */
  | 'notify_failed'
  /** The enrollment is not complete; it is pending approval. */
  | 'onboarding_incomplete'
  /**
   * The enrollment did not complete: it was denied, the id is not pending, the
   * atServer refused the call, or it failed locally.
   */
  | 'enrollment_denied'
  /**
   * A decision on this enrollment id is already in flight; nothing was sent.
   * `approve` and `deny` reject with it.
   */
  | 'enrollment_in_flight'
  /** Approval succeeded on the atServer, but conveying the keys failed. */
  | 'enrollment_conveyance_failed'
  /** The session is closed. */
  | 'closed'
  /** This page, option, key file or session cannot do what was asked. */
  | 'unsupported'
  /** The browser storage failed. */
  | 'storage_failed'
  /** The atSign is already open as this enrollment in this page, or its store is held by another client. */
  | 'already_open'
  /** Any failure with no code of its own. */
  | 'internal'
  /** A key or the `.atKeys` document is malformed. */
  | 'bad_key'
  /**
   * A caller mistake. The message names the parameter, never its value.
   * - a malformed argument or an invalid namespace
   * - an invalid `subscribe` regex
   * - a malformed owner, options, data or query, a query clause without its
   *   object, operator or path, or a comparison without its value, or a value
   *   of the wrong type or shape, and an address `owner` that is not an atSign;
   *   a well-formed value the collection refuses, and a query clause whose path,
   *   operator or value it refuses, rejects `COLLECTION_INVALID_ARGUMENT`
   */
  | 'invalid_argument'
  /**
   * The package's own code; the bridge never reports it.
   * A subscription buffered more than 4096 events or stream errors the app did not consume.
   * A `watch` that buffers past the cap ends the same way.
   */
  | 'overflow'
  | CollectionErrorCode;

const codes: ReadonlySet<string> = new Set<AtErrorCode>([
  'pkam_refused',
  'offline',
  'timeout',
  'notify_failed',
  'onboarding_incomplete',
  'enrollment_denied',
  'enrollment_in_flight',
  'enrollment_conveyance_failed',
  'closed',
  'unsupported',
  'storage_failed',
  'already_open',
  'internal',
  'bad_key',
  'invalid_argument',
  'overflow',
  'COLLECTION_INVALID_ARGUMENT',
  'COLLECTION_ITEM_NOT_FOUND',
  'COLLECTION_ITEM_NOT_OWNER',
  'COLLECTION_ITEM_ALREADY_EXISTS',
  'COLLECTION_ITEM_HAS_SUB_ITEMS',
  'COLLECTION_ITEM_UNREADABLE',
  'COLLECTION_ITEM_TOO_DEEP',
  'COLLECTION_TYPE_MISMATCH',
  'COLLECTION_ITEM_WRONG_TYPE',
  'COLLECTION_PARTIAL_FAILURE',
  'COLLECTION_FAILED',
]);

/** One key-level write that failed. */
export interface AtErrorFailure {
  op: string;
  /** The atSign the failed copy was for. */
  recipient: string;
  kind: string;
}

/** The details an `AtError` may carry beyond its code. */
export interface AtErrorDetails {
  /** The item the failure is about. */
  id?: string;
  /** The atSign that owns that item. */
  owner?: string;
  /** For `COLLECTION_FAILED` and each failure: the underlying error's type. */
  kind?: string;
  /** For `COLLECTION_PARTIAL_FAILURE`: one entry per failed write. */
  failures?: AtErrorFailure[];
}

/** The error this package reports; branch on `code`. */
export class AtError extends Error implements AtErrorDetails {
  /** Which failure this is; see `AtErrorCode`. */
  readonly code: AtErrorCode;
  id?: string;
  owner?: string;
  kind?: string;
  failures?: AtErrorFailure[];

  constructor(message: string, code: AtErrorCode, details: AtErrorDetails = {}) {
    super(message);
    this.name = 'AtError';
    this.code = code;
    if (details.id !== undefined) this.id = details.id;
    if (details.owner !== undefined) this.owner = details.owner;
    if (details.kind !== undefined) this.kind = details.kind;
    if (details.failures !== undefined) this.failures = details.failures;
  }
}

function details(reason: Record<string, unknown>): AtErrorDetails {
  const found: AtErrorDetails = {};
  if (typeof reason.id === 'string') found.id = reason.id;
  if (typeof reason.owner === 'string') found.owner = reason.owner;
  if (typeof reason.kind === 'string') found.kind = reason.kind;
  if (Array.isArray(reason.failures)) {
    found.failures = reason.failures.map((f) => ({ ...(f as AtErrorFailure) }));
  }
  return found;
}

/**
 * The `AtError` for whatever a bridge call rejected or threw: a `{code,
 * message}` object keeps its code when it is a known one; anything else is
 * `internal`.
 */
export function toAtError(reason: unknown): AtError {
  if (reason instanceof AtError) return reason;
  try {
    if (typeof reason === 'object' && reason !== null) {
      const { code, message } = reason as { code?: unknown; message?: unknown };
      const text = typeof message === 'string' ? message : String(reason);
      if (typeof code === 'string' && codes.has(code)) {
        return new AtError(text, code as AtErrorCode, details(reason as Record<string, unknown>));
      }
      return new AtError(text, 'internal');
    }
    return new AtError(String(reason), 'internal');
  } catch {
    // String() throws for an object with no usable toString, such as one with no prototype.
    return new AtError('the failure carries no readable message', 'internal');
  }
}
