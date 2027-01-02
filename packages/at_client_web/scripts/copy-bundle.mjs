// Copies the dart2js bundle into dist/dart/.
// The loader injects it from there.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripSourceMapComment, verifiedBundle } from './bridge-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'dist/dart/at_client.js');

try {
  const bundle = verifiedBundle({ root, env: process.env, exists: existsSync });
  // The pin in bridge.ref does not describe a local build, so say it went unchecked.
  const local = process.env.AT_CLIENT_WEB_BUNDLE;
  if (local) console.error(`warning: the checksum of ${local} (AT_CLIENT_WEB_BUNDLE) is not checked`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, stripSourceMapComment(bundle.toString('utf8')));
  console.log('dist built');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
