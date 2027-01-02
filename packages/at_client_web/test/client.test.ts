import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AtClient,
  type NotifyKey,
} from '../src/index.js';
import { setBridgeLoader, type Bridge, type BridgeOptions, type BridgeSession } from '../src/loader.js';
import { rejection } from './rejection.js';

function fakeSession() {
  const statusListeners: Array<(status: string) => void> = [];
  const stopStatus = vi.fn();
  const session = {
    notify: vi.fn(async () => true),
    status: vi.fn(() => 'connecting'),
    onStatus: vi.fn((listener: (status: string) => void) => {
      statusListeners.push(listener);
      return stopStatus;
    }),
    otp: vi.fn(async () => '123456'),
    pendingEnrollments: vi.fn(async () => []),
    approve: vi.fn(async () => null),
    deny: vi.fn(async () => null),
    close: vi.fn(async () => null),
  };
  return {
    session,
    statusListeners,
    stopStatus,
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

  it('has no retry', async () => {
    const client = await AtClient.create(opts);
    expect('retry' in client).toBe(false);
  });
});
