// Downloads the pinned release's bridge bundle and bridge-manifest.json, checks
// each one's sha256 against bridge.ref and its build attestation, and leaves them
// in .bridge/.
//
// The body is fetchBridge({ run, root }) so tests can drive it offline with an
// injected runner; the CLI below runs only when this file is the entry point.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BRIDGE_ASSET,
  BRIDGE_MANIFEST,
  BRIDGE_REPO,
  attestationArgs,
  checkGh,
  parseBridgeRef,
  requireGhSuccess,
  verifyDownload,
} from './bridge-lib.mjs';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** `--version` and `--help` answer locally. */
const GH_PROBE_TIMEOUT_MS = 30 * 1000;
/** A release download or an attestation verification, both over the network. */
const GH_TRANSFER_TIMEOUT_MS = 5 * 60 * 1000;

function isProbe(args) {
  return args[0] === '--version' || (args[0] === 'attestation' && args[1] === 'verify' && args[2] === '--help');
}

/**
 * The default runner: the capability probes capture their output, while the
 * download and the attestation check inherit stdio so gh can report progress.
 * A call over its time limit is killed, and requireGhSuccess reports it.
 */
function defaultRun(command, args) {
  const probe = isProbe(args);
  const timeoutMs = probe ? GH_PROBE_TIMEOUT_MS : GH_TRANSFER_TIMEOUT_MS;
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    ...(probe ? { encoding: 'utf8' } : { stdio: 'inherit' }),
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  return { status, stdout: stdout ?? '', stderr: stderr ?? '', error, timeoutMs };
}

/**
 * Checks that gh can attest, downloads the release pinned in `root`/bridge.ref,
 * and verifies the sha256 and the attestation of its bundle and of its manifest.
 * Returns the bundle's path. Neither file reaches `.bridge/` until both have
 * passed every check. A failure from the download onward leaves neither there; a
 * gh or pin failure happens before any download and leaves existing files alone.
 */
export function fetchBridge({ run, root }) {
  const outDir = resolve(root, '.bridge');
  const file = resolve(outDir, BRIDGE_ASSET);
  const manifestFile = resolve(outDir, BRIDGE_MANIFEST);
  const removeBoth = () => {
    for (const path of [file, manifestFile]) rmSync(path, { force: true });
  };
  // Both checks may throw straight out: they never touch the files.
  checkGh(run);
  const ref = parseBridgeRef(readFileSync(resolve(root, 'bridge.ref'), 'utf8'));
  let stagingDir;
  try {
    removeBoth();
    mkdirSync(outDir, { recursive: true });
    // Inside outDir, so the final renames stay on one filesystem.
    stagingDir = mkdtempSync(join(outDir, 'staging-'));
    const fetchVerified = (asset, sha256) => {
      const staged = join(stagingDir, asset);
      const download = ['release', 'download', ref.tag, '-R', BRIDGE_REPO, '-p', asset, '-D', stagingDir];
      requireGhSuccess(download, run('gh', download));
      verifyDownload(staged, sha256);
      const attest = attestationArgs(staged);
      requireGhSuccess(attest, run('gh', attest));
      return staged;
    };
    const bundle = fetchVerified(BRIDGE_ASSET, ref.sha256);
    const manifest = fetchVerified(BRIDGE_MANIFEST, ref.manifestSha256);
    renameSync(bundle, file);
    renameSync(manifest, manifestFile);
    return file;
  } catch (error) {
    removeBoth();
    throw error;
  } finally {
    if (stagingDir !== undefined) rmSync(stagingDir, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = fetchBridge({ run: defaultRun, root: PACKAGE_ROOT });
    console.error(`bridge verified: ${file}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
