Feature: The build uses only the bridge release pinned in bridge.ref

  bridge.ref names one bridge release and the sha256 of its bundle. ci:prepare
  downloads that release and keeps the bundle only when its checksum and build
  attestation match. The build copies the fetched bundle, or the file named by
  AT_CLIENT_WEB_BUNDLE, into dist/dart/.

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
