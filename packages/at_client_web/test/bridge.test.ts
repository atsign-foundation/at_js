import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BRIDGE_REPO,
  BRIDGE_SIGNER_WORKFLOW,
  BRIDGE_SOURCE_REF,
  BRIDGE_TAG_PATTERN,
  attestationArgs,
  parseBridgeRef,
  resolveBundleSource,
  sha256Hex,
  verifiedBundleSource,
  verifyDownload,
} from '../scripts/bridge-lib.mjs';

const tag = 'at_client_web-bridge-0.1.0';
const sha = 'a'.repeat(64);
const dirs: string[] = [];

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('parseBridgeRef', () => {
  it('accepts a well-formed tag and checksum', () => {
    expect(parseBridgeRef(JSON.stringify({ tag, sha256: sha }))).toEqual({ tag, sha256: sha });
  });

  it('fails with a clear message while the pin is unset', () => {
    expect(() => parseBridgeRef(JSON.stringify({ tag: 'unset', sha256: 'unset' }))).toThrow(/not set/);
  });

  it.each([
    ['a tag without the prefix', { tag: 'v1', sha256: sha }],
    ['a tag with trailing text', { tag: `${tag}x`, sha256: sha }],
    ['a checksum that is too short', { tag, sha256: 'a'.repeat(63) }],
    ['a checksum that is not hex', { tag, sha256: 'g'.repeat(64) }],
    ['a missing checksum', { tag }],
    ['a non-string tag', { tag: 1, sha256: sha }],
  ])('rejects %s', (_name, ref) => {
    expect(() => parseBridgeRef(JSON.stringify(ref))).toThrow(/bridge\.ref/);
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseBridgeRef('nope')).toThrow(/bridge\.ref/);
  });

  it('parseBridgeRef accepts a version tag and rejects a sha tag', () => {
    for (const version of ['0.1.0', '1.2.3-rc.1']) {
      const accepted = `at_client_web-bridge-${version}`;
      expect(parseBridgeRef(JSON.stringify({ tag: accepted, sha256: sha }))).toEqual({ tag: accepted, sha256: sha });
    }
    for (const rejected of [
      'at_client_web-bridge-0123456789ab',
      'at_client_web-bridge-0.1',
      'at_client_web-bridge-v0.1.0',
      'at_client_web-bridge-0.1.0+1',
      'at_client_web-bridge-01.2.3',
      'at_client_web-bridge-0.1.0x ',
      'AT_CLIENT_WEB-bridge-0.1.0',
      'at_client_web-bridge-wasm-0.1.0',
    ]) {
      expect(() => parseBridgeRef(JSON.stringify({ tag: rejected, sha256: sha })), rejected).toThrow(
        /at_client_web-bridge-<version>/,
      );
    }
  });
});

