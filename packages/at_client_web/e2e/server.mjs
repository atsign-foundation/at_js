// Serves dist/ at /dist/ and the e2e page at /, on 127.0.0.1.
// Also appends allow-listed run records to e2e/runs/<YYYY-MM-DD>.jsonl.
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { e2ePort } from './base-url.mjs';
import { isName } from './run-record.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = e2ePort();
// One server process is the only writer of a run file: writes are ordered within
// the process and there is no lock across processes, so servers running at the
// same time need separate E2E_RUNS_DIR values.
const runsDir = resolve(process.env.E2E_RUNS_DIR ?? join(root, 'e2e', 'runs'));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
};

const MAX_BODY = 64 * 1024;
const MAX_DAY_BYTES = 8 * 1024 * 1024;

const TEXT_RULE = 'must be a string of 1 to 64 letters, digits, _ : . or -';
const TEXT_FIELDS = ['runId', 'suite', 'step', 'code'];
const NUMBER_FIELDS = ['iteration', 'ms', 'startedAt', 'finishedAt', 'consoleErrors', 'wsEvents'];
const ARRAY_FIELDS = ['statuses', 'flags'];
const ALLOWED_FIELDS = new Set([...TEXT_FIELDS, ...NUMBER_FIELDS, ...ARRAY_FIELDS, 'ok']);

/** Answers [status] with a small JSON error body; [error] never repeats a submitted value or unlisted name. */
function refuse(response, status, error) {
  const body = JSON.stringify({ error });
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(body);
}

/** The real file a request path names, or undefined when it, or what it links to, is outside the served trees. */
function resolveFile(urlPath) {
  const path = normalize(urlPath);
  const file = path === '/' ? join(root, 'e2e/page/index.html')
    : path.startsWith('/dist/') ? join(root, path)
    : undefined;
  if (file === undefined || !existsSync(file) || !statSync(file).isFile()) return undefined;
  const real = realpathSync(file);
  const tree = realpathSync(join(root, path.startsWith('/dist/') ? 'dist' : 'e2e/page'));
  return real.startsWith(tree + sep) ? real : undefined;
}

/** Only a loopback Host (and, when present, a loopback Origin) may post runs. */
function isLoopbackRequest(request, listeningPort) {
  const host = request.headers.host;
  const origin = request.headers.origin;
  const hosts = new Set([`127.0.0.1:${listeningPort}`, `localhost:${listeningPort}`]);
  const origins = new Set([`http://127.0.0.1:${listeningPort}`, `http://localhost:${listeningPort}`]);
  return hosts.has(host) && (origin === undefined || origins.has(origin));
}

const TEXT_OK = (value) => isName(value);
const NUMBER_OK = (value) => typeof value === 'number' && Number.isFinite(value);
const ARRAY_OK = (value) => Array.isArray(value) && value.every((item) => isName(item));
const FIELD_CHECKS = [
  ...TEXT_FIELDS.map((key) => [key, TEXT_OK, TEXT_RULE]),
  ...NUMBER_FIELDS.map((key) => [key, NUMBER_OK, 'must be a finite number']),
  ...ARRAY_FIELDS.map((key) => [key, ARRAY_OK, `must be an array of strings; each item ${TEXT_RULE}`]),
  ['ok', (value) => typeof value === 'boolean', 'must be a boolean'],
];

/** The reason [record] is refused, or undefined when every present field has its allow-listed shape. */
function recordRefusal(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return 'record must be an object';
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_FIELDS.has(key)) {
      return `a field is not allowed; allowed fields are ${[...ALLOWED_FIELDS].join(', ')}`;
    }
  }
  for (const [key, ok, rule] of FIELD_CHECKS) {
    const value = record[key];
    if (value !== undefined && !ok(value)) return `${key}: ${rule}`;
  }
  return undefined;
}

/** Reads a request body, answering 413 as soon as it passes the cap. */
function readBody(request, response) {
  return new Promise((settle) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    request.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        refuse(response, 413, `body exceeds ${MAX_BODY} bytes`);
        settle(undefined);
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!tooLarge) settle(Buffer.concat(chunks));
    });
    request.on('error', () => {
      if (!tooLarge && !response.writableEnded) refuse(response, 400, 'request body could not be read');
      settle(undefined);
    });
  });
}

let writes = Promise.resolve();

/** Queues [task] after every earlier write; the daily size check and append share one order. */
function serialized(task) {
  const next = writes.then(task, task);
  writes = next.catch(() => undefined);
  return next;
}

async function handleRun(request, response, listeningPort) {
  if (!isLoopbackRequest(request, listeningPort)) {
    refuse(response, 403, 'the request is not from loopback: Host, and Origin when sent, must be 127.0.0.1 or localhost on this port');
    return;
  }
  const body = await readBody(request, response);
  if (body === undefined || response.writableEnded) return;

  let record;
  try {
    record = JSON.parse(body.toString('utf8'));
  } catch {
    refuse(response, 400, 'the body is not valid JSON');
    return;
  }
  const invalid = recordRefusal(record);
  if (invalid !== undefined) {
    refuse(response, 400, invalid);
    return;
  }
  const day = new Date().toISOString().slice(0, 10);
  const file = join(runsDir, `${day}.jsonl`);
  const line = `${JSON.stringify(record)}\n`;
  await serialized(async () => {
    try {
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size + Buffer.byteLength(line) > MAX_DAY_BYTES) {
        refuse(response, 429, `the daily run file would exceed ${MAX_DAY_BYTES} bytes`);
        return;
      }
      await mkdir(runsDir, { recursive: true });
      await appendFile(file, line);
    } catch {
      refuse(response, 500, 'the record could not be written');
      return;
    }
    response.writeHead(204).end();
  });
}

let listeningPort = port;

const server = createServer((request, response) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    refuse(response, 400, 'the request target is not a well-formed URL path');
    return;
  }
  if (request.method === 'POST' && urlPath === '/runs') {
    void handleRun(request, response, listeningPort);
    return;
  }
  const file = resolveFile(urlPath);
  if (file === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  const stream = createReadStream(file);
  stream.on('error', () => {
    // A failed read ends this response; the server keeps serving.
    response.end();
  });
  // pipe() leaves the source open when the client goes away first.
  response.on('close', () => stream.destroy());
  stream.pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  if (typeof address === 'object' && address !== null) listeningPort = address.port;
  console.log(`serving at http://127.0.0.1:${listeningPort}/`);
});
