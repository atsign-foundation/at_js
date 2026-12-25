/**
 * Key conformance pins: row by row, what this package does with each kind of
 * caller key on the way out (`notify`), with the bridge rule each row guards
 * cited above it.
 * The inbound rows cover a plain key, a dotted key owner and an unverified
 * sender on the way in (`subscribe`).
 *
 * The bridge itself is faked, so these run offline; the citations are to the
 * Dart side the fake stands in for:
 * - `at_client_session.dart` `_atKey`: a key with no `sharedWith` is refused
 *   (`KeyRefusal.sharedWithMissing`), and a `sharedBy` that is not the
 *   session atSign is refused (`KeyRefusal.sharedByMismatch`, after
 *   `_canonical` folds both sides).
 * - `session_namespace.dart`: a session namespace is one word, `^\w+$`
 *   (`Regexes.charsInNamespace`), folded to lower case after that check.
 * - `js/bridge.dart`: the subscribe envelope carries the parsed `keyParts`
 *   next to the key text, and the sender in `from`, which the package treats as
 *   the verified owner.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AtClient } from '../src/index.js';
import { setBridgeLoader, type Bridge, type BridgeOptions, type BridgeSession } from '../src/loader.js';
import { rejection } from './rejection.js';

type Listener = (payload: unknown) => void;

/** The smallest fake bridge these rows need. */
function fakeSession() {
  const listeners: Listener[] = [];
  const unsubscribe = vi.fn();
  const session = {
    notify: vi.fn(async (_key: string, _value: string) => true),
    subscribe: vi.fn((_regex: string, listener: Listener) => {
      listeners.push(listener);
      return unsubscribe;
    }),
  };
  return {
    session,
    listeners,
    unsubscribe,
  };
}

function fakeBridge(session: BridgeSession) {
  return { create: vi.fn(async (_options: BridgeOptions) => session) };
}

const keys = '{"@alice":{}}';

let fake: ReturnType<typeof fakeSession>;
let loader: ReturnType<typeof vi.fn<() => Promise<Bridge>>>;

beforeEach(() => {
  fake = fakeSession();
  const bridge = fakeBridge(fake.session as unknown as BridgeSession);
  loader = vi.fn(async () => bridge as unknown as Bridge);
  setBridgeLoader(loader);
  vi.stubGlobal('window', { isSecureContext: true });
});

afterEach(() => {
  setBridgeLoader();
  vi.unstubAllGlobals();
});

interface OutboundCase {
  /** The caller's key. */
  input: Record<string, unknown>;
  /** The exact atKey text the bridge must receive, or absent when refused. */
  sends?: string;
  /** The `NotifyKey.<field>` the refusal must name, or absent when sent. */
  refuses?: string;
}

interface OutboundRow {
  /** The row's name, as the `notify key conformance:` title continues. */
  row: string;
  /** The session to open; `@alice` in namespace `tally` when left out. */
  session?: { atSign: `@${string}`; namespace: string };
  /** The row's cases; each is the same kind of caller key, so all behave alike. */
  cases: OutboundCase[];
}

const alice = { atSign: '@alice' as const, namespace: 'tally' };

const outbound: OutboundRow[] = [
  // `_atKey` accepts this: `sharedWith` is present (:322-323 passes), the
  // sharedBy is the session atSign (:340-341 passes), and the text is
  // `[@recipient:]name[.namespace]@owner`, which `AtKey.fromString` parses.
  {
    row: 'plain shared key',
    cases: [
      { input: { key: 'k', sharedWith: '@bob' }, sends: '@bob:k.tally@alice' },
      { input: { key: 'k', sharedWith: '@Bob.Smith' }, sends: '@Bob.Smith:k.tally@alice' },
    ],
  },
  // `AtKey.fromString` reads the segment after the last dot as the namespace
  // (`at_key.dart` :321-326) and its setter folds it to lower case (:65-68);
  // `_isKeySegment` accepts `k.wavi` (`at_client_session.dart` :327-329).
  {
    row: 'own namespace',
    cases: [
      { input: { key: 'k', namespace: 'Wavi', sharedWith: '@bob' }, sends: '@bob:k.wavi@alice' },
      { input: { key: 'k', namespace: 'a1_b', sharedWith: '@bob' }, sends: '@bob:k.a1_b@alice' },
    ],
  },
  // `_atKey` checks `parts.last.split('@').first` as a key segment; with no
  // namespace the text is `key@owner`, which passes.
  {
    row: 'noNamespace',
    cases: [
      { input: { key: 'k', sharedWith: '@bob', noNamespace: true }, sends: '@bob:k@alice' },
      { input: { key: 'k', namespace: 'a.b', sharedWith: '@bob', noNamespace: true }, sends: '@bob:k@alice' },
    ],
  },
  // `AtKey.fromString` splits the owner on `@`, so `@bob.smith` is one owner;
  // `_atKey` compares the canonical sharedBy with the session's.
  {
    row: 'dotted session owner',
    session: { atSign: '@bob.smith', namespace: 'ns' },
    cases: [{ input: { key: 'x', namespace: 'ns', sharedWith: '@carol' }, sends: '@carol:x.ns@bob.smith' }],
  },
  // `_atKey` refuses a key with no recipient (`KeyRefusal.sharedWithMissing`,
  // about :322-323), so nothing may reach the bridge.
  {
    row: 'missing sharedWith',
    cases: [{ input: { key: 'k' }, refuses: 'NotifyKey.sharedWith' }],
  },
  // `_atKey` refuses a sharedBy other than the session atSign
  // (`KeyRefusal.sharedByMismatch`, about :340-341).
  {
    row: 'foreign sharedBy',
    cases: [{ input: { key: 'k', sharedWith: '@bob', sharedBy: '@carol' }, refuses: 'NotifyKey.sharedBy' }],
  },
  // `_atKey` canonicalises before comparing, so any case of the session's own
  // atSign is the same owner; the text carries the session's atSign in lower case.
  {
    row: 'same-owner sharedBy any case',
    cases: [{ input: { key: 'k', sharedWith: '@bob', sharedBy: '@ALICE' }, sends: '@bob:k.tally@alice' }],
  },
  // The bridge would read `k.a.b` as name `k.a` in namespace `b`, so a dotted
  // namespace is refused here.
  {
    row: 'dotted namespace',
    cases: [{ input: { key: 'k', sharedWith: '@bob', namespace: 'a.b' }, refuses: 'NotifyKey.namespace' }],
  },
  // For `a@b`, `AtKey.fromString` leaves `sharedBy` null (`at_key.dart`
  // :309-318), so `_atKey` refuses it as `sharedByInvalid`
  // (`at_client_session.dart` :337-338); `a:b` makes three colon parts and
  // `.k` fails `_isKeySegment`, both refused as `atKey` (:297-299, :327-329).
  {
    row: 'delimiter in name',
    cases: [
      { input: { key: 'a@b', sharedWith: '@bob' }, refuses: 'NotifyKey.key' },
      { input: { key: 'a:b', sharedWith: '@bob' }, refuses: 'NotifyKey.key' },
      { input: { key: '.k', sharedWith: '@bob' }, refuses: 'NotifyKey.key' },
    ],
  },
  // `_atKey` refuses `public:` and `cached:` key text outright
  // (`KeyRefusal.publicKey` / `KeyRefusal.cachedKey`), so the client must
  // refuse the flags before composing any text.
  {
    row: 'public / cached',
    cases: [
      { input: { key: 'k', sharedWith: '@bob', public: true }, refuses: 'NotifyKey.public' },
      { input: { key: 'k', sharedWith: '@bob', cached: 1 }, refuses: 'NotifyKey.cached' },
    ],
  },
];

