import {
  execFileSync,
  spawnSync,
} from 'node:child_process';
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
  assertManifestMatches,
  attestationArgs,
  checkGh,
  parseBridgeRef,
  resolveBundleSource,
  sha256Hex,
  stripSourceMapComment,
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

  it('rejects JSON that is not an object', () => {
    for (const text of ['null', '[]', '"tag"', '1']) {
      expect(() => parseBridgeRef(text), text).toThrow('bridge.ref must be a JSON object with "tag" and "sha256"');
    }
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
  const repoValues = [...workflow.matchAll(/^\s+BRIDGE_REPO: (\S+)$/gm)].map((m) => m[1]);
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
  const run = (cmd: string, args: string[]): boolean => {
    try {
      execFileSync(cmd, args, { stdio: 'ignore' });
      return true;
    } catch (err) {
      if ((err as { status?: number | null }).status === 1) return false;
      throw err;
    }
  };
  const copies: Record<string, (tag: string) => boolean> = {
    mjs: (t) => BRIDGE_TAG_PATTERN.test(t),
    jq: (t) => run('jq', ['-n', '-e', '--arg', 't', t, `$t | test("${jqPatterns[0] ?? ''}")`]),
    bash: (t) => run('bash', ['-c', 're=$1; [[ $2 =~ $re ]]', '_', bashPatterns[0] ?? '', t]),
  };

  it('finds exactly one jq and one bash tag pattern in the workflow', () => {
    expect(jqPatterns).toHaveLength(1);
    expect(bashPatterns).toHaveLength(1);
    expect(repoValues).toEqual([BRIDGE_REPO]);
  });

  for (const [name, matches] of Object.entries(copies)) {
    it(`the mjs, jq and bash tag patterns accept and reject the same tags: ${name}`, (ctx) => {
      const compare = (t: string): boolean => {
        try {
          return matches(t);
        } catch (err) {
          if ((err as { code?: string }).code !== 'ENOENT') throw err;
          if (process.env.CI) throw new Error(`${name} is not installed`);
          return ctx.skip(`${name} is not installed`);
        }
      };
      for (const t of accepted) expect(compare(t), `${name} accepts ${JSON.stringify(t)}`).toBe(true);
      for (const t of rejected) expect(compare(t), `${name} rejects ${JSON.stringify(t)}`).toBe(false);
    });
  }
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

describe('stripSourceMapComment', () => {
  it('removes a trailing sourceMappingURL comment and leaves exactly one newline', () => {
    expect(stripSourceMapComment('body\n//# sourceMappingURL=at_client_web.js.map\n')).toBe('body\n');
  });

  it('removes the comment when trailing blank lines follow it', () => {
    expect(stripSourceMapComment('body\n//# sourceMappingURL=x.map\n\n')).toBe('body\n');
  });

  it('returns an empty string for a comment-only file', () => {
    expect(stripSourceMapComment('//# sourceMappingURL=x.map\n')).toBe('');
  });

  it('normalises CRLF line endings after stripping the comment', () => {
    expect(stripSourceMapComment('body\r\n//# sourceMappingURL=x.map\r\n')).toBe('body\n');
  });

  it('leaves text without the comment unchanged', () => {
    expect(stripSourceMapComment('body\n')).toBe('body\n');
    expect(stripSourceMapComment('body')).toBe('body');
  });

  it('leaves a sourceMappingURL line that is not the last line untouched', () => {
    const text = '//# sourceMappingURL=at_client_web.js.map\nbody\n';
    expect(stripSourceMapComment(text)).toBe(text);
  });

  it('leaves an ordinary line mentioning sourceMappingURL untouched', () => {
    const text = '// the sourceMappingURL comment is stripped on copy\n';
    expect(stripSourceMapComment(text)).toBe(text);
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

  it('copy-bundle strips a trailing sourceMappingURL comment from the copied bundle', () => {
    const source = 'bundle\n//# sourceMappingURL=at_client_web.js.map\n';
    const root = pkg(source, source);
    const result = run(root);
    expect(result.status).toBe(0);
    const copied = readFileSync(join(root, 'dist', 'dart', 'at_client.js'), 'utf8');
    expect(copied).not.toContain('sourceMappingURL');
    expect(copied).toBe('bundle\n');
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

type CommandResult = { status: number | null; stdout?: string; stderr?: string };
type CommandRunner = (command: string, args: string[]) => CommandResult;

/** The attestation help a gh new enough to verify our bundle prints. */
const ATTESTATION_HELP = [
  'Verify the build provenance of artifacts',
  '',
  'USAGE',
  '  gh attestation verify [<file-path> | oci://<image-uri>] [--owner|--repo] [flags]',
  '',
  'FLAGS',
  '  -R, --repo string',
  '      --signer-workflow string   Workflow that signed the artifact',
  '      --source-ref string        Source ref the workflow ran on',
  '      --deny-self-hosted-runners Deny artifacts built on self-hosted runners',
].join('\n');

function ok(stdout = ''): CommandResult {
  return { status: 0, stdout, stderr: '' };
}

function messageFrom(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected the call to throw');
}

/** A runner that answers the capability probes and records every gh call. */
function capableRunner(calls: string[][], help = ATTESTATION_HELP): CommandRunner {
  return (_command, args) => {
    calls.push(args);
    if (args[0] === '--version') return ok('gh version 2.49.0 (2025-01-06)\n');
    if (args[0] === 'attestation' && args[1] === 'verify' && args[2] === '--help') return ok(help);
    if (args[0] === 'attestation' && args[1] === 'verify') return ok('verified');
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
}

describe('checkGh', () => {
  it('fetch-bridge names a missing gh and the minimum version', () => {
    const calls: string[][] = [];
    const run: CommandRunner = (_command, args) => {
      calls.push(args);
      throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
    };
    expect(messageFrom(() => checkGh(run))).toMatch(/install gh 2\.49\.0 or later/);
    expect(calls).toEqual([['--version']]);
    expect(calls.some((args) => args[0] === 'release')).toBe(false);
  });

  it('fetch-bridge names a gh without the attestation command', () => {
    const calls: string[][] = [];
    const run: CommandRunner = (_command, args) => {
      calls.push(args);
      if (args[0] === '--version') return ok('gh version 2.46.0 (2024-05-01)\n');
      return { status: 1, stdout: '', stderr: 'unknown command "attestation" for "gh"\n' };
    };
    const message = messageFrom(() => checkGh(run));
    expect(message).toMatch(/2\.46\.0/);
    expect(message).toMatch(/attestation/);
    expect(message).toMatch(/2\.49\.0 or later/);
  });

  it('fetch-bridge names attestation flags this gh lacks', () => {
    const withoutDeny = ATTESTATION_HELP.replace(/^.*--deny-self-hosted-runners.*(?:\n|$)/m, '');
    const withoutSourceRef = ATTESTATION_HELP.replace(/^.*--source-ref.*(?:\n|$)/m, '');
    expect(messageFrom(() => checkGh(capableRunner([], withoutDeny)))).toContain('--deny-self-hosted-runners');
    expect(messageFrom(() => checkGh(capableRunner([], withoutSourceRef)))).toContain('--source-ref');
  });

  it('returns the version of a gh that can attest', () => {
    expect(checkGh(capableRunner([]))).toBe('2.49.0');
  });

  it('fetch-bridge names a gh whose --version fails or returns no result', () => {
    for (const answer of [null, 'gh version 2.49.0', { status: 1, stdout: '' }]) {
      const run = ((_command: string, args: string[]) =>
        args[0] === '--version' ? answer : ok(ATTESTATION_HELP)) as unknown as CommandRunner;
      expect(messageFrom(() => checkGh(run))).toMatch(/install gh 2\.49\.0 or later/);
    }
  });

  it('reports an unrecognised gh --version by its first line, and none as unknown', () => {
    const answering = (version: CommandResult): CommandRunner => (_command, args) =>
      args[0] === '--version' ? version : ok(ATTESTATION_HELP);
    expect(checkGh(answering(ok('gh 3 beta\nmore')))).toBe('gh 3 beta');
    expect(checkGh(answering(ok('')))).toBe('unknown');
    expect(checkGh(answering({ status: 0 }))).toBe('unknown');
  });

  it('reads the attestation help from stdout or stderr', () => {
    for (const help of [{ status: 0, stdout: ATTESTATION_HELP }, { status: 0, stderr: ATTESTATION_HELP }]) {
      const run: CommandRunner = (_command, args) => (args[0] === '--version' ? ok('gh version 2.49.0\n') : help);
      expect(checkGh(run)).toBe('2.49.0');
    }
  });

  it('fetch-bridge fails when gh attestation verify --help exits non-zero', () => {
    const run: CommandRunner = (_command, args) =>
      args[0] === '--version' ? ok('gh version 2.49.0\n') : { status: 1, stdout: ATTESTATION_HELP };
    expect(messageFrom(() => checkGh(run))).toMatch(/attestation.*2\.49\.0 or later/);
  });
});

describe('assertManifestMatches', () => {
  it('names a committed manifest that is missing', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'downloaded.json'), '{}');
    const committed = join(dir, 'missing.json');
    expect(() => assertManifestMatches(join(dir, 'downloaded.json'), committed, tag)).toThrow(
      `missing ${committed}; the pinned bridge manifest is committed with the package`,
    );
  });
});

describe('fetchBridge', () => {
  const bundle = 'bridge bundle\n';
  const committedManifest = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'bridge-manifest.json'),
  );

  /** A package root pinning `bundle` and committing `manifest`. */
  function root(manifest: Buffer = committedManifest): string {
    const dir = tmp();
    writeFileSync(join(dir, 'bridge.ref'), JSON.stringify({ tag, sha256: sha256Hex(Buffer.from(bundle)) }));
    writeFileSync(join(dir, 'bridge-manifest.json'), manifest);
    return dir;
  }

  /** A runner whose release downloads write `released` for the manifest and `bundle` otherwise. */
  function release(calls: string[][], released: Buffer = committedManifest, fails?: (a: string[]) => boolean): CommandRunner {
    return (_command, args) => {
      calls.push(args);
      if (args[0] === '--version') return ok('gh version 2.49.0 (2025-01-06)\n');
      if (args[0] === 'attestation' && args[2] === '--help') return ok(ATTESTATION_HELP);
      if (args[0] === 'release' && args[1] === 'download') {
        const outDir = args[args.indexOf('-D') + 1] as string;
        const asset = args[args.indexOf('-p') + 1] as string;
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, asset), asset === 'bridge-manifest.json' ? released : bundle);
        return fails?.(args) ? { status: 42 } : ok();
      }
      if (args[0] === 'attestation' && args[1] === 'verify') return fails?.(args) ? { status: 42 } : ok('verified');
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    };
  }

  async function loadFetchBridge(): Promise<(options: { run: CommandRunner; root: string }) => string> {
    const moduleUrl = new URL('../scripts/fetch-bridge.mjs', import.meta.url).href;
    const module = await import(moduleUrl);
    return module.fetchBridge as (options: { run: CommandRunner; root: string }) => string;
  }

  function verifiedFiles(calls: string[][]): string[] {
    return calls
      .filter((args) => args[0] === 'attestation' && args[1] === 'verify' && args[2] !== '--help')
      .map((args) => String(args[2]));
  }

  it('fetch-bridge runs the attestation check with the pinned signer workflow', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    const calls: string[][] = [];
    const run = release(calls);

    const file = fetchBridge({ run, root: dir });

    expect(file).toBe(join(dir, '.bridge', 'at_client_web.js'));
    expect(readFileSync(file, 'utf8')).toBe(bundle);
    const attest = calls.filter((args) => args[0] === 'attestation' && args[1] === 'verify' && args[2] === file);
    expect(attest).toHaveLength(1);
    const args = attest[0] as string[];
    expect(args).toContain('atsign-foundation/at_client_sdk/.github/workflows/at_client_web_bridge_release.yaml');
    expect(args).toContain('--source-ref');
    expect(args[args.indexOf('--source-ref') + 1]).toBe('refs/heads/trunk');
    expect(args).toContain('--deny-self-hosted-runners');
  });

  it('fetch-bridge keeps an existing bundle when gh cannot attest', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    mkdirSync(join(dir, '.bridge'), { recursive: true });
    writeFileSync(join(dir, '.bridge', 'at_client_web.js'), 'existing bundle\n');
    const calls: string[][] = [];
    const run: CommandRunner = (_command, args) => {
      calls.push(args);
      if (args[0] === '--version') return ok('gh version 2.46.0 (2024-05-01)\n');
      return { status: 1, stdout: '', stderr: 'unknown command "attestation" for "gh"\n' };
    };

    expect(() => fetchBridge({ run, root: dir })).toThrow();

    expect(readFileSync(join(dir, '.bridge', 'at_client_web.js'), 'utf8')).toBe('existing bundle\n');
    expect(calls.some((args) => args[0] === 'release')).toBe(false);
  });

  it('fetch-bridge keeps an existing bundle when the pin is malformed', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    writeFileSync(join(dir, 'bridge.ref'), 'not json');
    mkdirSync(join(dir, '.bridge'), { recursive: true });
    writeFileSync(join(dir, '.bridge', 'at_client_web.js'), 'existing bundle\n');
    const calls: string[][] = [];

    expect(() => fetchBridge({ run: release(calls), root: dir })).toThrow();

    expect(readFileSync(join(dir, '.bridge', 'at_client_web.js'), 'utf8')).toBe('existing bundle\n');
    expect(calls.some((args) => args[0] === 'release')).toBe(false);
  });

  it('fetch-bridge refuses a release manifest that differs from the committed copy', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    const calls: string[][] = [];
    const run = release(calls, Buffer.from('{\n  "schemaVersion": 2\n}\n'));

    const message = messageFrom(() => fetchBridge({ run, root: dir }));

    expect(message).toBe(`bridge-manifest.json from ${tag} differs from the committed copy`);
    expect(readFileSync(join(dir, 'bridge-manifest.json')).equals(committedManifest)).toBe(true);
    expect(existsSync(join(dir, '.bridge', 'at_client_web.js'))).toBe(false);
    expect(verifiedFiles(calls).some((path) => path.endsWith('bridge-manifest.json'))).toBe(true);
  });

  it('fetch-bridge accepts a release manifest byte-equal to the committed copy and attests it', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    const calls: string[][] = [];

    const file = fetchBridge({ run: release(calls), root: dir });

    expect(file).toBe(join(dir, '.bridge', 'at_client_web.js'));
    const verified = verifiedFiles(calls);
    expect(verified).toContain(file);
    expect(verified.some((path) => path.endsWith('bridge-manifest.json'))).toBe(true);
  });

  it('fetch-bridge fails when any of its four gh calls exits non-zero', async () => {
    const fetchBridge = await loadFetchBridge();
    for (const [kind, asset] of [['release', 'at_client_web.js'], ['attestation', 'at_client_web.js'],
      ['release', 'bridge-manifest.json'], ['attestation', 'bridge-manifest.json']] as [string, string][]) {
      const dir = root();
      const calls: string[][] = [];
      const fails = (a: string[]) => a[0] === kind && a.some((v) => v.endsWith(asset));
      const message = messageFrom(() => fetchBridge({ run: release(calls, committedManifest, fails), root: dir }));
      expect(message).toMatch(/^gh .* failed with status 42$/);
      expect(message.startsWith(`gh ${calls.at(-1)!.join(' ')} `)).toBe(true);
      expect(calls.at(-1)).toBe(calls.find(fails));
      expect(existsSync(join(dir, '.bridge', 'at_client_web.js'))).toBe(false);
    }
  });

  it('fetch-bridge rejects a bundle whose sha256 differs from bridge.ref before attesting it', async () => {
    const fetchBridge = await loadFetchBridge();
    const dir = root();
    writeFileSync(join(dir, 'bridge.ref'), JSON.stringify({ tag, sha256: sha256Hex(Buffer.from('other')) }));
    const calls: string[][] = [];
    expect(messageFrom(() => fetchBridge({ run: release(calls), root: dir }))).toMatch(/checksum mismatch/);
    expect(verifiedFiles(calls)).toEqual([]);
    expect(existsSync(join(dir, '.bridge', 'at_client_web.js'))).toBe(false);
  });

  it('fetch-bridge removes the manifest download directory after success and failure', async () => {
    const fetchBridge = await loadFetchBridge();
    for (const fail of [false, true]) {
      const dir = root();
      const calls: string[][] = [];
      const run = release(calls, committedManifest, (a) => fail && String(a[2]).endsWith('bridge-manifest.json'));
      if (fail) expect(() => fetchBridge({ run, root: dir })).toThrow();
      else fetchBridge({ run, root: dir });
      const args = calls.find((a) => a[0] === 'release' && a.includes('bridge-manifest.json')) as string[];
      expect(existsSync(args[args.indexOf('-D') + 1] as string)).toBe(false);
    }
  });
});
