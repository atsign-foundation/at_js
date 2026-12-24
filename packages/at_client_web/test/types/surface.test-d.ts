// Compiled by `npm run typecheck` against dist/index.d.ts for the package entry and
// src/loader.ts for the bridge interfaces; it has no runtime. It pins the exported
// surface and the bridge member lists so a signature change shows up here.
import type * as impl from '../../dist/index.js';
// The bridge interfaces are internal (not exported from the package entry), so the surface checks
// below read them from the source that declares them and use ../surface-lists.ts.
import { bridgeMembers, collectionMembers, sessionMembers } from '../surface-lists.js';
import type { Bridge, BridgeCollection, BridgeSession } from '../../src/loader.js';

export const errorOut: Error & { code: string } = {} as impl.AtError;
export const code: impl.AtErrorCode = 'bad_key';
export const invalidArgument: impl.AtErrorCode = 'invalid_argument';
export const inFlight: impl.AtErrorCode = 'enrollment_in_flight';
export const notifyFailed: impl.AtErrorCode = 'notify_failed';
export const timedOut: impl.AtErrorCode = 'timeout';
export const storageFailed: impl.AtErrorCode = 'storage_failed';
export const alreadyOpen: impl.AtErrorCode = 'already_open';

// Each interface must have no member beyond its list in ../surface-lists.ts;
// together with the `satisfies` lists there, which reject a listed name the
// interface lacks, this pins the surface both ways.
type Extra<T, L extends readonly (keyof T)[]> = Exclude<keyof T, L[number]> extends never ? true : false;
export const noExtraBridgeMembers: Extra<Bridge, typeof bridgeMembers> = true;
export const noExtraSessionMembers: Extra<BridgeSession, typeof sessionMembers> = true;
export const noExtraCollectionMembers: Extra<BridgeCollection, typeof collectionMembers> = true;
