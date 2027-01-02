// Compiled by `npm run typecheck` against dist/index.d.ts for the package entry and
// src/loader.ts for the bridge interfaces; it has no runtime. It pins the exported
// surface and the bridge member lists so a signature change shows up here.
import type * as impl from '../../dist/index.js';
import type { NotifyKey } from '../../dist/index.js';
import type { ItemAddress, UnreadableItem, Where, WhereOp } from '../../dist/index.js';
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

export const tasks: Promise<impl.Collection<{ n: number }>> = client.collection<{ n: number }>('tasks', {
  type: 'task',
  eventSource: 'both',
});
declare const collection: impl.Collection<{ n: number }>;
export const created: Promise<impl.Item<{ n: number }>> = collection.create({ n: 1 }, { sharedWith: ['@b'] });
export const fetched: Promise<impl.Item<{ n: number }> | null> = collection.get('id');
export const listed: Promise<impl.Listing<{ n: number }>> = collection.list();
export const queried: Promise<impl.Listing<{ n: number }>> = collection.query([{ path: 'n', op: '>=', value: 1 }]);
export const updated: Promise<impl.Item<{ n: number }>> = collection.update('id', { n: 2 });
export const shared: Promise<impl.Item<{ n: number }>> = collection.share('id', ['@b']);
export const removed: Promise<void> = collection.remove('id');
export const watched: AsyncIterable<impl.CollectionEvent> = collection.watch();
export const ancestor: impl.Ancestor = { id: 'p1', subName: 'comments', owner: null };

// @ts-expect-error data must be an object
void client.collection<string>('x', { type: 't' });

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

export const eventKinds: Equals<
  impl.CollectionEvent['type'],
  'updated' | 'deleted' | 'readReceipt' | 'subItemUpdated' | 'subItemDeleted' | 'unknown'
