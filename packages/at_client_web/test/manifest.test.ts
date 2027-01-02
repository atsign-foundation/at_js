/**
 * Conformance with the pinned release's manifest.
 *
 * `npm run ci:prepare` places the release's `bridge-manifest.json` in `.bridge/`
 * after checking its sha256 against `bridge.ref` and its build attestation.
 * These tests compare the package's own codes and bridge member names with it,
 * reading it as JSON text: tsconfig has no `resolveJsonModule`. Without the file,
 * or with one `bridge.ref` does not pin, they fail.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseBridgeRef, sha256Hex } from '../scripts/bridge-lib.mjs';
import { toAtError } from '../src/error.js';
import {
  allCodes,
  bridgeMembers,
  collectionCodes,
  collectionMembers,
  sessionMembers,
} from './surface-lists.js';

interface Manifest {
  schemaVersion: number;
  errorCodes: string[];
  collectionErrorCodes: string[];
  surface: {
    BridgeEntry: string[];
    BridgeSession: string[];
    BridgeCollection: string[];
  };
}

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The manifest in `root`/.bridge/, refused unless it is the one `root`/bridge.ref pins. */
function readManifest(root: string): Manifest {
  const path = join(root, '.bridge', 'bridge-manifest.json');
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (cause) {
    throw new Error(`cannot read ${path}; run \`npm run ci:prepare\``, { cause });
  }
  const { tag, manifestSha256 } = parseBridgeRef(readFileSync(join(root, 'bridge.ref'), 'utf8'));
  if (sha256Hex(bytes) !== manifestSha256) {
    throw new Error(`${path} is not the manifest of ${tag} pinned in bridge.ref; run \`npm run ci:prepare\``);
  }
  return JSON.parse(bytes.toString('utf8')) as Manifest;
}

let read: Manifest | undefined;

/** Read inside each test, so a bad file fails the tests rather than the collection. */
function manifest(): Manifest {
  return (read ??= readManifest(packageRoot));
}

/**
 * Only schemaVersion 1 is handled; a newer manifest must not slip past these
 * checks, so fail loudly until the checks below are extended for it.
 */
function requireV1(): void {
  const version = manifest().schemaVersion;
  if (version !== 1) throw new Error('update manifest.test.ts for schemaVersion ' + version);
}

function noDuplicates(codes: readonly string[]): boolean {
  return new Set(codes).size === codes.length;
}

describe('bridge manifest', () => {
  it('the manifest check refuses a manifest whose sha256 differs from bridge.ref', () => {
    const root = mkdtempSync(join(tmpdir(), 'manifest-'));
    try {
      const ref = { tag: 'at_client_web-bridge-0.1.0', sha256: 'a'.repeat(64) };
      writeFileSync(join(root, 'bridge.ref'), JSON.stringify({ ...ref, manifestSha256: sha256Hex(Buffer.from('{}')) }));
      mkdirSync(join(root, '.bridge'));
      writeFileSync(join(root, '.bridge', 'bridge-manifest.json'), '{}');
      expect(readManifest(root)).toEqual({});
      writeFileSync(join(root, '.bridge', 'bridge-manifest.json'), '{"schemaVersion":1}');
      expect(() => readManifest(root)).toThrow(/is not the manifest of at_client_web-bridge-0\.1\.0 .*npm run ci:prepare/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("error codes equal the pinned release's manifest", () => {
    requireV1();
    expect(noDuplicates(allCodes)).toBe(true);
    expect(noDuplicates(collectionCodes)).toBe(true);
    const collection = new Set<string>(collectionCodes);
    const clientCodes = allCodes.filter((code) => code !== 'overflow' && !collection.has(code));
    expect(new Set(clientCodes)).toEqual(new Set(manifest().errorCodes));
    expect(new Set(collectionCodes)).toEqual(new Set(manifest().collectionErrorCodes));
  });

  it('toAtError keeps every manifest code and maps an unknown one to internal', () => {
    requireV1();
    for (const code of [...manifest().errorCodes, ...manifest().collectionErrorCodes]) {
      expect(toAtError({ code, message: 'm' }).code).toBe(code);
    }
    expect(toAtError({ code: 'no_such_code', message: 'm' }).code).toBe('internal');
  });

  it('bridge interfaces equal the manifest surface', () => {
    requireV1();
    expect([...bridgeMembers].sort()).toEqual([...manifest().surface.BridgeEntry].sort());
    expect([...sessionMembers].sort()).toEqual([...manifest().surface.BridgeSession].sort());
    expect([...collectionMembers].sort()).toEqual([...manifest().surface.BridgeCollection].sort());
  });
});
