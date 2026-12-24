Feature: The build uses only the bridge release pinned in bridge.ref

  bridge.ref names one bridge release and the sha256 of its bundle. ci:prepare
  downloads that release and keeps the bundle only when its checksum and build
  attestation match. It also downloads the release's bridge-manifest.json,
  attests it and requires it to be byte-equal to the committed copy. The build
  copies the fetched bundle, or the file named by AT_CLIENT_WEB_BUNDLE, into
  dist/dart/.

  Scenario: fails with a clear message while the pin is unset
    Given a bridge.ref whose tag is unset
    When it is parsed
    Then it throws a message saying the pin is not set

  Scenario: rejects a mismatch and deletes the file
    Given a downloaded bundle whose sha256 differs from the pinned one
    When the download is verified
    Then it throws a checksum mismatch and the file is removed

  Scenario: prefers AT_CLIENT_WEB_BUNDLE when set
    Given AT_CLIENT_WEB_BUNDLE names a bundle
    When the build picks its source
    Then it uses that bundle rather than the fetched one

  Scenario: points at ci:prepare when nothing is there
    Given no override and no fetched bundle
    When the build picks its source
    Then it throws a message telling the caller to run npm run ci:prepare

  Scenario: copy-bundle accepts a fetched bundle whose sha256 matches bridge.ref
    Given a fetched bundle whose sha256 is the pinned one
    When the build verifies its source
    Then it uses the fetched bundle

  Scenario: copy-bundle rejects a fetched bundle whose sha256 differs from bridge.ref
    Given a fetched bundle whose sha256 differs from the pinned one
    When the build verifies its source
    Then it throws a checksum mismatch and the bundle is removed

  Scenario: copy-bundle skips the checksum when AT_CLIENT_WEB_BUNDLE is set
    Given AT_CLIENT_WEB_BUNDLE names a bundle
    When the build verifies its source
    Then it uses that bundle without checking its sha256

  Scenario: fetch-bridge pins the source ref and denies self-hosted runners
    Given the fetched bundle
    When the attestation check is built
    Then it names the release workflow, the trunk source ref and denies self-hosted runners

  Scenario: parseBridgeRef accepts a version tag and rejects a sha tag
    Given a bridge.ref whose tag is at_client_web-bridge-0.1.0 or at_client_web-bridge-1.2.3-rc.1
    When it is parsed
    Then it returns the tag and the checksum
    And a tag ending in twelve hex digits, a tag with a leading v, build metadata, a leading zero, trailing text or the wasm infix is rejected

  # Threats: forgery -- attestation stays mandatory, and a gh that cannot attest
  # fails closed instead of skipping the check; impersonation -- the signer
  # workflow and source ref are pinned literals, never taken from the release.

  Scenario: fetch-bridge names a missing gh and the minimum version
    Given no working gh on PATH
    When the bridge is fetched
    Then it fails naming gh 2.49.0 or later and downloads nothing

  Scenario: fetch-bridge names a gh without the attestation command
    Given a gh version 2.46.0 without an attestation command
    When the bridge is fetched
    Then it fails naming that version, the attestation command and the minimum version

  Scenario: fetch-bridge names attestation flags this gh lacks
    Given a gh whose attestation help omits a flag the check passes
    When the bridge is fetched
    Then it fails naming the missing flag

  Scenario: fetch-bridge runs the attestation check with the pinned signer workflow
    Given a pinned bridge.ref and a download that matches its sha256
    When the bridge is fetched with an injected runner
    Then it attests the file against the literal signer workflow, refs/heads/trunk and denies self-hosted runners

  # Forgery -- a release manifest is attested and must equal the committed copy,
  # so a change in the error codes or bridge surface lands as a reviewed diff.

  Scenario: fetch-bridge accepts a release manifest byte-equal to the committed copy and attests it
    Given a pinned bridge.ref and a release whose bridge-manifest.json equals the committed copy
    When the bridge is fetched with an injected runner
    Then it attests the bundle and the manifest and returns the bundle's path

  Scenario: fetch-bridge refuses a release manifest that differs from the committed copy
    Given a release whose bridge-manifest.json differs from the committed copy
    When the bridge is fetched with an injected runner
    Then it attests the manifest, throws that the manifest from the tag differs from the committed copy and removes the fetched bundle

  Scenario: fetch-bridge fails when any of its four gh calls exits non-zero
    Given a pinned bridge.ref and a release whose downloads write their assets
    When the bridge is fetched with an injected runner whose gh call exits non-zero
    Then it throws naming that gh command and its exit code, makes no later call and removes the fetched bundle

  Scenario: fetch-bridge rejects a bundle whose sha256 differs from bridge.ref before attesting it
    Given a pinned bridge.ref and a downloaded bundle whose sha256 differs
    When the bridge is fetched with an injected runner
    Then it throws a checksum mismatch without attesting the bundle and removes it
