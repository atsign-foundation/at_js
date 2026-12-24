# Threats: forgery, impersonation, replay, race and DoS do not apply: these
# tests compare the package's constants with a committed file, at test time.

Feature: The error codes and bridge types match the committed bridge manifest

  AtError is the error the package reports: an Error with a code and optional
  details. The package's codes and the bridge interfaces it declares equal
  those in the committed bridge-manifest.json.
  fetch-bridge refuses a pinned release whose manifest differs from it.

  Scenario: an AtError is an Error carrying its code and the details it is given
    Given a code and details with an id, an owner, a kind and failures
    When an AtError is made from them
    Then it is an Error named AtError with that message, code and details

  Scenario: an AtError without details leaves its detail fields undefined
    Given only a message and a code
    When an AtError is made
    Then its id, owner, kind and failures are undefined

  Scenario: error codes equal the committed bridge manifest
    Given the committed bridge-manifest.json
    When the package's codes are compared with its errorCodes and collectionErrorCodes
    Then they are equal, overflow aside

  Scenario: bridge interfaces equal the manifest surface
    Given the committed bridge-manifest.json
    When the declared bridge members are compared with its surface
    Then each interface has the same members
