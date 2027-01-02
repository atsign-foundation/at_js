import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AtClient,
  AtError,
  type NotifyKey,
} from '../src/index.js';
import { MAX_BUFFERED_EVENTS } from '../src/subscription.js';
import { encryptedDocument, plainDocument } from './legacy-keys-helpers.js';
import { randomBytes } from 'node:crypto';
import { setBridgeLoader, type Bridge, type BridgeOptions, type BridgeSession } from '../src/loader.js';
import { rejection } from './rejection.js';

type Listener = (payload: unknown) => void;

function fakeCollection() {
  const watchers: Array<{ onEvent: Listener; onError: Listener }> = [];
  const stop = vi.fn();
  const item = { id: 'i1', owner: '@alice', type: 'task', data: { n: 1 }, sharedWith: [], createdAt: 1, expiresAt: 2, availableAt: null };
  const listing = { items: [item], unreadable: [{ id: 'u1', owner: '@bob', code: 'COLLECTION_ITEM_UNREADABLE' }] };
  const collection = {
    create: vi.fn(async () => item),
    get: vi.fn(async () => item as typeof item | null),
    list: vi.fn(async () => listing),
    query: vi.fn(async () => listing),
    update: vi.fn(async () => item),
    share: vi.fn(async () => item),
    remove: vi.fn(async () => null),
    watch: vi.fn((onEvent: Listener, onError: Listener) => {
      watchers.push({ onEvent, onError });
      return stop as () => void;
    }),
  };
  return { collection, watchers, stop, item, listing };
}

function fakeSession() {
  const listeners: Listener[] = [];
  const errorSinks: Listener[] = [];
  const statusListeners: Array<(status: string) => void> = [];
  const unsubscribe = vi.fn();
  const stopStatus = vi.fn();
  const col = fakeCollection();
  const session = {
    notify: vi.fn(async () => true),
    subscribe: vi.fn((_regex: string, listener: Listener, onError?: Listener) => {
      listeners.push(listener);
      if (onError) errorSinks.push(onError);
      return unsubscribe;
    }),
    status: vi.fn(() => 'connecting'),
    onStatus: vi.fn((listener: (status: string) => void) => {
      statusListeners.push(listener);
      return stopStatus;
    }),
    collection: vi.fn(async () => col.collection),
    otp: vi.fn(async () => '123456'),
    pendingEnrollments: vi.fn(async () => []),
    approve: vi.fn(async () => null),
    deny: vi.fn(async () => null),
    close: vi.fn(async () => null),
  };
  return {
    session,
    listeners,
    errorSinks,
    statusListeners,
    unsubscribe,
    stopStatus,
    col,
  };
}

function fakeBridge(session: BridgeSession) {
  return {
    create: vi.fn(async (_options: BridgeOptions) => session),
  };
}

function browser(overrides: { isSecureContext?: boolean } = {}) {
  vi.stubGlobal('window', { isSecureContext: overrides.isSecureContext ?? true });
}

const keys = '{"@alice":{}}';
const opts = { atSign: '@alice' as const, namespace: 'tally', keys };

let fake: ReturnType<typeof fakeSession>;
let bridge: ReturnType<typeof fakeBridge>;
let loader: ReturnType<typeof vi.fn<() => Promise<Bridge>>>;

beforeEach(() => {
  fake = fakeSession();
  bridge = fakeBridge(fake.session as unknown as BridgeSession);
  loader = vi.fn(async () => bridge as unknown as Bridge);
  setBridgeLoader(loader);
  browser();
});

afterEach(() => {
  setBridgeLoader();
  vi.unstubAllGlobals();
});

