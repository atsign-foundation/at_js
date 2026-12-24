// Compiled by `npm run typecheck` against dist/index.d.ts; it has no runtime.
// It pins the exported surface so a signature change shows up here.
import type * as impl from '../../dist/index.js';

export const errorOut: Error & { code: string } = {} as impl.AtError;
export const code: impl.AtErrorCode = 'bad_key';
export const invalidArgument: impl.AtErrorCode = 'invalid_argument';
export const inFlight: impl.AtErrorCode = 'enrollment_in_flight';
export const notifyFailed: impl.AtErrorCode = 'notify_failed';
export const timedOut: impl.AtErrorCode = 'timeout';
export const storageFailed: impl.AtErrorCode = 'storage_failed';
export const alreadyOpen: impl.AtErrorCode = 'already_open';

