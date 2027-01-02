Feature: The build uses only the bridge release pinned in bridge.ref

  bridge.ref names one bridge release, the sha256 of its bundle and the sha256
  of its bridge-manifest.json. ci:prepare downloads both into .bridge/ and keeps
  them only when each one's checksum and build attestation match. The build
  copies the fetched bundle, or the file named by AT_CLIENT_WEB_BUNDLE, into
  dist/dart/.

  # Threats: forgery -- each file's sha256 is pinned and its build attestation
  # is verified, and neither is kept unless both pass.

  Scenario: fetch-bridge rejects a bundle whose sha256 differs from bridge.ref before attesting it
    Given a pinned bridge.ref and a downloaded bundle whose sha256 differs
    When the bridge is fetched with an injected runner
    Then it throws a checksum mismatch without attesting the bundle and leaves neither file

  Scenario: fetch-bridge refuses a release manifest whose sha256 differs from bridge.ref
    Given existing bridge files and a release whose bridge-manifest.json differs from the pinned one
    When the bridge is fetched with an injected runner
    Then it throws a checksum mismatch without attesting the manifest and leaves neither file

  Scenario: fetch-bridge places neither file when an attestation fails
    Given existing bridge files and a release whose bundle or manifest fails its attestation check
    When the bridge is fetched with an injected runner
    Then it throws naming the gh command and leaves neither file

  Scenario: fetch-bridge keeps both files when it refuses gh
    Given existing bridge files and a gh that cannot run or lacks an attestation flag
    When the bridge is fetched with an injected runner
    Then it throws before any download and leaves both files as they were

  Scenario: copy-bundle rejects a fetched bundle whose sha256 differs from bridge.ref
    Given a fetched bundle whose sha256 differs from the pinned one
    When the build verifies its source
    Then it throws a checksum mismatch naming npm run ci:prepare and the bundle is removed

  # A publish from the package directory runs the lifecycle scripts: it checks
  # the inputs (the pin and the fetched bundle), rebuilds and verifies dist
  # before packing.

  Scenario: the publish guard and verify-dist refuse when AT_CLIENT_WEB_BUNDLE is set
    Given AT_CLIENT_WEB_BUNDLE names a local bundle
    When the publish guard runs, and verify-dist runs on a built dist
    Then each refuses and names AT_CLIENT_WEB_BUNDLE
    And verify-dist leaves dist/dart/at_client.js in place

  Scenario: the publish guard names ci:prepare when .bridge is missing or its sha differs from bridge.ref
    Given no fetched bundle, or one whose sha256 differs from bridge.ref
    When the publish guard runs
    Then it refuses with a message naming npm run ci:prepare

  Scenario: verify-dist refuses a dist bundle that is not the stripped verified bridge
    Given a dist bundle that still carries its sourceMappingURL comment, or that adds a newline to the stripped bridge
    When verify-dist runs
    Then it refuses; the stripped bridge passes
    And verify-dist leaves dist/dart/at_client.js in place

  Scenario: verify-dist exits 1 on a tampered dist without --publish-guard
    Given a dist bundle that is not the stripped verified bridge
    When scripts/verify-dist.mjs is run without --publish-guard
    Then it exits 1 and says the bundle is not the stripped verified bridge
    And with the stripped bridge it exits 1 when AT_CLIENT_WEB_BUNDLE is set, and 0 otherwise

  Scenario: a failed check leaves the fetched bundle in place
    Given a fetched bundle whose sha256 differs from bridge.ref
    When the publish guard runs
    Then it refuses with a checksum mismatch and the bundle is still there

  Scenario: package.json runs build and verify-dist on prepack and the publish guard on prepublishOnly
    Given the package manifest
    When its scripts are read
    Then prepack builds and verifies and prepublishOnly runs only the publish guard

  Scenario: package.json defines pack:check for CI
    Given the package manifest
    When its scripts are read
    Then pack:check runs npm pack --dry-run

  Scenario: the package exports its package.json
    Given the package manifest
    When a consumer resolves @atsign-foundation/at_client_web/package.json
    Then the export is declared and the consumer resolves it
    And the map has no other entry, so ./dist/dart/at_client.js fails with ERR_PACKAGE_PATH_NOT_EXPORTED

  Scenario: verify-dist refuses a dist built from a fetched bundle that does not match bridge.ref
    Given a fetched bundle whose sha256 differs from bridge.ref, and a built dist
    When verify-dist runs
    Then it refuses with a checksum mismatch

  Scenario: the root export names files the build produces and DIST_FILES checks
    Given the package manifest
    When its "." export is read
    Then types is ./dist/index.d.ts and default is ./dist/index.js
    And the build configuration emits both from src, and DIST_FILES lists both
