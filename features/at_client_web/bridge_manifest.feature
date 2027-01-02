# Threats: forgery, impersonation, replay, race and DoS do not apply: these
# tests compare the package's constants with a local file, at test time; how
# that file is verified is specified in bridge_pin.feature.

Feature: The error codes and bridge types match the pinned release's manifest

  The package's codes and the bridge interfaces it declares equal those in the
  pinned release's manifest, which ci:prepare places in .bridge/. Without that
  file, or with one whose sha256 is not the one in bridge.ref, these tests fail.

  Scenario: error codes equal the pinned release's manifest
    Given the pinned release's manifest
    When the package's codes are compared with its errorCodes and collectionErrorCodes
    Then they are equal, overflow aside

  Scenario: bridge interfaces equal the manifest surface
    Given the pinned release's manifest
    When the declared bridge members are compared with its surface
    Then each interface has the same members

  Scenario: the manifest check refuses a manifest whose sha256 differs from bridge.ref
    Given a .bridge/ manifest left from another pin
    When the tests read it
    Then they fail naming npm run ci:prepare
