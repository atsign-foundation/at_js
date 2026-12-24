// Copies the dart2js bundle into dist/dart/.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripSourceMapComment, verifiedBundle } from './bridge-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'dist/dart/at_client.js');

try {
  const bundle = verifiedBundle({ root, env: process.env, exists: existsSync });
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, stripSourceMapComment(bundle.toString('utf8')));
  console.log('dist built');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
