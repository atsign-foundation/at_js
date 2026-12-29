/**
 * The `COLLECTION_*` codes the bridge reports.
 */
export type CollectionErrorCode =
  | 'COLLECTION_INVALID_ARGUMENT'
  | 'COLLECTION_ITEM_NOT_FOUND'
  | 'COLLECTION_ITEM_NOT_OWNER'
  | 'COLLECTION_ITEM_ALREADY_EXISTS'
  | 'COLLECTION_ITEM_HAS_SUB_ITEMS'
  | 'COLLECTION_ITEM_UNREADABLE'
  | 'COLLECTION_ITEM_TOO_DEEP'
  | 'COLLECTION_TYPE_MISMATCH'
  | 'COLLECTION_ITEM_WRONG_TYPE'
  | 'COLLECTION_PARTIAL_FAILURE'
  | 'COLLECTION_FAILED';

/**
 * The codes an `AtError` carries; apps branch on these, never on message text.
 * The set is open: a later release may add codes, so handle a code you do not list
 * with a default branch.
 */
export type AtErrorCode =
  /** The atServer refused this enrollment's PKAM login. */
  | 'pkam_refused'
  /**
   * The session did not come online.
   */
  | 'offline'
  /** A transport or atServer wait expired. */
  | 'timeout'
  /** Sending the notification failed. */
  | 'notify_failed'
  /** The enrollment is not complete; it is pending approval. */
  | 'onboarding_incomplete'
  /**
   * The enrollment request was denied.
   */
  | 'enrollment_denied'
  /**
   * A decision on this enrollment id is already in flight; nothing was sent.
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
  /** The atSign is already open: in this page, or in another tab or window. */
  | 'already_open'
  /** Any failure with no code of its own. */
  | 'internal'
  /** A key or the `.atKeys` document is malformed. */
  | 'bad_key'
  /**
   * A caller mistake, such as a malformed argument or an invalid namespace.
   * The message names the parameter, never its value.
   */
  | 'invalid_argument'
  /**
   * The package's own code; the bridge never reports it.
   * Reserved for a subscription whose buffer of unread events fills up.
   * This version has no subscriptions, so nothing reports it yet.
   */
  | 'overflow'
  | CollectionErrorCode;

/** One key-level write that failed. */
export interface AtErrorFailure {
  /** The write that failed, as the bridge reports it: `put` or `delete`. */
  readonly op: string;
  /** The atSign the failed copy was for. */
  readonly recipient: string;
  /** The underlying error's type, as the bridge reports it: a name it knows, or `Unknown`. */
  readonly kind: string;
}

/** The details an `AtError` may carry beyond its code. */
export interface AtErrorDetails {
  /** The item the failure is about. */
  id?: string;
  /** The atSign that owns that item. */
  owner?: string;
  /** The underlying error's type, when the bridge reports one for a collection failure: a name it knows, or `Unknown`. */
  kind?: string;
  /** For `COLLECTION_PARTIAL_FAILURE`: one entry per failed write. */
  failures?: AtErrorFailure[];
}

/** The error this package reports; branch on `code`. */
export class AtError extends Error implements AtErrorDetails {
  /** Which failure this is; see `AtErrorCode`. */
  readonly code: AtErrorCode;
  readonly id?: string;
  readonly owner?: string;
  readonly kind?: string;
  readonly failures?: AtErrorFailure[];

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
