# @atsign-foundation/at_client_web

> **Alpha (`0.1.0-alpha.1`).** Not yet published to npm. The API may change between alphas.

atPlatform client for browsers.

- Open a session from an atSign's `.atKeys` document and follow the connection status.
- Send notifications to other atSigns.
- Receive notifications.
- Work with collections.

## Install

The package is not yet published to npm. Build it from this repository (see [Development](#development)).

The package is ESM and ships its own types. Its dart2js bundle sits at `dist/dart/at_client.js` and is injected as a script when no bridge is installed yet, so `dist/` must be served beside the module.

## Quickstart

```ts
import { AtClient } from '@atsign-foundation/at_client_web';

const client = await AtClient.create({
  atSign: '@alice',
  namespace: 'myapp',
  keys: atKeysDocument, // the .atKeys JSON, as a string or a parsed object
});

client.onStatus((status) => console.log(status));

async function listen() {
  for await (const event of client.subscribe()) {
    console.log(event.operation, event.key);
    break; // leaving the loop unsubscribes
  }
}

void listen().catch((error) => console.error(error));

// later, when the app is done
await client.close();
```

| Option | Meaning |
|---|---|
| `atSign` | The atSign the keys belong to. Must start with `@`, with no whitespace or `:`; passed to the bridge unchanged, not normalised by JS |
| `namespace` | Required. The namespace the session works in. The bridge lower-cases it; it may hold only letters, digits and _ |
| `keys` | Required. The `.atKeys` document |
| `rootDomain` | Optional `host[:port]` of the root server. Passed through unchanged; default `root.atsign.org` |

Send another atSign a notification with `client.notify({ key: 'greeting', sharedWith: '@bob' }, 'hi')`.

`notify` takes a `NotifyKey` and sends it as atKey text — `[@recipient:]name[.namespace]@owner` — built from the session's namespace and atSign, both lowercased. It resolves `true` when the notification was delivered and `false` when delivery was not confirmed; a notification reported `false` may still arrive. `sharedWith` is required; the namespace is the key's own, or the session's unless `noNamespace` is `true`; the owner is always the session's atSign. A field is checked locally for delimiters and shape: a name with `@`, `:`, whitespace or an ASCII control character or a leading or trailing dot, a `sharedWith` that is not `@` followed by characters other than `@`, `:` and whitespace, a `namespace` that is not one word when `noNamespace` is not `true`, a `sharedBy` other than the session atSign as passed to `create`, ignoring case, or a truthy `public` or `cached` flag rejects locally with `invalid_argument` naming `NotifyKey.<field>`; a key the bridge refuses for another reason rejects `bad_key`. The value must be a string.
The `namespace` option is the namespace of keys that give none: a key's own `namespace` wins, and `noNamespace` sends the key with none only when it is `true`.
`notify` rejects `offline` when it cannot reach the atServer, `timeout` when the outcome is not known in time (the notification may still arrive), and `bad_key` when the bridge refuses the key text.

`subscribe(regex?)` registers when called, buffers up to 4096 events and stream errors, and ends when you leave the loop with `break` or `return`, call the iterator's `return()`, or call `close()`; a stream error thrown out of a `for await` loop does not end the subscription. On overflow the subscription ends, buffered events are discarded, and `next()` rejects with `AtError('overflow')`; subscribe again to resume. Events and stream errors arrive from `next()` in arrival order, so an error can follow or precede buffered events; each rejects one `next()` and the stream carries on. The bridge drops a notification whose key is malformed, does not match this subscription or sender, or is addressed to another recipient, and drops echoes of sends that were reported delivered, remembering the last 1024 ids; a send reported `false` may be delivered back to you. Each event's key owner (`sharedBy`) is the verified sender (`event.from`), not the owner spelled in the key text; a notification whose `from` is not an `@atSign` is skipped. The bridge sends an event's `value`, when present, as a string and its `key` with the name and atSigns in lowercase. Without `regex` it matches the client's namespace, lowercased; an empty regex is passed through and matches every namespace. A `regex` the bridge refuses throws `AtError('invalid_argument')`. Each event carries an `AtKey`.

**Notifications sent while the tab is closed or reloading are never delivered.** Listening starts with the first `subscribe` of an open session, or its first `collection()` whose `eventSource` is not `data`. Once listening has started, a notification that arrives while no subscription is open is not delivered later.

## Closing

| Call | Resolves |
|---|---|
| `close()` | nothing. Closes the bridge session once; every call — concurrent or later, success or failure — returns the same promise, so a close that failed keeps rejecting instead of reporting success |

`close()` also ends every open `subscribe` iterator.
`close()` also ends every open `watch`.

## Collections

```ts
type Task = { title: string; done: boolean };

const tasks = await client.collection<Task>('tasks', { type: 'task', eventSource: 'both' });

const item = await tasks.create({ title: 'ship', done: false }, { sharedWith: ['@bob'] });
await tasks.get(item.id);
await tasks.list();
await tasks.query([{ path: 'done', op: '==', value: false }]);
await tasks.update(item.id, { title: 'ship', done: true });
await tasks.share(item.id, ['@carol']);
await tasks.remove(item.id);

async function watchTasks() {
  for await (const event of tasks.watch()) {
    console.log(event.type, event.id, event.owner); // 'unknown' covers event kinds this version does not know
  }
}

void watchTasks().catch((error) => console.error(error));
```

| Call | Resolves |
|---|---|
| `create(data, opts?)` | the created `Item<T>` |
| `get(idOrAddress)` | the `Item<T>`, or `null` |
| `list()` / `query(where)` | `{ items, unreadable }`; records this device cannot read are listed in `unreadable`; a read that fails in transit rejects `COLLECTION_FAILED` |
| `update(idOrAddress, data)` / `share(idOrAddress, atSigns)` | the updated `Item<T>` |
| `remove(idOrAddress, opts?)` | nothing |
| `watch()` | an `AsyncIterable<CollectionEvent>`. Each event's `type` is one of `updated`, `deleted`, `readReceipt`, `subItemUpdated`, `subItemDeleted` or `unknown` — the kinds the pinned bridge can deliver; an event of any other kind arrives as `unknown` with the other fields the bridge sent (for a kind the bridge does not know, type, id and owner). The `updated` event carries the type, id and owner only, so `get` the item to read it |

A `watch` buffers up to 4096 events and stream errors, and ends the same way as a subscription on overflow and on `close`. An event that is not an object (`null` and arrays included) rejects one `next()` with `AtError` code `internal`, and the watch goes on. `eventSource` in `collection()` picks what `watch` follows: `data`, `notifs` or `both` (the default); a write made through the same collection is delivered with any of them; with `both` one change can arrive twice.

Item `data` is an object with no prototype, and so are the objects nested in it, so a field named `__proto__` or `toString` is data; `{ ...item.data }` gives a plain object with the same fields. Items you create expire after 7 days unless the `expiration` option (milliseconds) says otherwise.
A value of the wrong type or shape, or an address `owner` that is not an atSign, rejects `invalid_argument`; a well-formed value the collection refuses, or a `where` clause whose path, operator or value it refuses, rejects `COLLECTION_INVALID_ARGUMENT`.
Collection names and item ids are lowercased. A new item id is 1 to 64 characters of a-z, 0-9, `-` and `_`, starting with a letter or digit. A name takes ASCII letters and digits, `-`, `_`, single inner dots, `'`, `"`, `*`, and certain symbols and emoji; other characters may be refused. Reopening a namespace with another type, or the same `eventSource` with another expiration, rejects `COLLECTION_INVALID_ARGUMENT`.

Writes to the same item made through one client run one at a time. Writes from different tabs or devices are not coordinated and raise no conflict error, so one can silently overwrite another, a recipient's copy can end up different from yours, and a removed item can come back. Here a write is `update`, `share`, `remove`, or `create` with your own id.

## Connection status

`client.status` is the latest state; `client.onStatus(cb)` reports each change and returns an `off` function. A listener that is not a function throws `AtError('invalid_argument')` synchronously and registers nothing.

| State | Meaning |
|---|---|
| `connecting` | Opening the connection |
| `connected` | Online |
| `waiting:network` | The browser is offline |
| `waiting:server` | The atServer cannot be reached |
| `waiting:auth` | The atServer refused the login |

The client reconnects by itself; there is no `retry()`.

## Pairing

On a session opened with the atSign's primary keys, or with an enrollment holding `__manage` (rw): `otp()`, `pendingEnrollments()`, `approve(id)`, `deny(id)`. They reject `unsupported` otherwise; an id that is not pending rejects `enrollment_denied`.

## Errors

A call returning a promise rejects with an `AtError`; `onStatus` throws one synchronously, and `status` is a plain getter. Branch on `error.code`, never on the message.
`subscribe` also throws one synchronously; a `regex` the bridge refuses throws `invalid_argument`, not a rejected promise.
A collection's `watch` throws one synchronously too.
Collection failures may also carry `id`, `owner`, `kind` and `failures`.

The set of codes is open: a later release may add codes. Give every `switch` or `if` chain on `error.code` a default branch for codes it does not list. A code this release does not know is reported as `internal`.

| `code` | Meaning |
|---|---|
| `pkam_refused` | The atServer refused this enrollment's login |
| `offline` | The client did not come online, or a `notify` could not reach the atServer |
| `timeout` | The outcome of a `notify` was not known in time (the notification may still arrive), or the bridge bundle did not download and install within 60 s. On that expiry the script is removed and the next `create` loads the bundle again |
| `notify_failed` | Sending the notification failed |
| `onboarding_incomplete` | The enrollment started but did not finish |
| `enrollment_denied` | The enrollment did not complete: it was denied, the id is not pending, the atServer refused the call, or it failed locally |
| `enrollment_in_flight` | `approve` or `deny` named an id whose decision is already in flight; nothing was sent |
| `enrollment_conveyance_failed` | Approval succeeded on the atServer, but conveying the keys failed |
| `closed` | The client is closed; the message is `the session is closed` |
| `unsupported` | Not a browser, not a secure context, a pairing call without `__manage`, or a key type the bridge cannot use at `create` |
| `storage_failed` | The browser storage failed |
| `already_open` | The atSign is already open as this enrollment in this page, or its store is held by another client |
| `bad_key` | The keys are not valid JSON or not a usable `.atKeys` document, including a `.atKeys` file the SDK writes whose self-encrypted key fields cannot be decrypted (no `selfEncryptionKey`, one that is not a base64 string or not 16 or 32 bytes, or a field that does not decrypt to a key; the message names the field or `selfEncryptionKey`, never key text), or the bridge refused a `notify` key text, or a received notification whose key parts are missing or malformed rejects that `next()`. Any of the four RSA key fields over 16384 characters, plain or self-encrypted, is refused with `bad_key`. So is a `selfEncryptionKey` over 64 characters when a field needs decrypting. |
| `invalid_argument` | A caller mistake: a malformed argument or `atSign`, a `notify` key with a locally refused field, an invalid `subscribe` regex, `create`'s options being `null` or not an object, the passkey options, a missing or invalid `namespace`, or missing or mistyped `keys`. The message names the parameter or field, never its value |
| `internal` | Anything else, including a bundle that could not be fetched or did not install the bridge |
| `overflow` | A subscription or a `watch` buffered more than 4096 events or stream errors; it ended and its buffer was discarded |
| `COLLECTION_*` | Collection failures: `INVALID_ARGUMENT`, `ITEM_NOT_FOUND`, `ITEM_NOT_OWNER`, `ITEM_ALREADY_EXISTS`, `ITEM_HAS_SUB_ITEMS`, `ITEM_UNREADABLE`, `ITEM_TOO_DEEP`, `TYPE_MISMATCH`, `ITEM_WRONG_TYPE`, `PARTIAL_FAILURE`, `FAILED` |

After `close`, `onStatus` throws `AtError('closed')` synchronously and `otp`, `pendingEnrollments`, `approve` and `deny` reject with `AtError('closed')`. `close()` returns the same promise, and `status` still returns the last state.
`notify` after `close` also rejects with `AtError('closed')`.
`subscribe` after `close` also throws it synchronously.
A collection's `watch` after `close` also throws it synchronously.
`collection` and the collection operations other than `watch` reject with `AtError('closed')` after `close`.

## Requirements

- **A secure context.** HTTPS (or `localhost`). `create` outside one rejects `unsupported`, as does any non-browser runtime.
- **A strict CSP works.** The bundle is plain JavaScript (compiled with dart2js): it needs no `'wasm-unsafe-eval'` and no `'unsafe-eval'`. `script-src 'self'` serves the bundle from your origin; `connect-src` must allow `https:` and `wss:` because the atServer's host comes from a root lookup at run time.
- **One bridge per page.** The bundle installs a single bridge on the page's global object and the package reuses it, so any script on the page can reach it. Do not run untrusted script on that page.
- **The bundle loads relative to the module URL.** `dist/dart/at_client.js` is injected by a `<script>` whose URL is resolved from `import.meta.url`, so it must stay beside `dist/index.js`. Vite pre-bundles dependencies and would move the module away from it; exclude the package:

  ```ts
  // vite.config.ts
  export default defineConfig({
    optimizeDeps: { exclude: ['@atsign-foundation/at_client_web'] },
  });
  ```

## Limits

- Keys come from a `.atKeys` document: the `.atKeys` file the SDK writes, or the plain JSON. Each of the four RSA key fields present is base64 of a DER SEQUENCE, or encrypted under the document's `selfEncryptionKey`; `selfEncryptionKey` and `apkamSymmetricKey` are raw AES keys. `create` decrypts the four self-encrypted key fields in the browser with WebCrypto, under the `selfEncryptionKey` beside them (16 or 32 bytes; a 24-byte key is rejected). Passphrase-protected `.atKeys` files are not supported yet.
- The connection status is classified when the connection changes state. The bridge listens to the browser online/offline events and emits when the status they give differs from the last one.
- No passkey sign-in, onboarding or enrollment of new browsers.
- Browser only; there is no Node runtime.

## API reference

The API is documented in the doc comments shipped in the type declarations.

## Development

The package ships a dart2js bundle (the bridge) built from [`packages/at_client_web`](https://github.com/atsign-foundation/at_client_sdk/tree/trunk/packages/at_client_web) in `atsign-foundation/at_client_sdk`. This repository pins one released bridge in `bridge.ref` (a release tag, the bundle's sha256 and the sha256 of the release's manifest); neither file is committed. The copy step strips the bundle's trailing `sourceMappingURL` comment because the release ships no map and the file is renamed to `at_client.js`.

Install the workspace and fetch the pinned bridge first, as described in the [repository README](https://github.com/atsign-foundation/at_js#development). Then, from `packages/at_client_web`:

```sh
npm run typecheck && npm run lint && npm test
npm run build   # copies the bundle to dist/dart/at_client.js
npx playwright install chromium && npm run e2e
```

`E2E_PORT` sets the e2e server's port (default 4173). An empty value counts as unset, and anything but a whole number from 0 to 65535 is an error. The server appends run records to `e2e/runs/`, or to `E2E_RUNS_DIR`. One server process is the only writer of a run file, so servers running at the same time need separate `E2E_RUNS_DIR` values.

To build from a bundle you built yourself, set `AT_CLIENT_WEB_BUNDLE=/path/to/at_client_web.js`; the build warns that its checksum is not checked. `npm test` still needs the fetched bridge, for the release's manifest. `npm pack` and `npm publish` fail while `AT_CLIENT_WEB_BUNDLE` is set to a non-empty value. A refused `npm pack` leaves that bundle in `dist/` until the next build.
A scheduled workflow opens a pin bump pull request when a newer bridge release exists; CI then runs the full check against it.
