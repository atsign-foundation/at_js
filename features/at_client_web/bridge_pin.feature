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
