// Compiled by `npm run typecheck` against dist/index.d.ts for the package entry and
// src/loader.ts for the bridge interfaces; it has no runtime. It pins the exported
// surface and the bridge member lists so a signature change shows up here.
import type * as impl from '../../dist/index.js';
import type { NotifyKey } from '../../dist/index.js';
import { AtClient } from '../../dist/index.js';
// The bridge interfaces are internal (not exported from the package entry), so the surface checks
// below read them from the source that declares them and use ../surface-lists.ts.
import { bridgeMembers, collectionMembers, sessionMembers } from '../surface-lists.js';
import type { Bridge, BridgeCollection, BridgeSession } from '../../src/loader.js';

declare const client: impl.AtClient;

export const create: (opts: impl.AtClientOptions) => Promise<impl.AtClient> = AtClient.create;
export const keysCreate: Promise<impl.AtClient> = AtClient.create({
  atSign: '@alice',
  namespace: 'tally',
  keys: '{"@alice":{}}',
});
// @ts-expect-error a .atKeys document is required
void AtClient.create({ atSign: '@alice', namespace: 'tally' });
// @ts-expect-error atSign must start with @
void AtClient.create({ atSign: 'alice', namespace: 'tally', keys: '{}' });
export const status: impl.ConnectionStatus = client.status;
export const off: () => void = client.onStatus((next: impl.ConnectionStatus) => void next);

export const notified: Promise<boolean> = client.notify({ key: 'k', sharedWith: '@b' }, 'v');
export const notifyKey: NotifyKey = { key: 'k', sharedWith: '@b' };
export const notifyKeyName: NotifyKey['key'] = 'k';
// @ts-expect-error key must be a string
void client.notify({ key: 1, sharedWith: '@b' }, 'v');
// @ts-expect-error value must be a string
void client.notify({ key: 'k', sharedWith: '@b' }, 1);
export const notifyKeyNoNamespace: NotifyKey = { key: 'k', sharedWith: '@b', noNamespace: true };
// @ts-expect-error noNamespace is true or absent
void client.notify({ key: 'k', sharedWith: '@b', noNamespace: false }, 'v');
// @ts-expect-error sharedWith is required
void client.notify({ key: 'k' }, 'v');
// @ts-expect-error sharedBy is not a notify key field
void client.notify({ key: 'k', sharedWith: '@b', sharedBy: '@a' }, 'v');
// @ts-expect-error public is not a notify key field
void client.notify({ key: 'k', sharedWith: '@b', public: true }, 'v');
// @ts-expect-error cached is not a notify key field
void client.notify({ key: 'k', sharedWith: '@b', cached: true }, 'v');
// @ts-expect-error sharedWith must start with @
void client.notify({ key: 'k', sharedWith: 'b' }, 'v');
export const publicKey: impl.AtKey = { key: 'k', sharedWith: '@b', public: true };
export const cachedKey: impl.AtKey = { key: 'k', sharedWith: '@b', cached: true };
export const events: AsyncIterable<impl.AtEvent> = client.subscribe('regex');
export const closed: Promise<void> = client.close();

export const otp: Promise<string> = client.otp();
export const pending: Promise<impl.PendingEnrollment[]> = client.pendingEnrollments();
export const approved: Promise<void> = client.approve('id');
export const denied: Promise<void> = client.deny('id');

export const errorOut: Error & { code: string } = {} as impl.AtError;
export const code: impl.AtErrorCode = 'bad_key';
export const invalidArgument: impl.AtErrorCode = 'invalid_argument';
export const inFlight: impl.AtErrorCode = 'enrollment_in_flight';
export const notifyFailed: impl.AtErrorCode = 'notify_failed';
export const timedOut: impl.AtErrorCode = 'timeout';
export const storageFailed: impl.AtErrorCode = 'storage_failed';
export const alreadyOpen: impl.AtErrorCode = 'already_open';

// The flat data plane and the passkey entry points are not part of the surface.
// @ts-expect-error no get
void client.get;
// @ts-expect-error no put
void client.put;
// @ts-expect-error no delete
void client.delete;
// @ts-expect-error no keys
void client.keys;
// @ts-expect-error no retry
void client.retry;
// @ts-expect-error no passkey onboarding
void AtClient.onboard;
// @ts-expect-error no passkey enrollment
void AtClient.enroll;
// @ts-expect-error no prf probe
void AtClient.prfSupported;

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

export const eventValue: Equals<impl.AtEvent['value'], string | undefined> = true;
export const atKeyName: Equals<impl.AtKey['key'], string> = true;
export const eventOperation: Equals<impl.AtEvent['operation'], 'update' | 'delete'> = true;
export const eventFrom: Equals<impl.AtEvent['from'], string> = true;
export const eventKey: Equals<impl.AtEvent['key'], impl.AtKey> = true;
export const subscribeArg: Equals<Parameters<impl.AtClient['subscribe']>[0], string | undefined> = true;
export const subscribeReturn: Equals<ReturnType<impl.AtClient['subscribe']>, AsyncIterable<impl.AtEvent>> = true;
// @ts-expect-error a notification value is a string
export const binaryValue: impl.AtEvent = { operation: 'update', from: '@a', key: { key: 'k' }, value: new Uint8Array() };

// Each interface must have no member beyond its list in ../surface-lists.ts;
// together with the `satisfies` lists there, which reject a listed name the
// interface lacks, this pins the surface both ways.
type Extra<T, L extends readonly (keyof T)[]> = Exclude<keyof T, L[number]> extends never ? true : false;
export const noExtraBridgeMembers: Extra<Bridge, typeof bridgeMembers> = true;
export const noExtraSessionMembers: Extra<BridgeSession, typeof sessionMembers> = true;
export const noExtraCollectionMembers: Extra<BridgeCollection, typeof collectionMembers> = true;
