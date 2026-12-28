/**
 * The e2e server's run-record endpoint.
 * Each test spawns `e2e/server.mjs` on a free loopback port with a throwaway
 * runs directory; node:http rather than fetch controls the `Host` header.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface RunningServer {
  port: number;
  runs: string;
  child: ChildProcess;
}

let running: RunningServer | undefined;

/** Starts the server on port 0, reads the printed port and waits for its listen line. */
async function start(): Promise<RunningServer> {
  const runs = mkdtempSync(join(tmpdir(), 'runs-'));
  const child = spawn(process.execPath, [join(PKG, 'e2e', 'server.mjs')], {
    env: { ...process.env, E2E_PORT: '0', E2E_RUNS_DIR: runs },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const server: RunningServer = (running = { port: 0, runs, child });
  server.port = await new Promise<number>((ready, reject) => {
    let output = '', errors = '';
    const timer = setTimeout(() => reject(new Error('server did not start')), 10_000);
    child.stderr?.on('data', (chunk: Buffer) => { errors += chunk.toString('utf8'); });
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      const match = /serving at http:\/\/127\.0\.0\.1:(\d+)\//.exec(output);
      if (match) {
        clearTimeout(timer);
        ready(Number(match[1]));
      }
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with ${String(code)}: ${errors}`));
    });
  });
  return server;
}

interface PostOptions {
  body?: string | Buffer;
  headers?: Record<string, string>;
}

/** Sends a request to [path], returning the status and response text. */
function request(
  server: RunningServer,
  path: string,
  options: PostOptions & { method?: string } = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: server.port,
        path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end(options.body ?? '');
  });
}

/** POSTs JSON to /runs. */
const post = (server: RunningServer, options: PostOptions = {}) => request(server, '/runs', {
  ...options,
  method: 'POST',
  headers: { 'content-type': 'application/json', ...options.headers },
});

/** GETs [path] from the server. */
const get = (server: RunningServer, path: string) => request(server, path);

/** Asserts a JSON refusal: [status], an error matching [error], and none of [absent] in the body. */
function expectRefusal(
  response: { status: number; body: string }, status: number, error: string | RegExp, ...absent: string[]
): void {
  expect(response.status).toBe(status);
  const message = (JSON.parse(response.body) as { error: unknown }).error;
  expect(typeof message).toBe('string');
  if (typeof error === 'string') expect(message).toBe(error);
  else expect(message).toMatch(error);
  for (const text of absent) expect(response.body).not.toContain(text);
}

/** Every file under the runs directory, or none when it was never created. */
function runFiles(server: RunningServer): string[] {
  try {
    return readdirSync(server.runs);
  } catch {
    return [];
  }
}

afterEach(() => {
  if (running !== undefined) {
    running.child.kill('SIGKILL');
    rmSync(running.runs, { recursive: true, force: true });
    running = undefined;
  }
});

describe('POST /runs', () => {
  it('POST /runs allows only a loopback Host and Origin', async () => {
    const server = await start();

    const badHost = await post(server, { headers: { host: 'evil.test' } });
    expectRefusal(badHost, 403, /^the request is not from loopback: Host, and Origin when sent, must be 127\.0\.0\.1 or localhost on this port$/, 'evil.test');

    const badOrigin = await post(server, { headers: { origin: 'http://evil.test' } });
    expectRefusal(badOrigin, 403, /^the request is not from loopback: Host, and Origin when sent, must be 127\.0\.0\.1 or localhost on this port$/, 'evil.test');
    expect(runFiles(server)).toEqual([]);

    for (const [host, origin] of [[`localhost:${server.port}`, `http://localhost:${server.port}`], [`127.0.0.1:${server.port}`, `http://127.0.0.1:${server.port}`]] as Array<[string, string]>) {
      expect((await post(server, { headers: { host, origin }, body: '{}' })).status).toBe(204);
    }
    expect(runFiles(server)).toHaveLength(1);
  });

  it('POST /runs answers 400 for a body that is not JSON', async () => {
    const server = await start();
    const response = await post(server, { body: 'not-json-secret' });
    expectRefusal(response, 400, 'the body is not valid JSON', 'not-json-secret');
    expect(runFiles(server)).toEqual([]);
  });

  it('POST /runs refuses an over-long string', async () => {
    const server = await start();
    const value = `secret-value-${'x'.repeat(65)}`;
    const response = await post(server, { body: JSON.stringify({ runId: value }) });
    expectRefusal(response, 400, /runId: must be a string of 1 to 64/, value);
    expect(runFiles(server)).toEqual([]);
  });

  it('POST /runs refuses a record or field of the wrong type', async () => {
    const server = await start();
    const infinite = await post(server, { body: '{"ms":1e999}' });
    expectRefusal(infinite, 400, 'ms: must be a finite number', '1e999');
    const cases: Array<[unknown, RegExp]> = [
      [null, /^record must be an object$/],
      [[], /^record must be an object$/],
      [{ ms: '12' }, /^ms: must be a finite number$/],
      [{ code: 12 }, /^code: must be a string of 1 to 64/],
      [{ statuses: 'ok' }, /^statuses: must be an array/],
      [{ statuses: [1] }, /^statuses: must be an array of strings; each item/],
      [{ flags: ['has space'] }, /^flags: must be an array of strings; each item/],
      [{ ok: 'yes' }, /^ok: must be a boolean$/],
    ];
    for (const [record, reason] of cases) {
      const response = await post(server, { body: JSON.stringify(record) });
      expectRefusal(response, 400, reason, 'has space', 'yes');
    }
    expect(runFiles(server)).toEqual([]);
  });

  it('the server listens on 127.0.0.1 only', async () => {
    const server = await start();
    const refused = await new Promise<boolean>((done) => {
      const socket = netConnect({ host: '127.0.0.2', port: server.port });
      socket.once('connect', () => { socket.destroy(); done(false); });
      socket.once('error', () => done(true));
    }); expect(refused).toBe(true);
  });

  it('serves the page at / and files under /dist/ only', async () => {
    const server = await start();
    expect((await get(server, '/')).status).toBe(200);
    for (const path of ['/package.json', '/src/index.ts', '/README.md', '/dist/dart', '/dist/../package.json', '/%2e%2e/package.json']) {
      const response = await get(server, path);
      expect(response.status, path).toBe(404);
      expect(response.body, path).toBe('');
    }
  });

  it('serves no file through a symlink that leaves dist/', async () => {
    mkdirSync(join(PKG, 'dist'), { recursive: true });
    const dir = mkdtempSync(join(PKG, 'dist', 'link-'));
    try {
      writeFileSync(join(dir, 'inside.json'), '{}');
      symlinkSync(join(PKG, 'package.json'), join(dir, 'outside.json'));
      const server = await start();
      expect((await get(server, `/dist/${basename(dir)}/inside.json`)).status).toBe(200);
      const escaped = await get(server, `/dist/${basename(dir)}/outside.json`);
      expect(escaped.status).toBe(404);
      expect(escaped.body).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('POST /runs refuses a field outside the allow-list and appends an allowed record as one JSONL line', async () => {
    const server = await start();

    const unknownField = await post(server, { body: JSON.stringify({ runId: 'r1', extra: 1 }) });
    expect(unknownField.status).toBe(400);
    const reason = (JSON.parse(unknownField.body) as { error: string }).error;
    expect(reason).toContain('a field is not allowed; allowed fields are');
    expect(reason).toContain('runId');
    expect(unknownField.body).not.toContain('extra');

    const freeText = await post(server, {
      body: JSON.stringify({ runId: 'r1', code: 'has spaces and a secret' }),
    });
    expectRefusal(freeText, 400, /code: must be a string of 1 to 64/, 'has spaces and a secret');
    expect(runFiles(server)).toEqual([]);

    const first = await post(server, {
      body: JSON.stringify({
        runId: 'run-1',
        suite: 'bridge',
        ok: true,
        ms: 12,
        statuses: ['ok'],
        flags: [],
        consoleErrors: 0,
        wsEvents: 1,
      }),
    });
    expect(first.status).toBe(204);

    const second = await post(server, {
      body: JSON.stringify({ runId: 'run-2', step: 'notify', code: 'bad_key', iteration: 2 }),
    });
    expect(second.status).toBe(204);

    const files = runFiles(server);
    expect(files).toHaveLength(1);
    const name = files[0];
    expect(name).toMatch(/^\d{4}-\d{2}-\d{2}\.jsonl$/);
    const lines = readFileSync(join(server.runs, name as string), 'utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
  });
});