> = true;
export const eventValue: Equals<impl.AtEvent['value'], string | undefined> = true;
export const atKeyName: Equals<impl.AtKey['key'], string> = true;
export const eventOperation: Equals<impl.AtEvent['operation'], 'update' | 'delete'> = true;
export const eventFrom: Equals<impl.AtEvent['from'], string> = true;
export const eventKey: Equals<impl.AtEvent['key'], impl.AtKey> = true;
export const subscribeArg: Equals<Parameters<impl.AtClient['subscribe']>[0], string | undefined> = true;
export const subscribeReturn: Equals<ReturnType<impl.AtClient['subscribe']>, AsyncIterable<impl.AtEvent>> = true;
// @ts-expect-error available is not a kind CollectionEvent declares
export const availableEvent: impl.CollectionEvent = { type: 'available', id: 'i', owner: '@a', availableAt: 1 };
// @ts-expect-error CollectionEvent takes no type parameter
export const genericEvent: impl.CollectionEvent<unknown> = availableEvent;
// @ts-expect-error a notification value is a string
export const binaryValue: impl.AtEvent = { operation: 'update', from: '@a', key: { key: 'k' }, value: new Uint8Array() };
export const itemAddress: ItemAddress = { id: 'i' };
export const unreadableItem: UnreadableItem = { id: 'i', owner: '@a', code: 'COLLECTION_ITEM_UNREADABLE' };
export const whereNoValue: Where = { path: 'n', op: 'isNull' };
export const whereOpValue: WhereOp = 'isNotNull';
type ItemN = impl.Item<{ n: number }>;
type CollN = impl.Collection<{ n: number }>;
type EventOf<T extends impl.CollectionEvent['type']> = Extract<impl.CollectionEvent, { type: T }>;
export const itemId: Equals<ItemN['id'], string> = true;
export const itemOwner: Equals<ItemN['owner'], string> = true;
export const itemType: Equals<ItemN['type'], string> = true;
export const itemData: Equals<ItemN['data'], { n: number }> = true;
export const itemSharedWith: Equals<ItemN['sharedWith'], string[]> = true;
export const itemCreatedAt: Equals<ItemN['createdAt'], number> = true;
export const itemExpiresAt: Equals<ItemN['expiresAt'], number> = true;
export const itemAvailableAt: Equals<ItemN['availableAt'], number | null> = true;
export const listingItems: Equals<impl.Listing<{ n: number }>['items'], ItemN[]> = true;
export const listingUnreadable: Equals<impl.Listing<{ n: number }>['unreadable'], impl.UnreadableItem[]> = true;
export const wherePath: Equals<impl.Where['path'], string> = true;
export const whereOp: Equals<impl.Where['op'], impl.WhereOp> = true;
export const whereValue: Equals<impl.Where['value'], unknown> = true;
export const whereOpType: Equals<impl.WhereOp, '==' | '!=' | '<' | '<=' | '>' | '>=' | 'isNull' | 'isNotNull'> = true;
export const addressOwner: Equals<impl.ItemAddress['owner'], string | undefined> = true;
export const unreadableCode: Equals<impl.UnreadableItem['code'], 'COLLECTION_ITEM_UNREADABLE' | 'COLLECTION_ITEM_TOO_DEEP'> = true;
export const ancestorId: Equals<impl.Ancestor['id'], string> = true;
export const ancestorSubName: Equals<impl.Ancestor['subName'], string> = true;
export const ancestorOwner: Equals<impl.Ancestor['owner'], string | null> = true;
export const updatedId: Equals<EventOf<'updated'>['id'], string> = true;
export const updatedOwner: Equals<EventOf<'updated'>['owner'], string> = true;
export const deletedId: Equals<EventOf<'deleted'>['id'], string> = true; export const deletedOwner: Equals<EventOf<'deleted'>['owner'], string> = true;
export const deletedWasExpired: Equals<EventOf<'deleted'>['wasExpired'], boolean> = true;
export const receiptId: Equals<EventOf<'readReceipt'>['id'], string> = true; export const receiptOwner: Equals<EventOf<'readReceipt'>['owner'], string> = true;
export const receiptFrom: Equals<EventOf<'readReceipt'>['from'], string> = true;
export const receiptReadAt: Equals<EventOf<'readReceipt'>['readAt'], number> = true;
export const subUpdatedId: Equals<EventOf<'subItemUpdated'>['id'], string> = true; export const subUpdatedOwner: Equals<EventOf<'subItemUpdated'>['owner'], string> = true;
export const subUpdatedAncestry: Equals<EventOf<'subItemUpdated'>['ancestry'], impl.Ancestor[]> = true;
export const subDeletedId: Equals<EventOf<'subItemDeleted'>['id'], string> = true; export const subDeletedOwner: Equals<EventOf<'subItemDeleted'>['owner'], string> = true;
export const subDeletedAncestry: Equals<EventOf<'subItemDeleted'>['ancestry'], impl.Ancestor[]> = true;
export const unknownId: Equals<EventOf<'unknown'>['id'], string> = true;
export const unknownOwner: Equals<EventOf<'unknown'>['owner'], string> = true;
export const unknownField: Equals<EventOf<'unknown'>['field'], unknown> = true;
export const createMethod: Equals<CollN['create'], (data: { n: number }, options?: { id?: string; sharedWith?: string[] }) => Promise<ItemN>> = true;
export const createOptions: Equals<Parameters<CollN['create']>[1], { id?: string; sharedWith?: string[] } | undefined> = true;
export const getMethod: Equals<CollN['get'], (address: string | impl.ItemAddress) => Promise<ItemN | null>> = true;
export const listMethod: Equals<CollN['list'], () => Promise<impl.Listing<{ n: number }>>> = true;
export const queryMethod: Equals<CollN['query'], (where: impl.Where[]) => Promise<impl.Listing<{ n: number }>>> = true;
export const updateMethod: Equals<CollN['update'], (address: string | impl.ItemAddress, data: { n: number }) => Promise<ItemN>> = true;
export const shareMethod: Equals<CollN['share'], (address: string | impl.ItemAddress, atSigns: string[]) => Promise<ItemN>> = true;
export const removeMethod: Equals<CollN['remove'], (address: string | impl.ItemAddress, options?: { cascade?: boolean }) => Promise<void>> = true;
export const removeOptions: Equals<Parameters<CollN['remove']>[1], { cascade?: boolean } | undefined> = true;
export const watchMethod: Equals<CollN['watch'], () => AsyncIterable<impl.CollectionEvent>> = true;
export const collectionOptions: Equals<Parameters<impl.AtClient['collection']>[1], { type: string; eventSource?: 'data' | 'notifs' | 'both'; expiration?: number }> = true;

// Each interface must have no member beyond its list in ../surface-lists.ts;
// together with the `satisfies` lists there, which reject a listed name the
// interface lacks, this pins the surface both ways.
type Extra<T, L extends readonly (keyof T)[]> = Exclude<keyof T, L[number]> extends never ? true : false;
export const noExtraBridgeMembers: Extra<Bridge, typeof bridgeMembers> = true;
export const noExtraSessionMembers: Extra<BridgeSession, typeof sessionMembers> = true;
export const noExtraCollectionMembers: Extra<BridgeCollection, typeof collectionMembers> = true;
