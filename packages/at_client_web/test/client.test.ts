import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AtClient,
  AtError,
} from '../src/index.js';
import { setBridgeLoader, type Bridge, type BridgeOptions, type BridgeSession } from '../src/loader.js';

function fakeSession() {
  const statusListeners: Array<(status: string) => void> = [];
  const stopStatus = vi.fn();
  const session = {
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

async function rejection(promise: Promise<unknown>): Promise<AtError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AtError);
    return e as AtError;
  }
  throw new Error('expected a rejection');
}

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

  it('create passes a dotted or mixed-case atSign to the bridge unchanged', async () => {
    await AtClient.create({ ...opts, atSign: '@Bob.Smith' });
    expect(bridge.create.mock.calls.at(-1)![0].atSign).toBe('@Bob.Smith');
  });

  it('has no retry', async () => {
    const client = await AtClient.create(opts);
    expect('retry' in client).toBe(false);
  });
});
