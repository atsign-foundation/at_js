// Compiled by `npm run typecheck` against dist/index.d.ts; it has no runtime.
// It checks that `AtError` is an `Error` with a string code, that `AtErrorCode`
// has the members listed below, and that the fields of `AtError` and
// `AtErrorFailure` are read-only. It does not list every code: the lists in
// `test/surface-lists.ts` do, and `test/manifest.test.ts` compares them with the
// pinned release's manifest.
import type * as impl from '../../dist/index.js';

export const errorOut: Error & { code: string } = {} as impl.AtError;
export const code: impl.AtErrorCode = 'bad_key';
export const invalidArgument: impl.AtErrorCode = 'invalid_argument';
export const inFlight: impl.AtErrorCode = 'enrollment_in_flight';
export const notifyFailed: impl.AtErrorCode = 'notify_failed';
export const timedOut: impl.AtErrorCode = 'timeout';
export const storageFailed: impl.AtErrorCode = 'storage_failed';
export const alreadyOpen: impl.AtErrorCode = 'already_open';

// Proves 'TypeScript refuses to reassign the fields of an AtError or of a failed write'.
export function readOnly(error: impl.AtError, failure: impl.AtErrorFailure): void {
  // @ts-expect-error read-only
  error.code = 'internal';
  // @ts-expect-error read-only
  error.id = 'i';
  // @ts-expect-error read-only
  error.owner = '@alice';
  // @ts-expect-error read-only
  error.kind = 'k';
  // @ts-expect-error read-only
  error.failures = [failure];
  // @ts-expect-error read-only
  failure.op = 'put';
  // @ts-expect-error read-only
  failure.recipient = '@bob';
  // @ts-expect-error read-only
  failure.kind = 'k';
}
