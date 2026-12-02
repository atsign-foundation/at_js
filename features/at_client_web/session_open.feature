# Threats: impersonation is the only surface here: the session atSign is the
# only owner ever composed, and the bridge re-canonicalises it. Forgery,
# replay, race and DoS do not apply to a synchronous option check. Decrypting a
# registrar .atKeys file is local, with the key the file carries: it makes no
# integrity claim, so forgery and replay do not apply there either.

Feature: A browser opens an atSign session only where it safely can

  AtClient.create opens a session from an atSign's .atKeys document, or
  signs in with a platform passkey. It checks the page and the options
  before the Dart bundle is loaded, and rejects with an AtError whose code
  says why. Passkey sign-in is an option of create; the package has no
  separate passkey entry points.

  Scenario: passes the atSign, namespace and keys to the bridge
    Given a secure page
    When create is called with atSign, namespace and keys
    Then the bridge is asked to open the session with exactly those values

  Scenario: passes any rootDomain through
    Given a secure page
    When create is called with a rootDomain
    Then the bridge receives it unchanged

  Scenario: a missing or non-string atSign rejects invalid_argument before loading the bridge
    Given a secure page
    When create is called with an atSign that is not a non-empty string
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.atSign
    And the Dart bundle has not been loaded

  Scenario: create with an atSign that does not start with @ rejects invalid_argument before loading the bridge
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

  Scenario: a non-secure context rejects unsupported
    Given a page that is not a secure context
    When create is called
    Then it rejects with AtError code unsupported
    And the Dart bundle has not been loaded

  Scenario: has no passkey entry points
    Given the AtClient class
    Then it has no onboard, enroll or prfSupported

  Scenario: create(null) rejects with invalid_argument
    Given a secure page
    When create is called with null
    Then it rejects with AtError code invalid_argument
    And the Dart bundle has not been loaded

  Scenario: create with non-object options rejects with invalid_argument
    Given a secure page
    When create is called with a string, a number or an array
    Then each rejects with AtError code invalid_argument
    And the Dart bundle has not been loaded

  Scenario: create lowercases the namespace for the client but not for the bridge
    Given a secure page
    When create is called with the namespace Tally and the client sends a notification
    Then the bridge was opened with Tally
    And the notification key is under the namespace tally

  Scenario: create lowercases the session atSign for the client but not for the bridge
    Given a secure page
    When create is called with the atSign @Alice and the client sends a notification
    Then the bridge was opened with @Alice
    And the notification key is under @alice

  Scenario: create passes a dotted or mixed-case atSign to the bridge unchanged
    Given a secure page
    When create is called with the atSign @Bob.Smith
    Then the bridge is asked to open the session with @Bob.Smith

  Scenario: passkey create forwards the passkey options to the bridge
    Given a secure page
    When create is called with passkey true, an rpId and an rpName
    Then the bridge is asked to open the session with exactly those values

  Scenario: passkey true without rpId or rpName rejects invalid_argument naming the option
    Given a secure page
    When create is called with passkey true and no rpId or rpName
    Then it rejects with AtError code invalid_argument
    And the message names the missing option
    And the Dart bundle has not been loaded

  Scenario: keys with passkey true reject invalid_argument before loading the bridge
    Given a secure page
    When create is called with keys and passkey true
    Then it rejects with AtError code invalid_argument
    And the message names AtClientOptions.keys
    And the Dart bundle has not been loaded

  Scenario: a registrar .atKeys file with self-encrypted fields hands the bridge the decrypted document
    Given a secure page
    And a .atKeys file whose key fields are self-encrypted under its selfEncryptionKey
    When create is called with that file as keys
    Then the bridge is asked to open the session with the decrypted document
    And a string file reaches the bridge as a string and an object as a new object

  Scenario: a plain .atKeys document is passed through unchanged
    Given a .atKeys document whose key fields are not encrypted
    When it is read
    Then the same document is returned

  Scenario: an encrypted field that cannot be decrypted rejects bad_key naming the field and no key text
    Given a secure page
    When create is called with a .atKeys file whose field has the wrong key, bad padding or is not a key
    Then it rejects with AtError code bad_key
    And the message names the field
    And the message holds no key text

  Scenario: a 24-byte selfEncryptionKey rejects bad_key as not supported
    Given a .atKeys file whose selfEncryptionKey is 24 bytes
    When it is read
    Then it rejects with AtError code bad_key
    And the message says 24-byte keys are not supported

  Scenario: a keys document whose getter throws rejects bad_key, not internal
    Given a secure page
    When create is called with keys whose getter throws
    Then it rejects with AtError code bad_key
    And the message holds none of the thrown text
    And the bridge is not reached