for (const row of outbound) {
  it(`notify key conformance: ${row.row}`, async () => {
    const client = await AtClient.create({ ...(row.session ?? alice), keys });
    for (const { input, sends, refuses } of row.cases) {
      if (refuses !== undefined) {
        const error = await rejection(client.notify(input as never, 'v'));
        expect(error.code).toBe('invalid_argument');
        expect(error.message).toContain(refuses);
        continue;
      }
      await client.notify(input as never, 'v');
      expect(fake.session.notify).toHaveBeenLastCalledWith(sends, 'v');
    }
    if (row.cases.every(({ refuses }) => refuses !== undefined)) {
      expect(fake.session.notify).not.toHaveBeenCalled();
    } else {
      expect(fake.session.notify).toHaveBeenCalledTimes(row.cases.length);
    }
  });
}

interface InboundRow {
  /** The row's full test title. */
  row: string;
  /** The key parts the bridge envelope carries. */
  parts: Record<string, unknown>;
  /** The notification's `from`, as the bridge's verified sender. */
  from: unknown;
  /** The `AtKey` the event must carry; absent when the notification is skipped. */
  carries?: Record<string, unknown>;
}

const parts = (over: Record<string, unknown>) => ({
  name: 'k',
  namespace: 'tally',
  sharedWith: '@alice',
  sharedBy: '@bob',
  isPublic: false,
  isCached: false,
  ...over,
});

const inbound: InboundRow[] = [
  // The bridge parses the key; the event is built from its parts, and its
  // owner is the verified `from`.
  {
    row: 'subscribe key conformance: plain key',
    from: '@bob',
    parts: parts({}),
    carries: { key: 'k', namespace: 'tally', sharedWith: '@alice', sharedBy: '@bob' },
  },
  // The session already drops a mismatched sharedBy and sends it as `from`'s
  // canonical form; the package takes the owner from `from` regardless.
  {
    row: 'subscribe key conformance: dotted owner',
    from: '@bobsmith',
    parts: parts({ sharedBy: '@bob.smith' }),
    carries: { key: 'k', namespace: 'tally', sharedWith: '@alice', sharedBy: '@bobsmith' },
  },
  // The bridge sends `from` in its `@atSign` form; the package skips
  // one that is not in that form.
  {
    row: 'subscribe key conformance: no verified sender',
    from: 'bob',
    parts: parts({}),
  },
];

for (const row of inbound) {
  it(row.row, async () => {
    const client = await AtClient.create({ ...alice, keys });
    const events = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!({
      id: 'n1',
      value: 'v',
      epochMillis: 1,
      operation: 'update',
      from: row.from,
      key: '@alice:k.tally@bob',
      keyParts: row.parts,
    });
    if (row.carries === undefined) {
      // The skipped notification must not surface: the next event is the one
      // after it.
      fake.listeners[0]!({
        id: 'n2',
        value: 'v',
        epochMillis: 2,
        operation: 'update',
        from: '@bob',
        key: 'sentinel.tally@bob',
        keyParts: parts({ name: 'sentinel', sharedWith: null }),
      });
      expect((await events.next()).value.key).toMatchObject({
        key: 'sentinel',
        namespace: 'tally',
        sharedBy: '@bob',
      });
      return;
    }
    expect((await events.next()).value.key).toEqual(row.carries);
  });
}