// The same pattern is written three times (JS, jq and bash in the bump workflow):
// one accept/reject table is run against every copy.
describe('bridge tag patterns', () => {
  const workflow = readFileSync(
    new URL('../../../.github/workflows/at_client_web_bridge_bump.yaml', import.meta.url),
    'utf8',
  );
  const jqPatterns = [...workflow.matchAll(/test\("(\^at_client_web-bridge-[^"]*\$)"\)/g)].map((m) => m[1]);
  const bashPatterns = [...workflow.matchAll(/=~ (\^at_client_web-bridge-\S*\$) \]\]/g)].map((m) => m[1]);
  const accepted = [
    'at_client_web-bridge-0.1.0',
    'at_client_web-bridge-10.20.30',
    'at_client_web-bridge-1.2.3-rc.1',
    'at_client_web-bridge-1.0.0-0',
  ];
  const rejected = [
    'at_client_web-bridge-0123456789ab',
    'at_client_web-bridge-553e876f7cf1',
    'at_client_web-bridge-0.1',
    'at_client_web-bridge-v0.1.0',
    'at_client_web-bridge-0.1.0+1',
    'at_client_web-bridge-01.2.3',
    'at_client_web-bridge-0.1.0x ',
    'at_client_web-bridge-0.1.0-',
    'at_client_web-bridge-1.0.0-.rc',
    'AT_CLIENT_WEB-bridge-0.1.0',
    'at_client_web-bridge-wasm-0.1.0',
    'x-at_client_web-bridge-0.1.0',
  ];
  const run = (cmd: string, args: string[]) => {
    try {
      execFileSync(cmd, args, { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  const copies: Record<string, (tag: string) => boolean> = {
    mjs: (t) => BRIDGE_TAG_PATTERN.test(t),
    jq: (t) => run('jq', ['-n', '-e', '--arg', 't', t, `$t | test("${jqPatterns[0] ?? ''}")`]),
    bash: (t) => run('bash', ['-c', 're=$1; [[ $2 =~ $re ]]', '_', bashPatterns[0] ?? '', t]),
  };

  it('the mjs, jq and bash tag patterns accept and reject the same tags', () => {
    expect(jqPatterns).toHaveLength(1);
    expect(bashPatterns).toHaveLength(1);
    for (const [name, matches] of Object.entries(copies)) {
      for (const t of accepted) expect(matches(t), `${name} accepts ${JSON.stringify(t)}`).toBe(true);
      for (const t of rejected) expect(matches(t), `${name} rejects ${JSON.stringify(t)}`).toBe(false);
    }
  });
});

describe('verifyDownload', () => {
  it('keeps a file whose checksum matches', () => {
    const file = join(tmp(), 'at_client_web.js');
    writeFileSync(file, 'bundle');
    verifyDownload(file, sha256Hex(Buffer.from('bundle')));
    expect(existsSync(file)).toBe(true);
  });

  it('rejects a mismatch and deletes the file', () => {
    const file = join(tmp(), 'at_client_web.js');
    writeFileSync(file, 'tampered');
    expect(() => verifyDownload(file, sha256Hex(Buffer.from('bundle')))).toThrow(/checksum mismatch/);
    expect(existsSync(file)).toBe(false);
  });
});

describe('resolveBundleSource', () => {
  const root = '/pkg';

  it('prefers AT_CLIENT_WEB_BUNDLE when set', () => {
    expect(resolveBundleSource({ root, env: { AT_CLIENT_WEB_BUNDLE: '/x/b.js' }, exists: () => true })).toBe('/x/b.js');
  });

  it('falls back to the fetched bridge', () => {
    expect(resolveBundleSource({ root, env: {}, exists: () => true })).toBe('/pkg/.bridge/at_client_web.js');
  });

  it('ignores an empty AT_CLIENT_WEB_BUNDLE', () => {
    expect(resolveBundleSource({ root, env: { AT_CLIENT_WEB_BUNDLE: '' }, exists: () => true })).toBe(
      '/pkg/.bridge/at_client_web.js',
    );
  });

  it('points at ci:prepare when nothing is there', () => {
    expect(() => resolveBundleSource({ root, env: {}, exists: () => false })).toThrow(/npm run ci:prepare/);
  });

  it('names the override when it points at a missing file', () => {
    expect(() =>
      resolveBundleSource({ root, env: { AT_CLIENT_WEB_BUNDLE: '/x/b.js' }, exists: () => false }),
    ).toThrow(/AT_CLIENT_WEB_BUNDLE.*\/x\/b\.js/);
  });
});

describe('verifiedBundleSource', () => {
  function pkg(bundle: string, pinned: string): string {
    const root = tmp();
    mkdirSync(join(root, '.bridge'));
    writeFileSync(join(root, '.bridge', 'at_client_web.js'), bundle);
    writeFileSync(join(root, 'bridge.ref'), JSON.stringify({ tag, sha256: sha256Hex(Buffer.from(pinned)) }));
    return root;
  }

  it('copy-bundle accepts a fetched bundle whose sha256 matches bridge.ref', () => {
    const root = pkg('bundle', 'bundle');
    expect(verifiedBundleSource({ root, env: {}, exists: existsSync })).toBe(join(root, '.bridge', 'at_client_web.js'));
  });

  it('copy-bundle rejects a fetched bundle whose sha256 differs from bridge.ref', () => {
    const root = pkg('tampered', 'bundle');
    expect(() => verifiedBundleSource({ root, env: {}, exists: existsSync })).toThrow(/checksum mismatch/);
    expect(existsSync(join(root, '.bridge', 'at_client_web.js'))).toBe(false);
  });

  it('copy-bundle skips the checksum when AT_CLIENT_WEB_BUNDLE is set', () => {
    const root = pkg('bundle', 'bundle');
    const override = join(root, 'local.js');
    writeFileSync(override, 'anything');
    expect(verifiedBundleSource({ root, env: { AT_CLIENT_WEB_BUNDLE: override }, exists: existsSync })).toBe(override);
    expect(existsSync(override)).toBe(true);
  });
});

describe('copy-bundle script', () => {
  const scriptsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

  function pkg(bundle: string, pinned: string): string {
    const root = tmp();
    mkdirSync(join(root, 'scripts'));
    for (const name of ['copy-bundle.mjs', 'bridge-lib.mjs']) {
      copyFileSync(join(scriptsDir, name), join(root, 'scripts', name));
    }
    mkdirSync(join(root, '.bridge'));
    writeFileSync(join(root, '.bridge', 'at_client_web.js'), bundle);
    writeFileSync(join(root, 'bridge.ref'), JSON.stringify({ tag, sha256: sha256Hex(Buffer.from(pinned)) }));
    return root;
  }

  function run(root: string) {
    const env = { ...process.env };
    delete env.AT_CLIENT_WEB_BUNDLE;
    return spawnSync(process.execPath, [join(root, 'scripts', 'copy-bundle.mjs')], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
  }

  it('copy-bundle runs the checksum check and copies a fetched bundle whose sha256 matches bridge.ref', () => {
    const root = pkg('bundle', 'bundle');
    const result = run(root);
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'dist', 'dart', 'at_client.js'), 'utf8')).toBe('bundle');
  });

  it('copy-bundle refuses a fetched bundle whose sha256 differs and copies nothing', () => {
    const root = pkg('tampered', 'bundle');
    const result = run(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('checksum mismatch');
    expect(existsSync(join(root, 'dist', 'dart', 'at_client.js'))).toBe(false);
  });
});

describe('attestationArgs', () => {
  it('fetch-bridge pins the source ref and denies self-hosted runners', () => {
    const args = attestationArgs('/b/at_client_web.js');
    expect(args).toEqual([
      'attestation',
      'verify',
      '/b/at_client_web.js',
      '-R',
      BRIDGE_REPO,
      '--signer-workflow',
      BRIDGE_SIGNER_WORKFLOW,
      '--source-ref',
      BRIDGE_SOURCE_REF,
      '--deny-self-hosted-runners',
    ]);
    expect(BRIDGE_SOURCE_REF).toBe('refs/heads/trunk');
  });
});
