# @atsign-foundation/at_client_web

> **Alpha (`0.1.0-alpha.1`).** Not yet published to npm. The API may change between alphas.

Sections below fill in as features land.

atPlatform client for browsers.

## Install

The package is not yet published to npm. Build it from this repository (see [Development](#development)).

## Quickstart

This section will cover a first working session; it is not written yet.

## Closing

This section will cover closing a session; it is not written yet.

## Collections

This section will cover working with collections; it is not written yet.

## Connection status

This section will cover following the connection state; it is not written yet.

## Pairing

This section will cover pairing; it is not written yet.

## Errors

This section will cover how errors are reported; it is not written yet.

## Requirements

This section will cover what the package needs to run; it is not written yet.

## Limits

This section will cover what the package does not do; it is not written yet.

## API reference

The API is documented in the doc comments shipped in the type declarations.

## Development

The package ships a dart2js bundle (the bridge) built from [`packages/at_client_web`](https://github.com/atsign-foundation/at_client_sdk/tree/trunk/packages/at_client_web) in `atsign-foundation/at_client_sdk`. This repository pins one released bridge in `bridge.ref` (a release tag, the bundle's sha256 and the sha256 of the release's manifest); neither file is committed. The copy step strips the bundle's trailing `sourceMappingURL` comment because the release ships no map and the file is renamed to `at_client.js`.

```sh
npm ci                 # from the repository root; the package is an npm workspace
cd packages/at_client_web
npm run ci:prepare     # needs GitHub CLI (gh) 2.68.0 or later, signed in (`gh auth login`, or GH_TOKEN set as CI does); downloads and verifies the pinned bundle and manifest into .bridge/
npm run typecheck && npm run lint && npm test
npm run build          # copies the bundle to dist/dart/at_client.js
```

To build from a bundle you built yourself, set `AT_CLIENT_WEB_BUNDLE=/path/to/at_client_web.js`; the build warns that its checksum is not checked. `npm test` still needs `ci:prepare`, for the release's manifest.
A scheduled workflow opens a pin bump pull request when a newer bridge release exists; CI then runs the full check against it.
