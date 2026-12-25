/**
 * The real dart2js bridge in Chromium, keyless and off the network.
 *
 * The page is this package's own build (`dist/index.js` plus
 * `dist/dart/at_client.js`); the guard in `guard.ts` aborts disallowed requests
 * and fails a test that makes one or opens a refused WebSocket. No input here
 * reaches the dial: the bridge refuses `not json`, `[]` and `{"version":99}`
 * in its option checks, and the package refuses the rest before loading it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from './guard.js';
import { e2eBaseUrl, INSECURE_HOST } from './base-url.mjs';
import { BRIDGE_MANIFEST, resolveBundleSource, sha256Hex, stripSourceMapComment } from '../scripts/bridge-lib.mjs';

const baseUrl = new URL(e2eBaseUrl());
const insecureBase = `http://${INSECURE_HOST}:${baseUrl.port || (baseUrl.protocol === 'https:' ? 443 : 80)}`;
const bundlePath = '/dist/dart/at_client.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundleSha = sha256Hex(
  Buffer.from(
    stripSourceMapComment(
      readFileSync(resolveBundleSource({ root, env: process.env, exists: existsSync }), 'utf8'),
    ),
    'utf8',
  ),
);
const manifest = JSON.parse(readFileSync(join(root, '.bridge', BRIDGE_MANIFEST), 'utf8')) as {
  surface: { BridgeEntry: string[] };
};

/** What `AtClient.create` rejected with, as the page saw it. */
interface Rejection {
  isAtError: boolean;
  name?: string;
  code?: string;
  message?: string;
}

/** Opens the e2e page on loopback, where it is a secure context. */
async function openSecure(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).e2eReady === true);
}

/** Calls `AtClient.create([options])` in the page and reports its rejection. */
async function createFailure(
  page: import('@playwright/test').Page,
  options: unknown,
): Promise<Rejection> {
  return page.evaluate(async (opts) => {
    try {
      await (window as any).AtClient.create(opts);
      return { isAtError: false };
    } catch (error) {
      const failure = error as { name?: string; code?: string; message?: string };
      return {
        isAtError: error instanceof (window as any).AtError,
        name: failure.name,
        code: failure.code,
        message: failure.message,
      };
    }
  }, options);
}

/** The public throwaway `.atKeys` fixture as JSON text, with [field] removed when given. */
function fixtureText(field?: string): string {
  const doc = JSON.parse(
    readFileSync(join(root, 'test/fixtures/legacy.atKeys.json'), 'utf8'),
  ) as Record<string, unknown>;
  if (field !== undefined) delete doc[field];
  return JSON.stringify(doc);
}

/** A create that fails in the page, with the common options filled in. */
async function failedCreate(
  page: import('@playwright/test').Page,
  options: Record<string, unknown>,
): Promise<Rejection> {
  await openSecure(page);
  return createFailure(page, { atSign: '@alice', namespace: 'e2e', ...options });
}

/** Opens the non-secure page and checks it is a non-secure context. */
async function openInsecure(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(`${insecureBase}/`);
  await page.waitForFunction(() => (window as any).e2eReady === true);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
}

test('the network guard aborts and records a request its policy refuses', async ({ page, guard }) => {
  // A listener under a *.localhost name: Chromium resolves it to loopback itself, and the policy refuses it.
  let arrived = 0;
  const listener = createServer((_, response) => {
    arrived += 1;
    response.end();
  });
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  const target = `http://blocked.localhost:${(listener.address() as AddressInfo).port}/`;
  await openSecure(page);
  const rejected = await page.evaluate(async (url) => {
    try {
      await fetch(url, { mode: 'no-cors' }); // no CORS check, so a request that arrives resolves
      return false;
    } catch {
      return true;
    }
  }, target);
  listener.closeAllConnections();
  listener.close();
  expect(arrived).toBe(0);
  expect(rejected).toBe(true);
  expect(guard.blocked).toEqual([target]);
  // Drain, so the guard's own end-of-test emptiness check still holds.
  guard.drain();
});

test('a blocked request fails through the guard assertion', async ({ page }) => {
  await openSecure(page);
  await page.evaluate(async () => {
    try {
      await fetch('http://blocked.localhost:9/');
    } catch {
      // the guard aborts the request
    }
  });
  test.fail(); // only the guard's teardown may fail this test
});

test('a refused WebSocket fails through the guard assertion', async ({ page }) => {
  await openSecure(page);
  await page.evaluate(() => new Promise<void>((done) => {
    const socket = new WebSocket('ws://127.0.0.1:9/ws');
    socket.onerror = () => done();
    socket.onclose = () => done();
  }));
  test.fail(); // only the guard's teardown may fail this test
});

