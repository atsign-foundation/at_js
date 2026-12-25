import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { publishGuard, sha256Hex, verifyDist } from '../scripts/bridge-lib.mjs';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tag = 'at_client_web-bridge-0.1.0';
const RAW = 'bundle\n//# sourceMappingURL=at_client_web.js.map\n';
const STRIPPED = 'bundle\n';
const dirs: string[] = [];

function thrown(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected an error');
}

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'package-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A package root with the fetched bridge and a bridge.ref pinning its sha256. */
function pkg(source = RAW, pinned = source): string {
  const root = tmp();
  mkdirSync(join(root, '.bridge'));
  writeFileSync(join(root, '.bridge', 'at_client_web.js'), source);
  writeFileSync(join(root, 'bridge.ref'), JSON.stringify({ tag, sha256: sha256Hex(Buffer.from(pinned)) }));
  return root;
}

function writeDist(root: string, bundle = STRIPPED): void {
  mkdirSync(join(root, 'dist', 'dart'), { recursive: true });
  writeFileSync(join(root, 'dist', 'index.js'), 'export {};\n');
  writeFileSync(join(root, 'dist', 'index.d.ts'), 'export {};\n');
  writeFileSync(join(root, 'dist', 'dart', 'at_client.js'), bundle);
}

describe('verifyDist', () => {
  it('the publish guard and verify-dist refuse when AT_CLIENT_WEB_BUNDLE is set', () => {
    const root = pkg();
    expect(thrown(() => publishGuard({ root, env: { AT_CLIENT_WEB_BUNDLE: '/some/local.js' }, exists: existsSync }))).toBe(
      'refusing to publish: AT_CLIENT_WEB_BUNDLE is set (/some/local.js); publish from the bridge pinned in bridge.ref',
    );
    writeDist(root);
    const bundle = join(root, 'dist', 'dart', 'at_client.js');
    const before = readFileSync(bundle, 'utf8');
    expect(thrown(() => verifyDist({ root, env: { AT_CLIENT_WEB_BUNDLE: '/some/local.js' }, exists: existsSync }))).toBe(
      'refusing to verify a dist built from AT_CLIENT_WEB_BUNDLE (/some/local.js); build from the bridge pinned in bridge.ref',
    );
    expect(existsSync(bundle)).toBe(true);
    expect(readFileSync(bundle, 'utf8')).toBe(before);
  });

  it('verify-dist refuses a dist missing index.js, index.d.ts or dart/at_client.js', () => {
    for (const rel of ['dist/index.js', 'dist/index.d.ts', 'dist/dart/at_client.js']) {
      const root = pkg();
      writeDist(root);
      rmSync(join(root, rel));
      expect(thrown(() => verifyDist({ root, env: {}, exists: existsSync }))).toBe(
        `missing ${rel}; run \`npm run build\``,
      );
    }
  });

  it('verify-dist refuses a dist bundle that is not the stripped verified bridge', () => {
    const root = pkg();
    const bundle = join(root, 'dist', 'dart', 'at_client.js');
    writeDist(root, RAW);
    expect(thrown(() => verifyDist({ root, env: {}, exists: existsSync }))).toBe(
      'dist/dart/at_client.js is not the stripped verified bridge; rebuild with `npm run build`',
    );
    expect(existsSync(bundle)).toBe(true);
    expect(readFileSync(bundle, 'utf8')).toBe(RAW);
    writeDist(root, `${STRIPPED}\n`);
    expect(thrown(() => verifyDist({ root, env: {}, exists: existsSync }))).toBe(
      'dist/dart/at_client.js is not the stripped verified bridge; rebuild with `npm run build`',
    );
    expect(existsSync(bundle)).toBe(true);
    expect(readFileSync(bundle, 'utf8')).toBe(`${STRIPPED}\n`);
    writeDist(root, STRIPPED);
    expect(() => verifyDist({ root, env: {}, exists: existsSync })).not.toThrow();
  });

  it('an empty AT_CLIENT_WEB_BUNDLE is ignored', () => {
    const root = pkg();
    expect(() => publishGuard({ root, env: { AT_CLIENT_WEB_BUNDLE: '' }, exists: existsSync })).not.toThrow();
    writeDist(root);
    expect(() => verifyDist({ root, env: { AT_CLIENT_WEB_BUNDLE: '' }, exists: existsSync })).not.toThrow();
  });

  it('verify-dist refuses a dist built from a fetched bundle that does not match bridge.ref', () => {
    const root = pkg(RAW, 'something else');
    writeDist(root);
    expect(() => verifyDist({ root, env: {}, exists: existsSync })).toThrow(/checksum mismatch/);
  });

  it('verify-dist exits 1 on a tampered dist without --publish-guard', () => {
    const root = pkg();
    cpSync(join(PKG, 'scripts'), join(root, 'scripts'), { recursive: true });
    const env = { ...process.env };
    delete env.AT_CLIENT_WEB_BUNDLE;
    const run = (extra: NodeJS.ProcessEnv = {}) =>
      spawnSync(process.execPath, [join(root, 'scripts', 'verify-dist.mjs')], {
        cwd: tmp(), env: { ...env, ...extra }, encoding: 'utf8',
      });
    writeDist(root, RAW);
    const tampered = run();
    expect(tampered.status, tampered.stderr).toBe(1);
    expect(tampered.stderr).toContain('not the stripped verified bridge');
    writeDist(root, STRIPPED);
    const overridden = run({ AT_CLIENT_WEB_BUNDLE: '/some/local.js' });
    expect(overridden.status, overridden.stderr).toBe(1);
    expect(overridden.stderr).toContain('AT_CLIENT_WEB_BUNDLE');
    expect(run().status).toBe(0);
  });
});

