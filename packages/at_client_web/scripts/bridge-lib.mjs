// Helpers shared by the bridge scripts in this directory.
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';

export const BRIDGE_REPO = 'atsign-foundation/at_client_sdk';
export const BRIDGE_ASSET = 'at_client_web.js';
export const BRIDGE_MANIFEST = 'bridge-manifest.json';
/** The release's checksum list: one `<sha256>  <asset name>` line per asset. */
export const BRIDGE_CHECKSUMS = 'SHA256SUMS';
const BRIDGE_SIGNER_WORKFLOW =
  'atsign-foundation/at_client_sdk/.github/workflows/at_client_web_bridge_release.yaml';
const BRIDGE_SOURCE_REF = 'refs/heads/trunk';
// at_client_web-bridge-<version>: a semantic version without build metadata or leading zeros.
export const BRIDGE_TAG_PATTERN =
  /^at_client_web-bridge-(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z][0-9A-Za-z.-]*)?$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** [problem], followed by the command that fetches the pinned bridge. */
const withFetchHint = (problem) => `${problem}; run \`npm run ci:prepare\``;

/** Parses bridge.ref text into `{ tag, sha256, manifestSha256 }`, or throws naming what is wrong. */
export function parseBridgeRef(text) {
  let ref;
  try {
    ref = JSON.parse(text);
  } catch {
    throw new Error('bridge.ref is not valid JSON');
  }
  if (ref === null || typeof ref !== 'object' || Array.isArray(ref)) {
    throw new Error('bridge.ref must be a JSON object with "tag", "sha256" and "manifestSha256"');
  }
  if (typeof ref.tag !== 'string' || !BRIDGE_TAG_PATTERN.test(ref.tag)) {
    throw new Error('bridge.ref "tag" must match at_client_web-bridge-<version>');
  }
  for (const key of ['sha256', 'manifestSha256']) {
    if (typeof ref[key] !== 'string' || !SHA256_PATTERN.test(ref[key])) {
      throw new Error(`bridge.ref "${key}" must be 64 lowercase hex characters`);
    }
  }
  return { tag: ref.tag, sha256: ref.sha256, manifestSha256: ref.manifestSha256 };
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The file's bytes, and what to report when their sha256 is not `expected`. */
function readChecked(file, expected) {
  const bytes = readFileSync(file);
  const actual = sha256Hex(bytes);
  const mismatch =
    actual === expected ? undefined : `checksum mismatch for ${basename(file)}: expected ${expected}, got ${actual}`;
  return { bytes, mismatch };
}

/** The file's bytes; throws, after deleting it, when their sha256 is not `expected`. */
export function verifyDownload(file, expected) {
  const { bytes, mismatch } = readChecked(file, expected);
  if (mismatch !== undefined) {
    rmSync(file, { force: true });
    throw new Error(mismatch);
  }
  return bytes;
}

/** The bundle copy-bundle copies: AT_CLIENT_WEB_BUNDLE if set, else the fetched bridge. */
export function resolveBundleSource({ root, env, exists }) {
  const override = env.AT_CLIENT_WEB_BUNDLE;
  if (override) {
    if (!exists(override)) {
      throw new Error(`AT_CLIENT_WEB_BUNDLE points at ${override}, which does not exist`);
    }
    return override;
  }
  const fetched = resolve(root, '.bridge', BRIDGE_ASSET);
  if (!exists(fetched)) {
    throw new Error(`${withFetchHint(`missing ${fetched}`)} (or set AT_CLIENT_WEB_BUNDLE)`);
  }
  return fetched;
}

/** The `gh` arguments that check `file`'s build attestation: trunk source, hosted runners, the release workflow. */
export function attestationArgs(file) {
  return [
    'attestation',
    'verify',
    file,
    '-R',
    BRIDGE_REPO,
    '--signer-workflow',
    BRIDGE_SIGNER_WORKFLOW,
    '--source-ref',
    BRIDGE_SOURCE_REF,
    '--deny-self-hosted-runners',
  ];
}

/**
 * Throws unless `result` is a command result that exited 0. A timed-out call,
 * which spawnSync reports as error.code ETIMEDOUT with a null status, throws an
 * error with that code, naming the call and its limit.
 */
export function requireGhSuccess(args, result) {
  const call = `gh ${args.join(' ')}`;
  if (result?.error?.code === 'ETIMEDOUT') {
    throw Object.assign(new Error(`${call} timed out after ${result.timeoutMs / 1000} s`), { code: 'ETIMEDOUT' });
  }
  if (result === null || typeof result !== 'object' || result.status !== 0) {
    const status = result?.status;
    throw new Error(`${call} failed${status === null || status === undefined ? '' : ` with status ${status}`}`);
  }
}

// The first release whose `attestation verify` has --source-ref.
const GH_MIN_VERSION = '2.68.0';
const ATTESTATION_FLAGS = ['--source-ref', '--deny-self-hosted-runners'];
const GH_VERSION_LINE = /^gh version (\S+)/;

function ghVersionOf(stdout) {
  const line = String(stdout ?? '').split(/\r?\n/u)[0].trim();
  const match = GH_VERSION_LINE.exec(line);
  return match === null ? line || 'unknown' : match[1];
}

/**
 * Fails before any download unless `run` can reach a gh that knows the
 * `attestation verify` command and every flag we pass it. Probes capability
 * rather than comparing a version number, so a later gh that adds flags still
 * passes. Returns the gh version string.
 */
export function checkGh(run) {
  let version;
  try {
    const args = ['--version'];
    const result = run('gh', args);
    requireGhSuccess(args, result);
    version = ghVersionOf(result.stdout);
  } catch (error) {
    if (error?.code === 'ETIMEDOUT') throw error;
    throw new Error(`cannot run gh: install gh ${GH_MIN_VERSION} or later (https://cli.github.com)`);
  }
  let help;
  try {
    const args = ['attestation', 'verify', '--help'];
    const result = run('gh', args);
    requireGhSuccess(args, result);
    help = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  } catch (error) {
    if (error?.code === 'ETIMEDOUT') throw error;
    throw new Error(`gh ${version} has no \`attestation\` command; upgrade to ${GH_MIN_VERSION} or later`);
  }
  const missing = ATTESTATION_FLAGS.filter((flag) => !help.includes(flag));
  if (missing.length > 0) {
    throw new Error(
      `gh ${version} attestation verify is missing ${missing.join(', ')}; upgrade to ${GH_MIN_VERSION} or later`,
    );
  }
  return version;
}

/**
 * The bytes of the bundle to copy, checked against bridge.ref's sha256 unless
 * AT_CLIENT_WEB_BUNDLE names it (the caller then owns what it points at).
 */
export function verifiedBundle({ root, env, exists }) {
  const source = resolveBundleSource({ root, env, exists });
  if (env.AT_CLIENT_WEB_BUNDLE) return readFileSync(source);
  const ref = parseBridgeRef(readFileSync(resolve(root, 'bridge.ref'), 'utf8'));
  try {
    return verifyDownload(source, ref.sha256);
  } catch (error) {
    throw new Error(withFetchHint(error.message));
  }
}

const TRAILING_SOURCE_MAP_COMMENT =
  /(?:^|\r?\n)[ \t]*\/\/#[ \t]*sourceMappingURL=[^\r\n]*(?:\r?\n)*[ \t]*$/u;

/**
 * Drops a trailing `//# sourceMappingURL=...` line, with the line break before
 * it, and ends what is left with one newline; a blank line before the comment
 * stays. The release ships no map and copy-bundle renames the file, so the
 * comment would only point at a missing map. Text whose last non-empty line is
 * not such a comment is returned unchanged.
 */
export function stripSourceMapComment(text) {
  const match = TRAILING_SOURCE_MAP_COMMENT.exec(text);
  if (match === null) return text;
  const body = text.slice(0, match.index);
  return body === '' ? '' : `${body}\n`;
}

/**
 * The text of the fetched bridge, after checking its sha256 against bridge.ref.
 * Never deletes the file, unlike verifyDownload, which fetch-bridge and copy-bundle use.
 */
function verifiedBridgeText({ root, exists }) {
  let ref;
  try {
    ref = parseBridgeRef(readFileSync(resolve(root, 'bridge.ref'), 'utf8'));
  } catch (error) {
    throw new Error(`${error.message}; fix bridge.ref`);
  }
  const fetched = resolve(root, '.bridge', BRIDGE_ASSET);
  if (!exists(fetched)) {
    throw new Error(withFetchHint(`missing ${fetched}`));
  }
  const { bytes, mismatch } = readChecked(fetched, ref.sha256);
  if (mismatch !== undefined) throw new Error(withFetchHint(mismatch));
  return bytes.toString('utf8');
}

const DIST_FILES = ['dist/index.js', 'dist/index.d.ts', 'dist/dart/at_client.js'];

/** Throws, naming its value, when AT_CLIENT_WEB_BUNDLE is set to a non-empty value. */
function refuseOverride(env, refusal) {
  const override = env.AT_CLIENT_WEB_BUNDLE;
  if (override) throw new Error(refusal(override));
}

/**
 * The check `prepublishOnly` runs, before any build: refuse the local-bundle
 * override, and require bridge.ref to parse and the fetched bundle to match its
 * sha256. Looks only at bridge.ref and .bridge/, never at dist/.
 */
export function publishGuard({ root, env, exists }) {
  refuseOverride(env, (override) =>
    `refusing to publish: AT_CLIENT_WEB_BUNDLE is set (${override}); publish from the bridge pinned in bridge.ref`);
  verifiedBridgeText({ root, exists });
}

/**
 * The check `prepack` runs after the build: require dist's three entry files and
 * a dist/dart/at_client.js equal as UTF-8 text to the stripped, sha-verified bridge.
 */
export function verifyDist({ root, env, exists }) {
  refuseOverride(env, (override) =>
    `refusing to verify a dist built from AT_CLIENT_WEB_BUNDLE (${override}); build from the bridge pinned in bridge.ref`);
  for (const rel of DIST_FILES) {
    if (!exists(resolve(root, rel))) {
      throw new Error(`missing ${rel}; run \`npm run build\``);
    }
  }
  const expected = stripSourceMapComment(verifiedBridgeText({ root, exists }));
  const actual = readFileSync(resolve(root, 'dist', 'dart', 'at_client.js'), 'utf8');
  if (actual !== expected) {
    throw new Error('dist/dart/at_client.js is not the stripped verified bridge; rebuild with `npm run build`');
  }
}