test('the real bridge bundle loads and installs its global', async ({ page }) => {
  const served = page.waitForResponse(
    (response) => new URL(response.url()).pathname === bundlePath,
  );
  const failure = await failedCreate(page, { keys: 'not json' });
  expect(failure.code).toBe('bad_key');
  const response = await served;
  expect(response.status()).toBe(200);
  expect(sha256Hex(await response.body())).toBe(bundleSha);
  expect(await page.evaluate(() => typeof (window as any).__atsignAtClientWeb?.create)).toBe(
    'function',
  );
});

test('the bridge entry surface equals the manifest', async ({ page }) => {
  // Any bridge-rejected create loads the real bundle and installs its global.
  await failedCreate(page, { keys: 'not json' });
  const expected = manifest.surface.BridgeEntry;
  const enumerated = await page.evaluate(() => {
    const bridge = (window as any).__atsignAtClientWeb;
    const names: string[] = Object.keys(bridge ?? {});
    return { names, functions: names.filter((name) => typeof bridge[name] === 'function') };
  });
  if (enumerated.names.length > 0) {
    test.info().annotations.push({
      type: 'surface',
      description: `enumerated ${enumerated.names.join(', ')}`,
    });
    expect([...enumerated.functions].sort()).toEqual([...expected].sort());
  } else {
    // dart2js wrappers may not enumerate: fall back to checking each member.
    test.info().annotations.push({ type: 'surface', description: 'enumeration opaque; per-member' });
    const types = await page.evaluate(
      (names) => names.map((name) => typeof (window as any).__atsignAtClientWeb?.[name]),
      expected,
    );
    expect(types.every((type) => type === 'function')).toBe(true);
  }
});

test('keys that are not JSON reject bad_key', async ({ page }) => {
  const failure = await failedCreate(page, { keys: 'not json' });
  expect(failure.isAtError).toBe(true);
  expect(failure.code).toBe('bad_key');
  expect(failure.message).toContain('keys is not valid JSON');
});

test('a keys document the parser refuses rejects bad_key', async ({ page }) => {
  const failure = await failedCreate(page, { keys: '{"version":99}' });
  expect(failure.code).toBe('bad_key');
  expect(failure.message).toContain('keys is not a usable .atKeys document');
});

test('keys JSON that is not an object rejects bad_key', async ({ page }) => {
  const failure = await failedCreate(page, { keys: '[]' });
  expect(failure.code).toBe('bad_key');
  expect(failure.message).toContain('keys is not a usable .atKeys document');
});

test('an atSign with two @ rejects invalid_argument naming atSign', async ({ page }) => {
  const failure = await failedCreate(page, { atSign: '@a@b', keys: '{"version":99}' });
  expect(failure.code).toBe('invalid_argument');
  expect(failure.message).toContain('atSign must be a valid atSign');
});

test('a bare atSign is refused before the bundle loads', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  const failure = await failedCreate(page, { atSign: 'alice', keys: '{"version":99}' });
  expect(failure.code).toBe('invalid_argument');
  expect(failure.message).toContain('AtClientOptions.atSign');
  expect(requests.filter((url) => new URL(url).pathname === bundlePath)).toEqual([]);
});

test('a dotted namespace rejects invalid_argument naming namespace', async ({ page }) => {
  const failure = await failedCreate(page, { namespace: 'a.b', keys: '{"version":99}' });
  expect(failure.code).toBe('invalid_argument');
  expect(failure.message).toContain('namespace must be a non-empty namespace segment');
});

test('a bad rootDomain rejects invalid_argument naming rootDomain', async ({ page }) => {
  const failure = await failedCreate(page, { rootDomain: 'bad host!', keys: '{"version":99}' });
  expect(failure.code).toBe('invalid_argument');
  expect(failure.message).toContain('rootDomain must be host or host:port');
});

test('passkey sign-in options are refused before the bundle loads', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  const failure = await failedCreate(page, { passkey: true, rpId: 'example.test', rpName: 'x' });
  expect(failure.code).toBe('invalid_argument');
  expect(failure.message).toContain('passkey sign-in is not supported in v1');
  expect(requests.filter((url) => new URL(url).pathname === bundlePath)).toEqual([]);
});

