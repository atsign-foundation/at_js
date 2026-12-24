# Threats: impersonation is the only surface here: the atSign is passed to the
# bridge, which validates and re-canonicalises it. Forgery, replay, race and DoS do not apply to the option checks.
#
# Closing: concurrent closes share one bridge close; a failed close stays failed and is never replayed as success; every caller gets the same promise.

Feature: A browser opens an atSign session only where it safely can

  AtClient.create opens a session from an atSign's .atKeys document. It
  checks the page and the options before the Dart bundle is loaded, and
  rejects with an AtError whose code says why. The package has no passkey
  entry points. close ends the bridge session once and hands every call the
  same promise.

  Scenario: passes the atSign, namespace and keys to the bridge
    Given a secure page
    When create is called with atSign, namespace and keys, as text, empty text or an object
    Then the bridge is asked to open the session with exactly those values, the same object for object keys

  Scenario: passes any rootDomain through
    Given a secure page
    When create is called with a rootDomain, including an empty one
    Then the bridge receives it unchanged

  Scenario: a missing or non-string atSign rejects invalid_argument before loading the bridge
    Given a secure page
    When create is called with an atSign that is not a non-empty string
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.atSign
    And the Dart bundle has not been loaded

  Scenario: create with a malformed atSign rejects invalid_argument before loading the bridge
    Given a secure page
    When create is called with an atSign that is alice, a bare @, or has whitespace or a colon
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.atSign
    And the Dart bundle has not been loaded

  Scenario: a missing namespace rejects invalid_argument before loading the bridge
    Given a secure page
    When create is called without a namespace
    Then it rejects with AtError code invalid_argument
    And the Dart bundle has not been loaded

  Scenario: a non-string namespace rejects invalid_argument before loading the bridge
    Given a secure page
    When create is called with a namespace that is not a non-empty string
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.namespace
    And the Dart bundle has not been loaded

  Scenario: missing or mistyped keys reject invalid_argument naming keys before loading the bridge
    Given a secure page
    When create is called with keys missing, null, a number, a boolean or an array
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.keys
    And the Dart bundle has not been loaded

  Scenario: passkey sign-in options reject invalid_argument before loading the bridge
    Given a secure page
    When create is called with passkey, rpId or rpName, even when passkey is undefined or false
    Then it rejects with AtError code invalid_argument
    And the message says passkey sign-in is not supported in v1
    And the Dart bundle has not been loaded

  Scenario: a non-secure context rejects unsupported
    Given a page that is not a secure context, does not say whether it is, or has no window
    When create is called, with options or with null
    Then it rejects with AtError code unsupported
    And the Dart bundle has not been loaded

  Scenario: has no passkey entry points
    Given the AtClient class and its prototype
    Then neither has onboard, enroll or prfSupported

  Scenario: create(null) rejects with invalid_argument
    Given a secure page
    When create is called with null
    Then it rejects with AtError code invalid_argument and the message AtClientOptions: must be an object
    And the Dart bundle has not been loaded

  Scenario: create with non-object options rejects with invalid_argument
    Given a secure page
    When create is called with a string, a number or an array
    Then each rejects with AtError code invalid_argument and the message AtClientOptions: must be an object
    And the Dart bundle has not been loaded

  Scenario: create lowercases the namespace for the client but not for the bridge
    Given a secure page
    When create is called with the namespace Tally and the client sends a notification
    Then the bridge is asked to open the session with namespace Tally
    And notify sends @bob:k.tally@alice

  Scenario: create lowercases the session atSign for the client but not for the bridge
    Given a secure page
    When create is called with the atSign @Alice and the client sends a notification
    Then the bridge is asked to open the session with @Alice
    And notify sends @bob:k.tally@alice

  Scenario: create passes a dotted or mixed-case atSign to the bridge unchanged
    Given a secure page
    When create is called with the atSign @Bob.Smith
    Then the bridge is asked to open the session with @Bob.Smith

  Scenario: close twice closes the bridge session once
    Given an open client
    When close is called twice, the second after the first resolves
    Then the bridge session is closed once

  Scenario: a failed close rejects again on every retry and closes the bridge session once
    Given an open client whose bridge close rejects with { code: 'internal', message }
    When close is called twice
    Then each call rejects with AtError code internal
    And the bridge session is closed once
    And otp rejects with AtError code closed without calling the bridge

  Scenario: concurrent close calls share one bridge close
    Given an open client whose bridge close has not finished
    When close is called twice before the first finishes
    Then both calls return the same promise and resolve when the bridge close finishes
    And the bridge session is closed once
    And otp called before the close finishes rejects with AtError code closed without calling the bridge
