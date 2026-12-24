# @atsign-foundation/at_client_web

> **Alpha (`0.1.0-alpha.1`).** Not yet published to npm. The API may change between alphas.

atPlatform client for browsers.

## Install

The package is not yet published to npm. Build it from this repository (see [Development](#development)).

## API reference

The API is documented in the doc comments shipped in the type declarations.

## Development

The package ships a dart2js bundle (the bridge) built from [`packages/at_client_web`](https://github.com/atsign-foundation/at_client_sdk/tree/trunk/packages/at_client_web) in `atsign-foundation/at_client_sdk`. This repository pins one released bridge in `bridge.ref` (a release tag and the bundle's sha256); the bundle is not committed. The copy step strips the bundle's trailing `sourceMappingURL` comment because the release ships no map and the file is renamed to `at_client.js`.

```sh
npm ci                 # from the repository root; the package is an npm workspace
cd packages/at_client_web
npm run ci:prepare     # needs the GitHub CLI (gh); downloads and verifies the pinned bundle into .bridge/
npm run typecheck && npm run lint && npm test
npm run build          # copies the bundle to dist/dart/at_client.js
```

To use a bundle you built yourself, set `AT_CLIENT_WEB_BUNDLE=/path/to/at_client_web.js` instead of running `ci:prepare`.
A scheduled workflow opens a pin bump pull request when a newer bridge release exists; CI then runs the full check against it.