test('the bridge checks keys JSON shape, then atSign, namespace and the keys document in that order', async ({
  page,
}) => {
  const shape = await failedCreate(page, { atSign: '@a@b', namespace: 'a.b', keys: 'not json' });
  expect(shape.code).toBe('bad_key');
  expect(shape.message).toContain('keys is not valid JSON');
  const atSign = await failedCreate(page, { atSign: '@a@b', namespace: 'a.b', keys: '{"version":99}' });
  expect(atSign.code).toBe('invalid_argument');
  expect(atSign.message).toContain('atSign must be a valid atSign');
  const namespace = await failedCreate(page, { namespace: 'a.b', keys: '{"version":99}' });
  expect(namespace.code).toBe('invalid_argument');
  expect(namespace.message).toContain('namespace must be a non-empty namespace segment');
});

test('create on a non-secure page rejects with unsupported', async ({ page }) => {
  await openInsecure(page);
  const failure = await page.evaluate(async () => {
    try {
      await (window as any).AtClient.create({ atSign: '@alice', namespace: 'e2e', keys: '{}' });
      return null;
    } catch (error) {
      const e = error as { name: string; code: string };
      return { isAtError: error instanceof (window as any).AtError, name: e.name, code: e.code };
    }
  });
  expect(failure).toEqual({ isAtError: true, name: 'AtError', code: 'unsupported' });
});

test('the bridge itself refuses a non-secure page with unsupported', async ({ page }) => {
  await openInsecure(page);
  const outcome = await page.evaluate(async (src) => {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('the bridge bundle did not load'));
      document.head.appendChild(script);
    });
    const bridge = (window as any).__atsignAtClientWeb;
    if (bridge === undefined || typeof bridge.create !== 'function') {
      return { installed: false, rejected: false, code: null, message: null };
    }
    try {
      await bridge.create({ atSign: '@alice', namespace: 'e2e', keys: 'not json' });
      return { installed: true, rejected: false, code: null, message: null };
    } catch (error) {
      const e = error as { code?: unknown; message?: unknown };
      return {
        installed: true,
        rejected: true,
        code: typeof e?.code === 'string' ? e.code : null,
        message: typeof e?.message === 'string' ? e.message : String(error),
      };
    }
  }, bundlePath);
  expect(outcome.installed).toBe(true);
  expect(outcome.rejected).toBe(true);
  expect(outcome.code).toBe('unsupported');
  expect(String(outcome.message)).toContain('a secure context (HTTPS) is required');
});

test('AtClient exposes no passkey entry points', async ({ page }) => {
  // Load the real bundle first: this create is refused inside the bridge.
  await failedCreate(page, { keys: 'not json' });
  expect(await page.evaluate(() => typeof (window as any).__atsignAtClientWeb?.create)).toBe(
    'function',
  );
  const surface = await page.evaluate(() => {
    const client = (window as any).AtClient;
    return {
      create: typeof client.create,
      passkey: ['onboard', 'enroll', 'prfSupported'].filter((name) => name in client),
    };
  });
  expect(surface).toEqual({ create: 'function', passkey: [] });
});

const missingKeyCases = [
  { field: 'aesPkamPublicKey', message: 'the keys cannot be used' },
  { field: 'aesPkamPrivateKey', message: 'keys hold no usable credential' },
];

for (const { field, message } of missingKeyCases) {
  test(`a keys document missing ${field} rejects bad_key and sends no request`, async ({ page, guard }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const failure = await failedCreate(page, { keys: fixtureText(field) });
    expect(failure.isAtError).toBe(true);
    expect(failure.code).toBe('bad_key');
    expect(failure.message).toContain(message);
    expect(requests.filter((url) => new URL(url).origin !== new URL(page.url()).origin)).toEqual([]);
    expect(guard.blocked).toEqual([]);
    expect(guard.sockets).toEqual([]);

    // Control: the same fixture with no field removed passes the key check and
    // reaches the root server, which the guard records and blocks.
    const intact = await failedCreate(page, { keys: fixtureText() });
    expect(intact.code).toBe('offline');
    expect(guard.blocked).toContain('https://root.atsign.org:64/@alice');
    guard.drain();
  });
}

test('a passphrase-protected keys document rejects bad_key and sends no request', async ({ page, guard }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  // The SDK's passphrase envelope: ciphertext and its parameters, no key fields.
  const envelope = {
    v: 1,
    content: Buffer.alloc(64, 1).toString('base64'),
    iv: Buffer.alloc(16, 2).toString('base64'),
    hashingAlgoType: 'argon2id',
    salt: Buffer.alloc(16, 3).toString('base64'),
  };
  const failure = await failedCreate(page, { keys: JSON.stringify(envelope) });
  expect(failure.isAtError).toBe(true);
  expect(failure.code).toBe('bad_key');
  expect(requests.filter((url) => new URL(url).origin !== new URL(page.url()).origin)).toEqual([]);
  expect(guard.blocked).toEqual([]);
  expect(guard.sockets).toEqual([]);
});