describe('create', () => {
  it('passes the atSign, namespace and keys to the bridge', async () => {
    await AtClient.create(opts);
    expect(bridge.create).toHaveBeenCalledWith({ atSign: '@alice', namespace: 'tally', keys });
    expect(bridge.create.mock.calls[0]![0]).toStrictEqual({ atSign: '@alice', namespace: 'tally', keys });
    await AtClient.create({ ...opts, atSign: '@a' });
    expect(bridge.create).toHaveBeenLastCalledWith({ atSign: '@a', namespace: 'tally', keys });
    await AtClient.create({ ...opts, keys: '' });
    expect(bridge.create).toHaveBeenLastCalledWith({ atSign: '@alice', namespace: 'tally', keys: '' });
    bridge.create.mockClear();
    const document = { '@alice': { k: 'v' } };
    await AtClient.create({ ...opts, keys: document });
    expect(bridge.create.mock.calls[0]![0].keys).toBe(document);
  });

  it('the .atKeys file the SDK writes with self-encrypted fields hands the bridge the decrypted document', async () => {
    const key = randomBytes(32);
    const plain = plainDocument(key);
    await AtClient.create({ ...opts, keys: JSON.stringify(encryptedDocument(plain, key)) });
    const sent = bridge.create.mock.calls[0]![0].keys;
    expect(typeof sent).toBe('string');
    expect(JSON.parse(sent as string)).toEqual(plain);
  });

  it('an encrypted object document reaches the bridge decrypted, as a new object', async () => {
    const key = randomBytes(32);
    const plain = plainDocument(key);
    const encrypted = encryptedDocument(plain, key);
    await AtClient.create({ ...opts, keys: encrypted });
    const sent = bridge.create.mock.calls[0]![0].keys;
    expect(sent).toEqual(plain);
    expect(sent).not.toBe(encrypted);
  });

  it('a document that cannot be decrypted rejects bad_key without reaching the bridge', async () => {
    const key = randomBytes(32);
    const { selfEncryptionKey: _omitted, ...rest } = encryptedDocument(plainDocument(key), key);
    expect((await rejection(AtClient.create({ ...opts, keys: rest }))).code).toBe('bad_key');
    expect(bridge.create).not.toHaveBeenCalled();
  });

  it('a document encrypted under another key rejects bad_key with the message naming the field', async () => {
    const plain = plainDocument(randomBytes(32));
    const wrong = encryptedDocument(plain, randomBytes(32));
    const error = await rejection(AtClient.create({ ...opts, keys: { ...wrong, selfEncryptionKey: randomBytes(32).toString('base64') } }));
    expect(error.code).toBe('bad_key');
    expect(error.message).toMatch(/^AtKeys: \w+ cannot be decrypted with the selfEncryptionKey$/);
    expect(error.message).not.toBe('AtKeys: the keys document could not be read; expected the .atKeys JSON text or an object');
    expect(bridge.create).not.toHaveBeenCalled();
  });

  it('a keys document whose getter throws rejects bad_key, not internal', async () => {
    const keys = {
      get aesPkamPrivateKey(): string {
        throw new Error('secret-detail');
      },
    };
    const error = await rejection(AtClient.create({ ...opts, keys }));
    expect(error.code).toBe('bad_key');
    expect(error.message).not.toContain('secret-detail');
    expect(error.message).toBe('AtKeys: the keys document could not be read; expected the .atKeys JSON text or an object');
    expect(bridge.create).not.toHaveBeenCalled();
  });

  it('an insecure page is refused before the keys are read', async () => {
    browser({ isSecureContext: false });
    expect((await rejection(AtClient.create({ ...opts, keys: { aesPkamPublicKey: 42 } }))).code).toBe('unsupported');
  });

  it('bad options are refused before the keys are read', async () => {
    const options = { ...opts, atSign: 1 as never, keys: { aesPkamPublicKey: 42 } };
    const error = await rejection(AtClient.create(options));
    expect(error.code).toBe('invalid_argument');
  });

  it('passes any rootDomain through', async () => {
    await AtClient.create({ ...opts, rootDomain: 'root.example.org:9002' });
    expect(bridge.create).toHaveBeenCalledWith({
      atSign: '@alice',
      namespace: 'tally',
      keys,
      rootDomain: 'root.example.org:9002',
    });
    await AtClient.create({ ...opts, rootDomain: '' });
    expect(bridge.create).toHaveBeenLastCalledWith({ atSign: '@alice', namespace: 'tally', keys, rootDomain: '' });
  });

  it('a missing namespace rejects invalid_argument before loading the bridge', async () => {
    const error = await rejection(AtClient.create({ atSign: '@alice', keys }));
    expect(error.code).toBe('invalid_argument');
    expect(loader).not.toHaveBeenCalled();
  });

  it('a non-string namespace rejects invalid_argument before loading the bridge', async () => {
    for (const bad of [5, true, {}, ['tally'], '']) {
      const error = await rejection(AtClient.create({ ...opts, namespace: bad } as never));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe('AtClientOptions.namespace: must be a non-empty string');
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('a missing or non-string atSign rejects invalid_argument before loading the bridge', async () => {
    for (const bad of [undefined, null, 5, '']) {
      const error = await rejection(AtClient.create({ ...opts, atSign: bad } as never));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe('AtClientOptions.atSign: must be a non-empty string');
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('create with a malformed atSign rejects invalid_argument before loading the bridge', async () => {
    for (const bad of ['alice', '@', '@al ice', '@a:b', ' @alice', '@a\tb']) {
      const error = await rejection(AtClient.create({ ...opts, atSign: bad } as never));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toMatch(/^AtClientOptions\.atSign/);
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('missing or mistyped keys reject invalid_argument naming keys before loading the bridge', async () => {
    for (const bad of [undefined, null, 5, true, [keys]]) {
      const error = await rejection(AtClient.create({ atSign: '@alice', namespace: 'tally', keys: bad } as never));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe('AtClientOptions.keys: must be an .atKeys JSON object or its text');
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('passkey sign-in options reject invalid_argument before loading the bridge', async () => {
    for (const extra of [{ passkey: undefined }, { passkey: true }, { passkey: false }, { rpId: 'example.com' }, { rpName: 'Tally' }, { passkey: true, rpId: 'example.com', rpName: 'Tally' }]) {
      const error = await rejection(AtClient.create({ ...opts, ...extra } as never));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe('passkey sign-in is not supported in v1');
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('a non-secure context rejects unsupported', async () => {
    browser({ isSecureContext: false });
    expect((await rejection(AtClient.create(opts))).code).toBe('unsupported');
    expect(loader).not.toHaveBeenCalled();
    vi.stubGlobal('window', {});
    expect((await rejection(AtClient.create(opts))).code).toBe('unsupported');
    expect((await rejection(AtClient.create(null as never))).code).toBe('unsupported');
    vi.unstubAllGlobals();
    expect((await rejection(AtClient.create(opts))).code).toBe('unsupported');
    expect(loader).not.toHaveBeenCalled();
  });

  it('has no passkey entry points', () => {
    for (const name of ['onboard', 'enroll', 'prfSupported']) {
      expect(name in AtClient).toBe(false);
      expect(name in AtClient.prototype).toBe(false);
    }
  });
});

describe('close', () => {
  it('close twice closes the bridge session once', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    await client.close();
    expect(fake.session.close).toHaveBeenCalledTimes(1);
  });

  it('a failed close rejects again on every retry and closes the bridge session once', async () => {
    const client = await AtClient.create(opts);
    fake.session.close.mockRejectedValueOnce({ code: 'internal', message: 'internal error' });
    expect((await rejection(client.close())).code).toBe('internal');
    expect((await rejection(client.close())).code).toBe('internal');
    expect(fake.session.close).toHaveBeenCalledTimes(1);
    expect((await rejection(client.otp())).code).toBe('closed');
    expect(fake.session.otp).not.toHaveBeenCalled();
  });

  it('concurrent close calls share one bridge close', async () => {
    const client = await AtClient.create(opts);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fake.session.close.mockImplementationOnce(async () => {
      await gate;
      return null;
    });
    const first = client.close();
    const second = client.close();
    expect(second).toBe(first);
    expect(fake.session.close).toHaveBeenCalledTimes(1);
    expect((await rejection(client.otp())).code).toBe('closed');
    expect(fake.session.otp).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
  });
});

describe('error mapping', () => {
  it('maps a {code, message} rejection to an AtError', async () => {
    bridge.create.mockRejectedValueOnce({ code: 'pkam_refused', message: 'refused' });
    const error = await rejection(AtClient.create(opts));
    expect(error).toMatchObject({ name: 'AtError', message: 'refused', code: 'pkam_refused' });
    expect(error).toBeInstanceOf(Error);
  });

  it('maps every code through unchanged', async () => {
    for (const code of [
      'pkam_refused', 'offline', 'timeout', 'notify_failed', 'onboarding_incomplete', 'enrollment_denied',
      'enrollment_in_flight', 'enrollment_conveyance_failed', 'closed', 'unsupported', 'internal',
      'bad_key', 'invalid_argument', 'storage_failed', 'already_open', 'overflow',
      'COLLECTION_INVALID_ARGUMENT', 'COLLECTION_ITEM_NOT_FOUND', 'COLLECTION_ITEM_NOT_OWNER',
      'COLLECTION_ITEM_ALREADY_EXISTS', 'COLLECTION_ITEM_HAS_SUB_ITEMS', 'COLLECTION_ITEM_UNREADABLE',
      'COLLECTION_ITEM_TOO_DEEP', 'COLLECTION_TYPE_MISMATCH', 'COLLECTION_ITEM_WRONG_TYPE',
      'COLLECTION_PARTIAL_FAILURE', 'COLLECTION_FAILED',
    ]) {
      bridge.create.mockRejectedValueOnce({ code, message: code });
      expect((await rejection(AtClient.create(opts))).code).toBe(code);
    }
    const client = await AtClient.create(opts);
    fake.session.otp.mockRejectedValueOnce({ code: 'unsupported', message: 'no __manage' });
    expect((await rejection(client.otp())).code).toBe('unsupported');
  });

  it('maps enrollment_conveyance_failed through unchanged', async () => {
    const client = await AtClient.create(opts);
    fake.session.approve.mockRejectedValueOnce({ code: 'enrollment_conveyance_failed', message: 'not delivered' });
    expect(await rejection(client.approve('e1'))).toMatchObject({
      name: 'AtError',
      code: 'enrollment_conveyance_failed',
      message: 'not delivered',
    });
  });

  it('maps invalid_argument through unchanged', async () => {
    const client = await AtClient.create(opts);
    fake.session.subscribe.mockReturnValueOnce({ code: 'invalid_argument', message: 'regex: must be a string' } as never);
    expect(() => client.subscribe('x')).toThrow(
      expect.objectContaining({ name: 'AtError', code: 'invalid_argument', message: 'regex: must be a string' }),
    );
  });

  it('maps enrollment_in_flight through unchanged', async () => {
    const client = await AtClient.create(opts);
    fake.session.deny.mockRejectedValueOnce({
      code: 'enrollment_in_flight',
      message: 'a decision for this request is already in flight',
    });
    expect(await rejection(client.deny('e1'))).toMatchObject({
      name: 'AtError',
      code: 'enrollment_in_flight',
      message: 'a decision for this request is already in flight',
    });
  });

  it('maps COLLECTION_ITEM_TOO_DEEP through unchanged', async () => {
    const client = await AtClient.create(opts);
    const tasks = await client.collection<{ n: number }>('tasks', { type: 'task' });
    fake.col.collection.get.mockRejectedValueOnce({ code: 'COLLECTION_ITEM_TOO_DEEP', message: 'too deep' });
    expect(await rejection(tasks.get('i1'))).toMatchObject({ code: 'COLLECTION_ITEM_TOO_DEEP' });
  });

  it('maps an unknown code or a thrown Error to internal', async () => {
    bridge.create.mockRejectedValueOnce({ code: 'brand_new', message: 'm' });
    const unknown = await rejection(AtClient.create(opts));
    expect(unknown.code).toBe('internal');
    expect(unknown.message).toBe('m');
    bridge.create.mockRejectedValueOnce(new TypeError('boom'));
    expect(await rejection(AtClient.create(opts))).toMatchObject({ code: 'internal', message: 'boom' });
    setBridgeLoader(loader);
    loader.mockRejectedValueOnce(new Error('no bundle'));
    expect(await rejection(AtClient.create(opts))).toMatchObject({ code: 'internal', message: 'no bundle' });
  });

  it('maps session call rejections too', async () => {
    const client = await AtClient.create(opts);
    fake.session.notify.mockRejectedValueOnce({ code: 'offline', message: 'down' });
    expect((await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'))).code).toBe('offline');
    fake.session.otp.mockRejectedValueOnce({ code: 'closed', message: 'gone' });
    expect((await rejection(client.otp())).code).toBe('closed');
    for (const code of ['timeout', 'bad_key'] as const) {
      fake.session.notify.mockRejectedValueOnce({ code, message: code });
      expect(await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'))).toMatchObject({ name: 'AtError', code });
    }
  });

  it('maps a notify_failed rejection through unchanged', async () => {
    const client = await AtClient.create(opts);
    fake.session.notify.mockRejectedValueOnce({
      code: 'notify_failed',
      message: 'the atServer could not reach the notification recipient',
    });
    expect(await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'))).toMatchObject({
      code: 'notify_failed',
      message: 'the atServer could not reach the notification recipient',
    });
  });

});

describe('session calls', () => {
  it('notify sends the key as atKey text with the session namespace and atSign', async () => {
    const client = await AtClient.create(opts);
    expect(await client.notify({ key: 'k', sharedWith: '@bob' }, 'ping')).toBe(true);
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k.tally@alice', 'ping');
    fake.session.notify.mockResolvedValueOnce(false);
    expect(await client.notify({ key: 'x', sharedWith: '@bob' }, 'ping')).toBe(false);
  });

  it('notify with a sharedBy other than the session atSign rejects invalid_argument and sends nothing', async () => {
    const client = await AtClient.create(opts);
    const error = await rejection(
      client.notify({ key: 'k', namespace: 'Other', sharedWith: '@bob', sharedBy: '@carol' } as never, 'v'),
    );
    expect(error.code).toBe('invalid_argument');
    expect(error.message).toBe('NotifyKey.sharedBy: must be the session atSign');
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify without sharedWith rejects invalid_argument naming NotifyKey.sharedWith and sends nothing', async () => {
    const client = await AtClient.create(opts);
    const error = await rejection(client.notify({ key: 'k' } as never, 'v'));
    expect(error.code).toBe('invalid_argument');
    expect(error.message).toContain('NotifyKey.sharedWith');
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify with noNamespace sends the key with no namespace', async () => {
    const client = await AtClient.create(opts);
    await client.notify(
      { key: 'k', namespace: 'other', sharedWith: '@bob', noNamespace: true },
      'v',
    );
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k@alice', 'v');
  });

  it('notify keeps the namespace when noNamespace is not true', async () => {
    const client = await AtClient.create(opts);
    for (const noNamespace of [1, 'true', {}]) {
      await client.notify({ key: 'k', sharedWith: '@bob', noNamespace } as never, 'v');
      expect(fake.session.notify).toHaveBeenLastCalledWith('@bob:k.tally@alice', 'v');
    }
  });

  it('notify rejects with closed after close()', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    expect((await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'))).code).toBe('closed');
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify refuses delimiters in key parts with invalid_argument naming the field', async () => {
    const client = await AtClient.create(opts);
    const name = "NotifyKey.key: must have no '@', ':', whitespace or ASCII control character and no leading or trailing '.'";
    const namespace = "NotifyKey.namespace: must be one word of letters, digits or '_'";
    const sharedWith = "NotifyKey.sharedWith: must be one @atSign with no ':' or whitespace";
    const sharedByOther = 'NotifyKey.sharedBy: must be the session atSign';
    const sharedByEmpty = 'NotifyKey.sharedBy: must be a non-empty string';
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ key: 'k', sharedWith: '@bob', sharedBy: 'x@alice' }, sharedByOther],
      [{ key: 'k', sharedWith: '@bob', namespace: 'a.b' }, namespace],
      [{ key: 'k', sharedWith: '@bob', namespace: 'a-b' }, namespace],
      [{ key: 'a@b', sharedWith: '@bob' }, name],
      [{ key: 'a:b', sharedWith: '@bob' }, name],
      [{ key: '.k', sharedWith: '@bob' }, name],
      [{ key: 'k.', sharedWith: '@bob' }, name],
      [{ key: 'a b', sharedWith: '@bob' }, name],
      [{ key: 'a\tb', sharedWith: '@bob' }, name],
      [{ key: 'a\nb', sharedWith: '@bob' }, name],
      [{ key: 'a\x00b', sharedWith: '@bob' }, name],
      [{ key: 'a\x01b', sharedWith: '@bob' }, name],
      [{ key: 'a\x1fb', sharedWith: '@bob' }, name],
      [{ key: 'a\x7fb', sharedWith: '@bob' }, name],
      [{ key: 'k', sharedWith: 'bob' }, sharedWith],
      [{ key: 'k', sharedWith: '@a@b' }, sharedWith],
      [{ key: 'k', sharedWith: '@a:b' }, sharedWith],
      [{ key: 'k', sharedWith: '@b ob' }, sharedWith],
      [{ key: 'k', sharedWith: '@' }, sharedWith],
      [{ key: 'k', sharedWith: '@bob', sharedBy: '' }, sharedByEmpty],
      [{ key: 'k', sharedWith: '@bob', sharedBy: null }, sharedByEmpty],
      [{ key: 'k', sharedWith: '@bob', sharedBy: ['@alice'] }, sharedByEmpty],
      [{ key: 'k', sharedWith: '@bob', sharedBy: 5 }, sharedByEmpty],
    ];
    for (const [key, message] of cases) {
      const error = await rejection(client.notify(key as never, 'v'));
      expect(error).toMatchObject({ code: 'invalid_argument', message });
    }
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify refuses a truthy public or cached flag', async () => {
    const client = await AtClient.create(opts);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ key: 'k', sharedWith: '@bob', public: true }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', public: 1 }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', public: 'yes' }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', cached: true }, 'NotifyKey.cached'],
      [{ key: 'k', sharedWith: '@bob', cached: 1 }, 'NotifyKey.cached'],
      [{ key: 'k', sharedWith: '@bob', cached: 'yes' }, 'NotifyKey.cached'],
    ];
    for (const [key, field] of cases) {
      expect(await rejection(client.notify(key as never, 'v'))).toMatchObject({
        code: 'invalid_argument',
        message: `${field}: cannot be sent in a notification`,
      });
    }
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify with an empty or non-string key part rejects invalid_argument naming the field and sends nothing', async () => {
    const client = await AtClient.create(opts);
    const cases: Array<[NotifyKey, string]> = [
      [{ key: '', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 5, sharedWith: '@bob' } as never, 'NotifyKey.key'],
      [{ key: 'k', sharedWith: '' } as never, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: 5 } as never, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@bob', namespace: '' }, 'NotifyKey.namespace'],
      [{ key: 'k', sharedWith: '@bob', namespace: 5 } as never, 'NotifyKey.namespace'],
    ];
    for (const [key, field] of cases) {
      const error = await rejection(client.notify(key, 'v'));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe(`${field}: must be a non-empty string`);
    }
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('notify with a key that is null, not an object, or an array rejects invalid_argument naming NotifyKey and sends nothing', async () => {
    const client = await AtClient.create(opts);
    for (const key of [null, undefined, 'k', 5, true, []]) {
      const error = await rejection(client.notify(key as never, 'v'));
      expect(error.code).toBe('invalid_argument');
      expect(error.message).toBe('NotifyKey: must be an object');
    }
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it("a key's own namespace is sent in lower case", async () => {
    const client = await AtClient.create(opts);
    await client.notify({ key: 'k', namespace: 'Wavi', sharedWith: '@bob' }, 'v');
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k.wavi@alice', 'v');
  });

  it('the dots of a dotted session atSign are kept in the owner', async () => {
    const client = await AtClient.create({ ...opts, atSign: '@bob.smith', namespace: 'ns' });
    await client.notify({ key: 'x', sharedWith: '@carol' }, 'v');
    expect(fake.session.notify).toHaveBeenCalledWith('@carol:x.ns@bob.smith', 'v');
  });

  it('an accepted notify asks the bridge once', async () => {
    const client = await AtClient.create(opts);
    expect(await client.notify({ key: 'k', sharedWith: '@bob' }, 'v')).toBe(true);
    expect(fake.session.notify).toHaveBeenCalledTimes(1);
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k.tally@alice', 'v');
  });

  it('a key the bridge refuses rejects bad_key', async () => {
    const client = await AtClient.create(opts);
    fake.session.notify.mockRejectedValueOnce({ code: 'bad_key', message: 'the bridge refused the key text' });
    const error = await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'));
    expect(error.code).toBe('bad_key');
    expect(error.message).toBe('the bridge refused the key text');
  });
});

describe('pairing', () => {
  it('otp, pendingEnrollments, approve and deny reach the bridge', async () => {
    const client = await AtClient.create(opts);
    expect(await client.otp()).toBe('123456');
    const pending = [{ id: 'e1', appName: 'app', deviceName: 'phone', namespaces: { tally: 'rw' }, status: 'pending' }, { id: 'e2', appName: 'other', deviceName: 'laptop', namespaces: { tally: 'r' } }];
    fake.session.pendingEnrollments.mockResolvedValue(pending as never);
    expect(await client.pendingEnrollments()).toEqual(pending);
    expect((await client.pendingEnrollments())[0]).not.toBe(pending[0]);
    expect((await client.pendingEnrollments())[0]!.namespaces).toBe(pending[0]!.namespaces);
    await client.approve('e1');
    await client.deny('e2');
    expect(fake.session.approve).toHaveBeenCalledWith('e1');
    expect(fake.session.deny).toHaveBeenCalledWith('e2');
    await client.approve('approve-me');
    expect(fake.session.approve).toHaveBeenLastCalledWith('approve-me');
  });

  it('otp, pendingEnrollments, approve and deny reject with closed after close()', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    expect((await rejection(client.otp())).code).toBe('closed');
    expect((await rejection(client.pendingEnrollments())).code).toBe('closed');
    expect((await rejection(client.approve('e1'))).code).toBe('closed');
    expect((await rejection(client.deny('e1'))).code).toBe('closed');
    expect((await rejection(client.otp())).message).toBe('the session is closed');
    for (const method of ['otp', 'pendingEnrollments', 'approve', 'deny'] as const) {
      expect(fake.session[method]).not.toHaveBeenCalled();
    }
  });
});

const noteFromBob = {
  key: 'note.tally@bob',
  keyParts: { name: 'note', namespace: 'tally', sharedWith: null, sharedBy: '@bob', isPublic: false, isCached: false },
};
const payload = (over: Record<string, unknown> = {}) => ({
  id: 'n1',
  from: '@alice',
  key: '@alice:rpc.req.1.tally@alice',
  keyParts: { name: 'rpc.req.1', namespace: 'tally', sharedWith: '@alice', sharedBy: '@alice', isPublic: false, isCached: false },
  value: 'ping',
  epochMillis: 1,
  operation: 'update',
  ...over,
});

describe('subscribe', () => {
  it('a failed subscribe surfaces its code as an AtError', async () => {
    const client = await AtClient.create(opts);
    fake.session.subscribe.mockReturnValueOnce({ code: 'closed', message: 'the session is closed' } as never);
    expect(() => client.subscribe()).toThrow(expect.objectContaining({ name: 'AtError', code: 'closed' }));
  });

  it('throws the AtError of a {code, message} the bridge throws', async () => {
    const client = await AtClient.create(opts);
    fake.session.subscribe.mockImplementationOnce(() => {
      throw { code: 'closed', message: 'the session is closed' };
    });
    expect(() => client.subscribe()).toThrow(expect.objectContaining({ code: 'closed' }));
  });

  it('registers on the bridge at call time, not at the first next()', async () => {
    const client = await AtClient.create(opts);
    client.subscribe('rpc');
    expect(fake.session.subscribe).toHaveBeenCalledTimes(1);
    expect(fake.session.subscribe.mock.calls[0]![0]).toBe('rpc');
  });

  it('defaults the regex to the namespace', async () => {
    const client = await AtClient.create({ ...opts, namespace: 'tally.v1' });
    client.subscribe();
    expect(fake.session.subscribe.mock.calls[0]![0]).toBe('\\.tally\\.v1@');
    client.subscribe('');
    expect(fake.session.subscribe.mock.calls.at(-1)![0]).toBe('');
  });

  it('the default regex escapes every metacharacter of the namespace', async () => {
    const client = await AtClient.create({ ...opts, namespace: 'tally+x' });
    client.subscribe();
    expect(fake.session.subscribe).toHaveBeenCalledWith('\\.tally\\+x@', expect.any(Function), expect.any(Function));
  });

  it('a null regex is the default regex', async () => {
    const client = await AtClient.create(opts);
    client.subscribe(null as never);
    expect(fake.session.subscribe).toHaveBeenCalledWith('\\.tally@', expect.any(Function), expect.any(Function));
  });

  it('buffers events and maps them to AtEvents', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!(payload());
    fake.listeners[0]!(payload({ operation: 'delete', value: null, from: '@bob', ...noteFromBob }));
    expect(await events.next()).toEqual({
      done: false,
      value: {
        operation: 'update',
        from: '@alice',
        key: { key: 'rpc.req.1', namespace: 'tally', sharedWith: '@alice', sharedBy: '@alice' },
        value: 'ping',
      },
    });
    const second = await events.next();
    expect(second.value).toEqual({
      operation: 'delete',
      from: '@bob',
      key: { key: 'note', namespace: 'tally', sharedBy: '@bob' },
    });
    expect('value' in second.value).toBe(false);
    fake.listeners[0]!(payload({ from: '@bob', operation: 'update', value: undefined, ...noteFromBob }));
    const absent = await events.next();
    expect(absent.value).toMatchObject({ from: '@bob' });
    expect('value' in absent.value).toBe(false);
    fake.listeners[0]!(payload({ from: '@bob', value: '', ...noteFromBob }));
    expect((await events.next()).value.value).toBe('');
  });

  it('carries the sending atSign from the bridge', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!(payload({ from: '@bob', ...noteFromBob }));
    expect((await events.next()).value.from).toBe('@bob');
  });

  it('subscribe takes the key owner from the verified sender', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!(
      payload({
        from: '@bobsmith',
        key: '@alice:k.tally@bob.smith',
        keyParts: { name: 'k', namespace: 'tally', sharedWith: '@alice', sharedBy: '@bob.smith', isPublic: false, isCached: false },
      }),
    );
    const event = (await events.next()).value;
    expect(event.key.sharedBy).toBe('@bobsmith');
    expect(event.from).toBe('@bobsmith');
  });

  it('subscribe skips a notification with no verified sender', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    const withoutFrom = {
      id: 'n0',
      key: 'k.tally@bob',
      value: null,
      epochMillis: 1,
      operation: 'update',
    };
    fake.listeners[0]!(withoutFrom);
    fake.listeners[0]!(payload({ from: '' }));
    fake.listeners[0]!(payload({ from: 'bob' }));
    fake.listeners[0]!(payload({ from: 5 }));
    fake.listeners[0]!(payload({ from: '@' }));
    fake.listeners[0]!(payload({ from: '@a', ...noteFromBob }));
    expect((await events.next()).value).toMatchObject({ from: '@a' });
    fake.listeners[0]!(payload({ from: '@bob', ...noteFromBob }));
    expect((await events.next()).value).toMatchObject({
      from: '@bob',
      key: { key: 'note', namespace: 'tally', sharedBy: '@bob' },
    });
  });

  it('a subscription that buffers past the cap unsubscribes and rejects with overflow', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    for (let i = 0; i <= MAX_BUFFERED_EVENTS; i++) fake.listeners[0]!(payload());
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    await expect(events.next()).rejects.toMatchObject({
      code: 'overflow', message: 'the subscription buffered more than 4096 events',
    });
    expect(await events.next()).toEqual({ done: true, value: undefined });
  });

  it('break unsubscribes once', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe();
    fake.listeners[0]!(payload());
    for await (const event of events) {
      expect(event.operation).toBe('update');
      break;
    }
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    fake.listeners[0]!(payload());
    expect(await events[Symbol.asyncIterator]().next()).toEqual({ done: true, value: undefined });
  });

  it('an unsubscribe that throws does not escape close, break or overflow', async () => {
    fake.unsubscribe.mockImplementation(() => { throw new Error('stop'); });
    const client = await AtClient.create(opts);
    const a = client.subscribe()[Symbol.asyncIterator]();
    const b = client.subscribe('x')[Symbol.asyncIterator]();
    await expect(client.close()).resolves.toBeUndefined();
    expect(await a.next()).toEqual({ done: true, value: undefined });
    expect(await b.next()).toEqual({ done: true, value: undefined });
    expect(fake.session.close).toHaveBeenCalledTimes(1);
    const c = await AtClient.create(opts);
    const events = c.subscribe();
    fake.listeners.at(-1)!(payload());
    for await (const _ of events) break;
    const d = await AtClient.create(opts);
    const more = d.subscribe()[Symbol.asyncIterator]();
    for (let i = 0; i <= MAX_BUFFERED_EVENTS; i++) fake.listeners.at(-1)!(payload());
    await expect(more.next()).rejects.toMatchObject({ code: 'overflow' });
    expect(fake.unsubscribe).toHaveBeenCalledTimes(4);
  });

  it('an error thrown by the loop body unsubscribes once', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe();
    fake.listeners[0]!(payload({ from: '@bob', ...noteFromBob }));
    await expect((async () => { for await (const _ of events) throw new Error('app'); })()).rejects.toThrow('app');
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('close ends every open iterator, unsubscribes each and closes the bridge session', async () => {
    const client = await AtClient.create(opts);
    const a = client.subscribe()[Symbol.asyncIterator]();
    const b = client.subscribe('x')[Symbol.asyncIterator]();
    const waiting = a.next();
    await client.close();
    expect(await waiting).toEqual({ done: true, value: undefined });
    expect(await b.next()).toEqual({ done: true, value: undefined });
    expect(fake.unsubscribe).toHaveBeenCalledTimes(2);
    expect(fake.session.close).toHaveBeenCalledTimes(1);
    fake.session.close.mockReturnValueOnce(new Promise(() => {}));
    const c = await AtClient.create(opts);
    const d = c.subscribe()[Symbol.asyncIterator]();
    const pending = d.next();
    void c.close();
    expect(await pending).toEqual({ done: true, value: undefined });
  });

  it('close returns the same promise to every call and ends iterators once', async () => {
    const client = await AtClient.create(opts);
    const ends = [vi.fn(), vi.fn()];
    fake.session.subscribe
      .mockImplementationOnce(() => ends[0] as never)
      .mockImplementationOnce(() => ends[1] as never);
    const a = client.subscribe()[Symbol.asyncIterator]();
    const b = client.subscribe('x')[Symbol.asyncIterator]();
    const p = client.close();
    expect(client.close()).toBe(p);
    await p;
    expect(ends[0]).toHaveBeenCalledTimes(1);
    expect(ends[1]).toHaveBeenCalledTimes(1);
    expect(await a.next()).toEqual({ done: true, value: undefined });
    expect(await b.next()).toEqual({ done: true, value: undefined });
    await client.close();
    expect(ends[0]).toHaveBeenCalledTimes(1);
    expect(ends[1]).toHaveBeenCalledTimes(1);
    expect(fake.session.close).toHaveBeenCalledTimes(1);
  });

  it('calls after a failed close reject closed', async () => {
    const client = await AtClient.create(opts);
    fake.session.close.mockRejectedValueOnce({ code: 'internal', message: 'internal error' });
    expect((await rejection(client.close())).code).toBe('internal');
    expect((await rejection(client.notify({ key: 'k', sharedWith: '@bob' }, 'v'))).code).toBe('closed');
    expect(fake.session.notify).not.toHaveBeenCalled();
  });

  it('subscribe after close throws closed without touching the bridge', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    let thrown: unknown;
    try {
      client.subscribe();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(AtError);
    expect((thrown as AtError).code).toBe('closed');
    expect(fake.session.subscribe).not.toHaveBeenCalled();
  });
});

describe('subscribe errors', () => {
  it('an error on the stream rejects one next() and the stream carries on', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    const stream = { [Symbol.asyncIterator]: () => events };
    fake.errorSinks[0]!({ code: 'internal', message: 'internal error' });
    await expect(events.next()).rejects.toMatchObject({ name: 'AtError', code: 'internal' });
    fake.errorSinks[0]!({ code: 'internal', message: 'internal error' });
    await expect((async () => { for await (const _ of stream); })()).rejects.toMatchObject({
      name: 'AtError',
      code: 'internal',
    });
    expect(fake.unsubscribe).not.toHaveBeenCalled();
    fake.listeners[0]!(payload());
    expect((await events.next()).value).toMatchObject({ from: expect.any(String) });
  });

  it('an error while a reader waits rejects that read', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    const waiting = events.next();
    fake.errorSinks[0]!({ code: 'closed', message: 'gone' });
    await expect(waiting).rejects.toMatchObject({ code: 'closed' });
  });
});

describe('status', () => {
  it('reads the bridge status', async () => {
    const client = await AtClient.create(opts);
    expect(client.status).toBe('connecting');
    fake.session.status.mockReturnValue('waiting:network');
    expect(client.status).toBe('waiting:network');
    await client.close();
    expect(client.status).toBe('waiting:network');
  });

  it('onStatus delivers changes and returns an off function', async () => {
    const client = await AtClient.create(opts);
    const seen: string[] = [];
    const off = client.onStatus((s) => seen.push(s));
    fake.statusListeners[0]!('connected');
    fake.statusListeners[0]!('waiting:server');
    off();
    expect(seen).toEqual(['connected', 'waiting:server']);
    expect(fake.stopStatus).toHaveBeenCalledTimes(1);
  });

  it('onStatus surfaces a bridge failure as an AtError', async () => {
    const client = await AtClient.create(opts);
    fake.session.onStatus.mockReturnValueOnce({ code: 'closed', message: 'gone' } as never);
    expect(() => client.onStatus(() => {})).toThrow(expect.objectContaining({ name: 'AtError', code: 'closed' }));
  });

  it('onStatus after close throws closed without touching the bridge', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    expect(() => client.onStatus(() => {})).toThrow(expect.objectContaining({ code: 'closed' }));
    expect(() => client.onStatus(null as never)).toThrow(expect.objectContaining({ code: 'closed' }));
    expect(fake.session.onStatus).not.toHaveBeenCalled();
  });

  it('onStatus rejects non-function listeners before touching the bridge', async () => {
    const client = await AtClient.create(opts);
    expect(() => client.onStatus(null as never)).toThrow(expect.objectContaining({ code: 'invalid_argument' }));
    expect(fake.session.onStatus).not.toHaveBeenCalled();
  });

  it('create(null) rejects with invalid_argument', async () => {
    const error = await rejection(AtClient.create(null as never));
    expect(error.code).toBe('invalid_argument');
    expect(error.message).toBe('AtClientOptions: must be an object');
    expect(loader).not.toHaveBeenCalled();
  });

  it('create with non-object options rejects with invalid_argument', async () => {
    for (const bad of ['opts', 1, [opts]]) {
      const error = await rejection(AtClient.create(bad as never));
      expect(error).toMatchObject({ code: 'invalid_argument', message: 'AtClientOptions: must be an object' });
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('create lowercases the namespace for the client but not for the bridge', async () => {
    const client = await AtClient.create({ ...opts, namespace: 'Tally' });
    expect(bridge.create.mock.calls.at(-1)![0].namespace).toBe('Tally');
    await client.notify({ key: 'k', sharedWith: '@bob' }, 'v');
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k.tally@alice', 'v');
  });

  it('create lowercases the session atSign for the client but not for the bridge', async () => {
    const client = await AtClient.create({ ...opts, atSign: '@Alice' });
    expect(bridge.create.mock.calls.at(-1)![0].atSign).toBe('@Alice');
    await client.notify({ key: 'k', sharedWith: '@bob' }, 'v');
    expect(fake.session.notify).toHaveBeenCalledWith('@bob:k.tally@alice', 'v');
  });

  it('create passes a dotted or mixed-case atSign to the bridge unchanged', async () => {
    await AtClient.create({ ...opts, atSign: '@Bob.Smith' });
    expect(bridge.create.mock.calls.at(-1)![0].atSign).toBe('@Bob.Smith');
  });

  it('every closed rejection from the client says the session is closed', async () => {
    const client = await AtClient.create(opts);
    await client.close();
    expect(await rejection(client.otp())).toMatchObject({ code: 'closed', message: 'the session is closed' });
    expect(() => client.subscribe()).toThrow(
      expect.objectContaining({ code: 'closed', message: 'the session is closed' }),
    );
    expect(() => client.onStatus(() => {})).toThrow(
      expect.objectContaining({ code: 'closed', message: 'the session is closed' }),
    );
  });

  it('subscribe lowercases namespace in the default regex', async () => {
    const client = await AtClient.create({ ...opts, namespace: 'Tally' });
    client.subscribe();
    expect(fake.session.subscribe).toHaveBeenCalledWith(
      '\\.tally@',
      expect.any(Function),
      expect.any(Function),
    );
  });

  it("subscribe maps a delivered notification's malformed key parts to bad_key without crashing the listener", async () => {
    const client = await AtClient.create(opts);
    const iter = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!({ ...payload(), keyParts: undefined });
    await expect(iter.next()).rejects.toMatchObject({ code: 'bad_key' });
    for (const other of [null, undefined]) {
      fake.listeners[0]!(other);
      const internal = await iter.next().then(() => undefined, (e: unknown) => e);
      expect(internal).toBeInstanceOf(AtError);
      expect(internal).toMatchObject({ name: 'AtError', code: 'internal' });
    }
    fake.listeners[0]!(payload({ from: '@bob', value: 'v', ...noteFromBob }));
    expect((await iter.next()).value).toMatchObject({ from: '@bob', key: { key: 'note', namespace: 'tally', sharedBy: '@bob' }, value: 'v' });
  });

  it('subscribe skips a payload that is not a notification', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    for (const other of ['text', 5, true, [], {}]) fake.listeners[0]!(other);
    fake.listeners[0]!(payload({ from: '@bob', ...noteFromBob }));
    expect((await events.next()).value.from).toBe('@bob');
  });

  it('a value and operation of another kind are passed on', async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    fake.listeners[0]!(payload({ from: '@bob', value: 7, operation: 'purge', ...noteFromBob }));
    expect((await events.next()).value).toMatchObject({ value: 7, operation: 'purge' });
  });

  it("an event's key is built from the notification's key parts and its sending atSign", async () => {
    const client = await AtClient.create(opts);
    const events = client.subscribe()[Symbol.asyncIterator]();
    const parts = (over: Record<string, unknown>) => ({
      name: 'note', namespace: 'tally', sharedWith: null, sharedBy: '@ignored', isPublic: false, isCached: false, ...over,
    });
    const keyOf = async (keyParts: Record<string, unknown>) => {
      fake.listeners[0]!(payload({ from: '@bob', keyParts }));
      return (await events.next()).value.key;
    };
    expect(await keyOf(parts({ sharedWith: '@alice', isPublic: true, isCached: true }))).toEqual({
      key: 'note', namespace: 'tally', sharedWith: '@alice', sharedBy: '@bob', public: true, cached: true,
    });
    expect(await keyOf(parts({}))).toEqual({ key: 'note', namespace: 'tally', sharedBy: '@bob' });
    expect(await keyOf(parts({ namespace: null }))).toEqual({ key: 'note', noNamespace: true, sharedBy: '@bob' });
  });

  it('has no retry', async () => {
    const client = await AtClient.create(opts);
    expect('retry' in client).toBe(false);
  });
});

describe('collection', () => {
  async function open() {
    const client = await AtClient.create(opts);
    const tasks = await client.collection<{ n: number }>('tasks', { type: 'task', eventSource: 'both', expiration: 5000 });
    return { client, tasks };
  }

  it('passes name and options to the bridge', async () => {
    await open();
    expect(fake.session.collection).toHaveBeenCalledWith('tasks', {
      type: 'task',
      eventSource: 'both',
      expiration: 5000,
    });
  });

  it('create passes data and options and resolves the item', async () => {
    const { tasks } = await open();
    const created = await tasks.create({ n: 1 }, { id: 'i1', sharedWith: ['@bob'] });
    expect(fake.col.collection.create).toHaveBeenCalledWith({ n: 1 }, { id: 'i1', sharedWith: ['@bob'] });
    expect(created).toBe(fake.col.item);
  });

  it('get takes an id string or an address and resolves null for none', async () => {
    const { tasks } = await open();
    await tasks.get('i1');
    await tasks.get({ id: 'i2', owner: '@bob' });
    expect(fake.col.collection.get.mock.calls).toEqual([[{ id: 'i1' }], [{ id: 'i2', owner: '@bob' }]]);
    fake.col.collection.get.mockResolvedValueOnce(null);
    expect(await tasks.get('gone')).toBeNull();
    expect(fake.col.collection.get).toHaveBeenLastCalledWith({ id: 'gone' });
  });

  it('list and query resolve items and unreadable', async () => {
    const { tasks } = await open();
    const where = [{ path: 'n', op: '>=' as const, value: 1 }];
    expect(await tasks.list()).toEqual(fake.col.listing);
    expect(await tasks.query(where)).toEqual(fake.col.listing);
    expect(fake.col.collection.list).toHaveBeenCalled();
    expect(fake.col.collection.query).toHaveBeenCalledWith(where);
  });

  it('update, share and remove pass the address', async () => {
    const { tasks } = await open();
    expect(await tasks.update('i1', { n: 2 })).toBe(fake.col.item);
    expect(await tasks.share({ id: 'i1', owner: '@alice' }, ['@bob'])).toBe(fake.col.item);
    await tasks.share('i1', ['@bob']);
    expect(await tasks.remove('i1', { cascade: true })).toBeUndefined();
    expect(fake.col.collection.update).toHaveBeenCalledWith({ id: 'i1' }, { n: 2 });
    expect(fake.col.collection.share).toHaveBeenNthCalledWith(1, { id: 'i1', owner: '@alice' }, ['@bob']);
    expect(fake.col.collection.share).toHaveBeenNthCalledWith(2, { id: 'i1' }, ['@bob']);
    expect(fake.col.collection.remove).toHaveBeenCalledWith({ id: 'i1' }, { cascade: true });
    fake.col.collection.remove.mockRejectedValueOnce({ code: 'COLLECTION_FAILED', message: 'boom' });
    expect(await rejection(tasks.remove('i1'))).toMatchObject({ name: 'AtError', code: 'COLLECTION_FAILED' });
  });

  it('a collection failure rejects with its code and details', async () => {
    const { tasks } = await open();
    fake.col.collection.share.mockRejectedValueOnce({
      code: 'COLLECTION_PARTIAL_FAILURE',
      message: 'some writes failed',
      id: 'i1',
      owner: '@alice',
      kind: 'AtKeyException',
      failures: [{ op: 'update', recipient: '@bob', kind: 'Unknown' }],
    });
    const error = await rejection(tasks.share('i1', ['@bob']));
    expect(error).toMatchObject({
      code: 'COLLECTION_PARTIAL_FAILURE',
      message: 'some writes failed',
      id: 'i1',
      owner: '@alice',
      kind: 'AtKeyException',
      failures: [{ op: 'update', recipient: '@bob', kind: 'Unknown' }],
    });
  });

  it('a failed open rejects with the bridge code', async () => {
    const client = await AtClient.create(opts);
    fake.session.collection.mockRejectedValueOnce({ code: 'COLLECTION_INVALID_ARGUMENT', message: 'bad' });
    expect((await rejection(client.collection('x', { type: 't' }))).code).toBe('COLLECTION_INVALID_ARGUMENT');
  });

  it('item data keeps a prototype-less object as it arrives', async () => {
    const { tasks } = await open();
    const data = Object.create(null) as Record<string, unknown>;
    data['__proto__'] = 'p';
    fake.col.collection.get.mockResolvedValueOnce({ ...fake.col.item, data } as never);
    const found = await tasks.get('i1');
    expect(Object.getPrototypeOf(found!.data)).toBeNull();
    expect(Object.keys(found!.data)).toEqual(['__proto__']);
  });

  it('watch delivers events, including unknown ones', async () => {
    const { tasks } = await open();
    const events = tasks.watch()[Symbol.asyncIterator]();
    fake.col.watchers[0]!.onEvent({ type: 'updated', id: 'i1', owner: '@alice' });
    fake.col.watchers[0]!.onEvent({ type: 'unknown', id: 'i2', owner: '@bob' });
    expect((await events.next()).value).toEqual({ type: 'updated', id: 'i1', owner: '@alice' });
    expect((await events.next()).value).toEqual({ type: 'unknown', id: 'i2', owner: '@bob' });
  });

  it('watch keeps a null owner on a sub-item ancestor', async () => {
    const { tasks } = await open();
    const events = tasks.watch()[Symbol.asyncIterator]();
    const ancestry = [{ id: 'p1', subName: 'comments', owner: null }];
    fake.col.watchers[0]!.onEvent({ type: 'subItemUpdated', id: 'c1', owner: '@alice', ancestry });
    const event = (await events.next()).value;
    expect(event).toEqual({ type: 'subItemUpdated', id: 'c1', owner: '@alice', ancestry });
    expect((event as { ancestry: unknown }).ancestry).toBe(ancestry);
  });

  it('watch errors reject one next() and the stream carries on', async () => {
    const { tasks } = await open();
    const stream = tasks.watch(); const events = stream[Symbol.asyncIterator]();
    fake.col.watchers[0]!.onError({ code: 'COLLECTION_FAILED', message: 'boom' });
    const error = await events.next().then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(AtError);
    expect(error).toMatchObject({ code: 'COLLECTION_FAILED' });
    fake.col.watchers[0]!.onError({ code: 'COLLECTION_FAILED', message: 'boom' });
    await expect((async () => { for await (const _ of stream); })()).rejects.toMatchObject({
      name: 'AtError',
      code: 'COLLECTION_FAILED',
    });
    expect(fake.col.stop).not.toHaveBeenCalled();
    fake.col.watchers[0]!.onEvent({ type: 'updated', id: 'i1', owner: '@alice' });
    expect((await events.next()).value).toEqual({ type: 'updated', id: 'i1', owner: '@alice' });
  });

  it('breaking out of watch stops it once', async () => {
    const { tasks } = await open();
    const events = tasks.watch();
    fake.col.watchers[0]!.onEvent({ type: 'updated', id: 'i1', owner: '@alice' });
    for await (const _ of events) break;
    expect(fake.col.stop).toHaveBeenCalledTimes(1);
  });

  it('an error thrown by the loop body stops the watch once', async () => {
    const { tasks } = await open();
    const events = tasks.watch();
    fake.col.watchers[0]!.onEvent({ type: 'updated', id: 'i1', owner: '@alice' });
    await expect((async () => { for await (const _ of events) throw new Error('app'); })()).rejects.toThrow('app');
    expect(fake.col.stop).toHaveBeenCalledTimes(1);
  });

  it('close still closes the session when a watch stop throws', async () => {
    const { client, tasks } = await open();
    tasks.watch();
    fake.col.stop.mockImplementationOnce(() => { throw new Error('stop'); });
    await client.close();
    expect(fake.col.stop).toHaveBeenCalledTimes(1);
    expect(fake.session.close).toHaveBeenCalledTimes(1);
  });

  it('a watch the bridge cannot start throws its AtError', async () => {
    const { tasks } = await open();
    fake.col.collection.watch.mockReturnValueOnce({ code: 'closed', message: 'gone' } as never);
    expect(() => tasks.watch()).toThrow(expect.objectContaining({ name: 'AtError', code: 'closed' }));
    fake.col.collection.watch.mockImplementationOnce(() => {
      throw { code: 'closed', message: 'gone' };
    });
    expect(() => tasks.watch()).toThrow(expect.objectContaining({ name: 'AtError', code: 'closed' }));
  });

  it('close ends open watches', async () => {
    const { client, tasks } = await open();
    const events = tasks.watch()[Symbol.asyncIterator]();
    const waiting = events.next();
    await client.close();
    expect(await waiting).toEqual({ done: true, value: undefined });
    expect(fake.col.stop).toHaveBeenCalledTimes(1);
  });

  it('every operation rejects closed after close, without touching the bridge', async () => {
    const { client, tasks } = await open();
    await client.close();
    for (const call of [
      () => tasks.create({ n: 1 }),
      () => tasks.get('i1'),
      () => tasks.list(),
      () => tasks.query([]),
      () => tasks.update('i1', { n: 2 }),
      () => tasks.share('i1', ['@bob']),
      () => tasks.remove('i1'),
    ]) {
      expect((await rejection(call())).code).toBe('closed');
    }
    expect(() => tasks.watch()).toThrow(expect.objectContaining({ code: 'closed' }));
    expect((await rejection(client.collection('x', { type: 't' }))).code).toBe('closed');
    expect(fake.col.collection.create).not.toHaveBeenCalled();
    for (const method of ['get', 'list', 'query', 'update', 'share', 'remove', 'watch'] as const) {
      expect(fake.col.collection[method]).not.toHaveBeenCalled();
    }
    expect(fake.session.collection).toHaveBeenCalledTimes(1);
  });

  it('a watch that buffers past the cap stops and rejects with overflow', async () => {
    const { tasks } = await open();
    const events = tasks.watch()[Symbol.asyncIterator]();
    for (let i = 0; i <= MAX_BUFFERED_EVENTS; i++) {
      fake.col.watchers[0]!.onEvent({ type: 'updated', id: 'i1', owner: '@alice' });
    }
    expect(fake.col.stop).toHaveBeenCalledTimes(1);
    await expect(events.next()).rejects.toMatchObject({
      name: 'AtError',
      code: 'overflow',
      message: 'the subscription buffered more than 4096 events',
    });
    expect(await events.next()).toEqual({ done: true, value: undefined });
  });

  it('watch registers when it is called', async () => {
    const { tasks } = await open();
    tasks.watch();
    expect(fake.col.collection.watch).toHaveBeenCalledTimes(1);
  });
});
