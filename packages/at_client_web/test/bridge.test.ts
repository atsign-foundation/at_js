import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '../scripts/bridge-lib.mjs';

const tag = 'at_client_web-bridge-0.1.0';
const bundle = 'bridge bundle\n';
const manifest = '{\n  "schemaVersion": 1\n}\n';
const BUNDLE = 'at_client_web.js';
const MANIFEST = 'bridge-manifest.json';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A package root pinning `bundle` and `manifest`, with both left in `.bridge/` as an earlier fetch would. */
function root(sha256 = sha256Hex(Buffer.from(bundle))): string {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-'));
  dirs.push(dir);
  const manifestSha256 = sha256Hex(Buffer.from(manifest));
  writeFileSync(join(dir, 'bridge.ref'), JSON.stringify({ tag, sha256, manifestSha256 }));
  mkdirSync(join(dir, '.bridge'));
  for (const name of [BUNDLE, MANIFEST]) writeFileSync(join(dir, '.bridge', name), `existing ${name}`);
  return dir;
}

type CommandResult = { status: number | null; stdout?: string };
type CommandRunner = (command: string, args: string[]) => CommandResult;

/** A gh that can attest; its downloads write `released` for the manifest and `bundle` otherwise. */
function gh(calls: string[][], released = manifest, fails?: (args: string[]) => boolean): CommandRunner {
  return (_command, args) => {
    calls.push(args);
    if (args[0] === '--version') return { status: 0, stdout: 'gh version 2.68.0\n' };
    if (args[2] === '--help') return { status: 0, stdout: '--source-ref --deny-self-hosted-runners' };
    if (args[0] === 'release') {
      const asset = args[args.indexOf('-p') + 1] as string;
      writeFileSync(join(args[args.indexOf('-D') + 1] as string, asset), asset === MANIFEST ? released : bundle);
    }
    return { status: fails?.(args) ? 42 : 0 };
  };
}

async function loadFetchBridge(): Promise<(options: { run: CommandRunner; root: string }) => string> {
  const moduleUrl = new URL('../scripts/fetch-bridge.mjs', import.meta.url).href;
  const module = await import(moduleUrl);
  return module.fetchBridge as (options: { run: CommandRunner; root: string }) => string;
}

describe('fetchBridge', () => {
  it('fetch-bridge places both files once each passes its checksum and attestation', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    const calls: string[][] = [];

    expect(fetchBridge({ run: gh(calls), root: dir })).toBe(join(dir, '.bridge', BUNDLE));

    expect(readdirSync(join(dir, '.bridge')).sort()).toEqual([BUNDLE, MANIFEST]);
    expect(readFileSync(join(dir, '.bridge', BUNDLE), 'utf8')).toBe(bundle);
    expect(readFileSync(join(dir, '.bridge', MANIFEST), 'utf8')).toBe(manifest);
    const attested = calls.filter((args) => args[0] === 'attestation' && args[2] !== '--help');
    expect(attested.map((args) => basename(args[2] as string))).toEqual([BUNDLE, MANIFEST]);
  });

  it('fetch-bridge rejects a bundle whose sha256 differs from bridge.ref before attesting it', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root(sha256Hex(Buffer.from('other')));
    const calls: string[][] = [];

    expect(() => fetchBridge({ run: gh(calls), root: dir })).toThrow(/^checksum mismatch for at_client_web\.js: /);

    expect(calls.some((args) => args[0] === 'attestation' && args[2] !== '--help')).toBe(false);
    expect(readdirSync(join(dir, '.bridge'))).toEqual([]);
  });

  it('fetch-bridge refuses a release manifest whose sha256 differs from bridge.ref', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();

    expect(() => fetchBridge({ run: gh([], '{"schemaVersion": 2}\n'), root: dir })).toThrow(
      /^checksum mismatch for bridge-manifest\.json: /,
    );

    expect(readdirSync(join(dir, '.bridge'))).toEqual([]);
  });

  it('fetch-bridge places neither file when an attestation fails', async () => {
    const fetchBridge = await loadFetchBridge();
    for (const asset of [BUNDLE, MANIFEST]) {
      const dir = root();
      const fails = (args: string[]) => args[0] === 'attestation' && String(args[2]).endsWith(asset);
      const calls: string[][] = [];

      expect(() => fetchBridge({ run: gh(calls, manifest, fails), root: dir }), asset).toThrow(/^gh attestation verify /);

      // The last call is the one that failed; what it demanded of gh is spelled out here, not imported.
      const attest = calls.at(-1)!.join(' ');
      expect(attest).toContain(
        ' --signer-workflow atsign-foundation/at_client_sdk/.github/workflows/at_client_web_bridge_release.yaml ',
      );
      expect(attest).toContain(' --source-ref refs/heads/trunk ');
      expect(`${attest} `).toContain(' --deny-self-hosted-runners ');

      expect(readdirSync(join(dir, '.bridge')), asset).toEqual([]);
    }
  });

  it('fetch-bridge keeps both files when it refuses gh', async () => {
    const fetchBridge = await loadFetchBridge();
    const calls: string[][] = [];
    const able = gh(calls);
    const refused: [CommandRunner, RegExp][] = [
      [(c, args) => (args[2] === '--help' ? { status: 0, stdout: '--source-ref' } : able(c, args)), / is missing --deny-/],
      [(_command, args) => (calls.push(args), { status: null }), /^cannot run gh: /],
    ];
    for (const [run, message] of refused) {
      const dir = root();

      expect(() => fetchBridge({ run, root: dir })).toThrow(message);

      expect(calls.some((args) => args[0] === 'release')).toBe(false);
      for (const name of [BUNDLE, MANIFEST]) {
        expect(readFileSync(join(dir, '.bridge', name), 'utf8')).toBe(`existing ${name}`);
      }
    }
  });
});