describe('publishGuard', () => {
  it('the publish guard names ci:prepare when .bridge is missing or its sha differs from bridge.ref', () => {
    const missing = pkg();
    rmSync(join(missing, '.bridge'), { recursive: true });
    expect(() => publishGuard({ root: missing, env: {}, exists: existsSync })).toThrow(/npm run ci:prepare/);
    expect(() => publishGuard({ root: missing, env: {}, exists: existsSync })).toThrow(
      join(missing, '.bridge', 'at_client_web.js'),
    );

    const tampered = pkg('tampered', 'bundle');
    expect(() => publishGuard({ root: tampered, env: {}, exists: existsSync })).toThrow(/npm run ci:prepare/);
    expect(() => publishGuard({ root: tampered, env: {}, exists: existsSync })).toThrow(
      `expected ${sha256Hex(Buffer.from('bundle'))}, got ${sha256Hex(Buffer.from('tampered'))}`,
    );
  });

  it('the publish guard says to fix bridge.ref when it does not parse', () => {
    const root = pkg();
    writeFileSync(join(root, 'bridge.ref'), 'nope');
    expect(() => publishGuard({ root, env: {}, exists: existsSync })).toThrow(
      'bridge.ref is not valid JSON; fix bridge.ref',
    );
  });

  it('the publish guard passes on a tree with no dist', () => {
    const root = pkg();
    expect(existsSync(join(root, 'dist'))).toBe(false);
    expect(() => publishGuard({ root, env: {}, exists: existsSync })).not.toThrow();
  });

  it('a failed check leaves the fetched bundle in place', () => {
    const root = pkg('tampered', 'bundle');
    expect(() => publishGuard({ root, env: {}, exists: existsSync })).toThrow(/checksum mismatch/);
    expect(existsSync(join(root, '.bridge', 'at_client_web.js'))).toBe(true);
  });
});

describe('package manifest', () => {
  const manifest = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
    exports: Record<string, unknown>;
  };

  it('package.json runs build and verify-dist on prepack and the publish guard on prepublishOnly', () => {
    expect(manifest.scripts.prepack).toBe('npm run build && node scripts/verify-dist.mjs');
    expect(manifest.scripts.prepack).not.toContain('--publish-guard');
    expect(manifest.scripts.prepublishOnly).toBe('node scripts/verify-dist.mjs --publish-guard');
  });

  it('package.json defines pack:check for CI', () => {
    expect(manifest.scripts['pack:check']).toBe('npm pack --dry-run');
  });

  it('the package exports its package.json', () => {
    expect(manifest.exports['./package.json']).toBe('./package.json');

    const consumer = tmp();
    mkdirSync(join(consumer, 'node_modules', '@atsign-foundation'), { recursive: true });
    symlinkSync(PKG, join(consumer, 'node_modules', '@atsign-foundation', 'at_client_web'), 'dir');
    const resolved = createRequire(join(consumer, 'consumer.cjs')).resolve('@atsign-foundation/at_client_web/package.json');
    expect(resolved.endsWith('/package.json')).toBe(true);
    expect(JSON.parse(readFileSync(resolved, 'utf8')).name).toBe('@atsign-foundation/at_client_web');
    expect(Object.keys(manifest.exports)).toEqual(['.', './package.json']);
    expect(() =>
      createRequire(join(consumer, 'consumer.cjs')).resolve('@atsign-foundation/at_client_web/dist/dart/at_client.js'),
    ).toThrow(expect.objectContaining({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }));
  });

  it('the root export names files the build produces and DIST_FILES checks', () => {
    const entry = manifest.exports['.'] as { types?: string; default?: string };
    expect(entry.types).toBe('./dist/index.d.ts');
    expect(entry.default).toBe('./dist/index.js');
    const tsconfig = JSON.parse(readFileSync(join(PKG, 'tsconfig.build.json'), 'utf8')) as {
      compilerOptions: Record<string, unknown>;
      include: string[];
    };
    expect(tsconfig.compilerOptions).toMatchObject({ outDir: 'dist', rootDir: 'src', declaration: true, noEmit: false });
    expect(tsconfig.include).toEqual(['src']);
    expect(existsSync(join(PKG, 'src', 'index.ts'))).toBe(true);
    expect(manifest.scripts.build).toMatch(/^rm -rf dist && /);
    expect(manifest.scripts.build).toContain('tsc -p tsconfig.build.json');
    expect(manifest.scripts.build).toContain('scripts/copy-bundle.mjs');
    const lib = readFileSync(join(PKG, 'scripts', 'bridge-lib.mjs'), 'utf8');
    const distFiles = /const DIST_FILES = \[([^\]]*)\];/.exec(lib)?.[1] ?? '';
    for (const rel of [entry.types!, entry.default!]) {
      expect(distFiles).toContain(`'${rel.replace(/^\.\//, '')}'`);
    }
  });
});
