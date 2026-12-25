# Threats: impersonation is the only surface here: the atSign is passed to the
# bridge, which validates and re-canonicalises it. Forgery, replay, race and DoS do not apply to the option checks.
# Decrypting the `.atKeys` file the SDK writes is local, with the key the file carries, so
# forgery and replay do not apply there either.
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

  Scenario: the .atKeys file the SDK writes with self-encrypted fields hands the bridge the decrypted document
    Given a secure page
    And a .atKeys file whose key fields are self-encrypted under its selfEncryptionKey
    When create is called with that file as keys
    Then the bridge is asked to open the session with the decrypted document, as text

  Scenario: an encrypted object document reaches the bridge decrypted, as a new object
    Given a secure page
    And a .atKeys document object whose key fields are self-encrypted under its selfEncryptionKey
    When create is called with it as keys
    Then the bridge is asked to open the session with the decrypted document as a new object

  Scenario: a plain .atKeys document is passed through unchanged
    Given a .atKeys document whose key fields are not encrypted
    When it is read
    Then the same document is returned

  Scenario: decrypts fields under a 16-byte or 32-byte key
    Given a .atKeys document with self-encrypted fields and a 16- or 32-byte selfEncryptionKey
    When it is read as an object and as text
    Then the document comes back with the fields decrypted, as the same kind of value

  Scenario: decrypts a file written by the real Dart writer
    Given the fixture .atKeys file the Dart writer wrote and its plain document
    When the file text and its parsed object are read
    Then both decrypt to the plain document

  Scenario: a plain document with an unused or junk selfEncryptionKey passes unchanged
    Given an .atKeys document whose key fields are not encrypted and a 24-byte, junk, numeric or null selfEncryptionKey
    When it is read as an object and as text
    Then the same document is returned

  Scenario: an encrypted field that cannot be decrypted rejects bad_key naming the field and no key text
    Given a .atKeys document with an encrypted key field that is not base64 or is a zero ciphertext block
    When it is read
    Then it rejects with AtError code bad_key naming the field
    And the message holds no key text

  Scenario: decryptField rejects ciphertext that is not base64 naming the field
    Given a selfEncryptionKey and ciphertext that is not base64
    When the field is decrypted
    Then it rejects with AtError code bad_key whose message names the field

  Scenario: decryptField rejects bad_key naming the field when WebCrypto fails
    Given WebCrypto whose decrypt fails
    When a field is decrypted
    Then it rejects with AtError code bad_key whose message names the field

  Scenario: a field of one short-form DER sequence is plain and an indefinite-length one is not
    Given a plain .atKeys document whose public key field is base64 of a short-form DER sequence
    When it is read
    Then the same document is returned
    And the same field framed with an indefinite length rejects bad_key

  Scenario: normalises a mixed document
    Given a .atKeys document with some fields plain and some self-encrypted
    When it is read
    Then every field is plain, equal to the plain document

  Scenario: normalises a versioned document carrying encrypted flat fields
    Given a .atKeys document with version 1 and self-encrypted flat fields
    When it is read
    Then the fields are decrypted and the version is kept

  Scenario: treats a null field as absent
    Given a self-encrypted .atKeys document with one key field null
    When it is read
    Then the other fields are decrypted and the null field stays null

  Scenario: decrypts the encrypted fields of a partial document and leaves absent ones absent
    Given a selfEncryptionKey and only two of the encrypted key fields
    When it is read
    Then those two are decrypted and the missing fields are not added

  Scenario: a non-null non-string field
    Given a .atKeys document with a key field that is a number or an object
    When it is read
    Then it rejects with AtError code bad_key naming the field and no key text

  Scenario: encrypted fields without a selfEncryptionKey
    Given a .atKeys document with self-encrypted fields and no selfEncryptionKey, or a null one
    When it is read
    Then it rejects with AtError code bad_key saying the file has no selfEncryptionKey

  Scenario: a selfEncryptionKey that is not base64
    Given a self-encrypted .atKeys document whose selfEncryptionKey is not base64 or not a string
    When it is read
    Then it rejects with AtError code bad_key naming selfEncryptionKey and no key text
    And the message says whether it is not a string or not valid base64

  Scenario: a field that is not base64 names the field, not selfEncryptionKey
    Given a .atKeys document with a key field that is not base64, with no selfEncryptionKey or one that is not base64
    When it is read
    Then it rejects with AtError code bad_key naming the field

  Scenario: a 20-byte selfEncryptionKey
    Given a self-encrypted .atKeys document whose selfEncryptionKey is 20 bytes
    When it is read
    Then it rejects with AtError code bad_key naming selfEncryptionKey, without its value

  Scenario: a string that is not JSON, or JSON of a non-object
    Given a keys string that is not JSON, or is JSON of a number, an array or null
    When it is read
    Then the same string is returned for the bridge to judge

  Scenario: an object without the encrypted fields
    Given a keys object or JSON text that has none of the encrypted key fields
    When it is read
    Then the same object or text is returned unchanged

  Scenario: a keys value that is not an object or a string is returned unchanged
    Given keys that are a number, a boolean, null or an array
    When they are read
    Then the same value is returned

  Scenario: a 24-byte selfEncryptionKey rejects bad_key as not supported
    Given a .atKeys file whose selfEncryptionKey is 24 bytes
    When it is read
    Then it rejects with AtError code bad_key
    And the message says 24-byte keys are not supported
    And the message holds no key value

  Scenario: a keys document whose getter throws rejects bad_key, not internal
    Given a secure page
    When create is called with keys whose getter throws
    Then it rejects with AtError code bad_key
    And the message holds none of the thrown text
    And the message is "AtKeys: the keys document could not be read; expected the .atKeys JSON text or an object"
    And the bridge is not reached

  Scenario: a document that cannot be decrypted rejects bad_key without reaching the bridge
    Given a secure page
    And a .atKeys document with self-encrypted fields and no selfEncryptionKey
    When create is called with it as keys
    Then it rejects with AtError code bad_key
    And the bridge is not reached

  Scenario: a document encrypted under another key rejects bad_key with the message naming the field
    Given a secure page
    And a .atKeys document whose fields are encrypted under another key
    When create is called with it as keys
    Then it rejects with AtError code bad_key whose message is AtKeys: <field> cannot be decrypted with the selfEncryptionKey
    And the bridge is not reached

  Scenario: does not mutate the caller object
    Given a .atKeys document object with self-encrypted fields
    When it is read
    Then the caller's object is unchanged
    And the result is a new object

  Scenario: decrypts a one-block openssl vector
    Given a 32-byte key and a one-block ciphertext from the openssl vector
    When the field is decrypted
    Then the plaintext comes back

  Scenario: decrypts a three-block vector, where the counter crosses blocks
    Given a 32-byte key and a three-block ciphertext from the openssl vector
    When the field is decrypted
    Then the plaintext comes back across the block boundary

  Scenario: an insecure page is refused before the keys are read
    Given a page that is not a secure context
    When create is called with keys whose fields could not be read
    Then it rejects with AtError code unsupported

  Scenario: bad options are refused before the keys are read
    Given a secure page
    When create is called with an invalid option and unreadable keys
    Then it rejects with AtError code invalid_argument

  Scenario: ciphertext that is not a multiple of 16
    Given a 32-byte key and a key field whose ciphertext length is not a multiple of 16 or is empty
    When the field is decrypted, or the document is read
    Then it rejects with AtError code bad_key naming the field and no key text, without trying to decrypt it

  Scenario: padding byte 0 or 17
    Given a 32-byte key and a ciphertext whose plaintext has an invalid padding byte or too much padding
    When the field is decrypted, or the document is read
    Then it rejects with AtError code bad_key naming the field and no key text

  Scenario: inconsistent padding bytes
    Given a 32-byte key and a ciphertext whose padding bytes disagree
    When the field is decrypted, or the document is read
    Then it rejects with AtError code bad_key naming the field and no key text

  Scenario: well-padded text that is not DER
    Given a 32-byte key and ciphertexts whose plaintext is base64 text that is not a DER SEQUENCE
    When the field is decrypted and the document is read
    Then the text decrypts as it is, and reading the document rejects with AtError code bad_key naming the field and no key text

  Scenario: well-padded plaintext that is not UTF-8
    Given a 32-byte key and a ciphertext whose plaintext is not UTF-8
    When the field is decrypted, or the document is read
    Then it rejects with AtError code bad_key naming the field and no key text

  Scenario: a key field or selfEncryptionKey over the length cap rejects bad_key before decoding it
    Given a self-encrypted .atKeys document with a key field over 16384 characters, or a selfEncryptionKey over 64
    When the document is read, or the field is decrypted
    Then it rejects with AtError code bad_key naming the field and no key text, without decoding it
    And a field of exactly 16384 characters is not refused for its length

  Scenario: reads each key field and selfEncryptionKey once
    Given a self-encrypted .atKeys document whose properties change after their first read
    When the document is read
    Then each property is read once and the first value is the one decrypted or kept

  Scenario: a passphrase-protected keys document rejects bad_key and sends no request
    Given a secure page
    And a .atKeys document in the passphrase envelope the SDK writes
    When create is called with it as keys
    Then it rejects with AtError code bad_key
    And no request leaves the page's origin