describe('copy-bundle script', () => {
  const scriptsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

  /** Runs a copy of the script in `dir`; `local` sets AT_CLIENT_WEB_BUNDLE, which is otherwise unset. */
  function copyBundle(dir: string, local?: string) {
    mkdirSync(join(dir, 'scripts'));
    for (const name of ['copy-bundle.mjs', 'bridge-lib.mjs']) {
      copyFileSync(join(scriptsDir, name), join(dir, 'scripts', name));
    }
    const env = { ...process.env };
    delete env.AT_CLIENT_WEB_BUNDLE;
    if (local !== undefined) env.AT_CLIENT_WEB_BUNDLE = local;
    return spawnSync(process.execPath, [join(dir, 'scripts', 'copy-bundle.mjs')], { cwd: dir, env, encoding: 'utf8' });
  }

  const built = (dir: string) => join(dir, 'dist', 'dart', 'at_client.js');

  it('copy-bundle copies the pinned bundle without its source map comment', () => {
    // As released: a blank line precedes the comment, and stays.
    const released = `${bundle}\n//# sourceMappingURL=at_client_web.js.map\n`;
    const dir = root(sha256Hex(Buffer.from(released)));
    writeFileSync(join(dir, '.bridge', BUNDLE), released);

    const result = copyBundle(dir);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(readFileSync(built(dir), 'utf8')).toBe(`${bundle}\n`);
  });

  it('copy-bundle copies the AT_CLIENT_WEB_BUNDLE bundle and warns that its checksum is not checked', () => {
    const dir = root();
    const local = join(dir, 'local.js');
    writeFileSync(local, 'local bundle\n');

    const result = copyBundle(dir, local);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain(`warning: the checksum of ${local} (AT_CLIENT_WEB_BUNDLE) is not checked`);
    expect(readFileSync(built(dir), 'utf8')).toBe('local bundle\n');
  });

  it('copy-bundle rejects a fetched bundle whose sha256 differs from bridge.ref', () => {
    const dir = root();

    // The seeded bundle is not the pinned one.
    const result = copyBundle(dir);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/checksum mismatch for at_client_web\.js: .*; run `npm run ci:prepare`/);
    expect(existsSync(join(dir, '.bridge', BUNDLE))).toBe(false);
    expect(existsSync(built(dir))).toBe(false);
  });
});
