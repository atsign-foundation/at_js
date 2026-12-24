# Threats: forgery and impersonation are refused locally (a sharedBy that is
# not the session atSign is rejected, and the owner is always the session's)
# and again by the bridge. There is no replay or race surface: composing the
# atKey text is a pure function. DoS: the bridge parses the key text once and
# checks it with AtKeyValidators before sending (the session's `_atKey`); this
# package adds no length limit of its own.

Feature: notify sends to another atSign

  notify sends a value on a key shared with another atSign. It resolves true
  when the notification was delivered and false when delivery was not
  confirmed; a notification reported false may still arrive. The key is sent
  as atKey text — the recipient, the key with its namespace, and the owner —
  built from the NotifyKey and the session's namespace and atSign; sharedWith
  is required, the owner is always the session atSign, dots kept, a key's own
  namespace is sent in lower case, and the bridge is asked at most once per
  notify call. A malformed field is refused locally with invalid_argument
  naming NotifyKey.<field>, and other key text the bridge refuses rejects
  bad_key.

  Scenario: notify sends the key as atKey text with the session namespace and atSign
    Given an open session in namespace tally, as @alice
    When notify is called on key k, then on key x, shared with @bob without a namespace
    Then the bridge is called with @bob:k.tally@alice and the value
    And notify resolves true when the bridge resolves true and false when the bridge resolves false

  Scenario: a key's own namespace is sent in lower case
    Given an open session in namespace tally, as @alice
    When notify is called on key k with namespace Wavi, shared with @bob
    Then the bridge is called with @bob:k.wavi@alice and the value

  Scenario: the dots of a dotted session atSign are kept in the owner
    Given an open session in namespace ns, as @bob.smith
    When notify is called on key x shared with @carol
    Then the bridge is called with @carol:x.ns@bob.smith and the value

  Scenario: an accepted notify asks the bridge once
    Given an open session in namespace tally, as @alice
    When notify is called once on key k shared with @bob
    Then the bridge is called once with @bob:k.tally@alice and the value

  Scenario: a key the bridge refuses rejects bad_key
    Given an open session in namespace tally, as @alice and a bridge that refuses the key text with bad_key
    When notify is called on key k shared with @bob
    Then it rejects with AtError code bad_key and the bridge's message

  Scenario: notify with a sharedBy other than the session atSign rejects invalid_argument and sends nothing
    Given an open session in namespace tally, as @alice
    When notify is called on key k with namespace other, shared with @bob by @carol
    Then it rejects with AtError code invalid_argument naming NotifyKey.sharedBy, with the message saying it must be the session atSign
    And the bridge is not asked to notify

  Scenario: notify accepts a sharedBy equal to the session atSign in any case
    Given an open session in namespace wavi, as @alice
    When notify is called on key k shared with @bob by @ALICE
    Then the key text is @bob:k.wavi@alice

  Scenario: notify without sharedWith rejects invalid_argument naming NotifyKey.sharedWith and sends nothing
    Given an open session
    When notify is called on key k with no sharedWith
    Then it rejects with AtError code invalid_argument naming NotifyKey.sharedWith
    And the bridge is not asked to notify

  Scenario: notify with noNamespace sends the key with no namespace
    Given an open session in namespace tally, as @alice
    When notify is called on key k shared with @bob with noNamespace true and namespace other
    Then the bridge is called with @bob:k@alice and the value

  Scenario: notify sends the key in the namespace it gives
    Given an open session in namespace wavi, as @alice
    When notify is called on key note with namespace other or a namespace holding a digit and an underscore, shared with @bob
    Then the key text is @bob:note.other@alice or @bob:note.a1_b@alice

  Scenario: notify keeps the namespace when noNamespace is not true
    Given an open session in namespace tally, as @alice
    When notify is called on key k shared with @bob with noNamespace 1, 'true' or an object
    Then the bridge is called with @bob:k.tally@alice and the value

  Scenario: notify rejects with closed after close()
    Given a closed client
    When notify is called
    Then it rejects with AtError code closed
    And the bridge is not asked to notify

  Scenario: notify refuses delimiters in key parts with invalid_argument naming the field
    Given an open session
    When notify is called with an @, ':', space, tab, newline or ASCII control character in the key name, a key name with a leading or trailing dot, a namespace that is not one word, a sharedWith that is not @ followed by characters other than @, : and whitespace, or a sharedBy that is empty, not a string or other than the session atSign as passed to create, ignoring case
    Then each rejects with AtError code invalid_argument naming NotifyKey.<field> and the message says what the field requires: no @, :, whitespace or ASCII control character and no leading or trailing dot in the key name; one word of letters, digits or _ for the namespace; one @atSign with no : or whitespace for sharedWith; sharedBy as a non-empty string, equal to the session atSign
    And the bridge is not asked to notify

  Scenario: notify refuses a truthy public or cached flag
    Given an open session
    When notify is called with public or cached set to a truthy value
    Then each rejects with AtError code invalid_argument naming NotifyKey.public or NotifyKey.cached, with the message saying the flag cannot be sent in a notification
    And the bridge is not asked to notify

  Scenario: notify with a public or cached key rejects invalid_argument naming the flag and sends nothing
    Given an open session
    When notify is called with public true or cached true
    Then each rejects with AtError code invalid_argument naming NotifyKey.public or NotifyKey.cached, with the message saying the flag cannot be sent in a notification
    And the bridge is not asked to notify

  Scenario: notify with an empty or non-string key part rejects invalid_argument naming the field and sends nothing
    Given an open session
    When notify is called with an empty or non-string key name, sharedWith or namespace
    Then each rejects with AtError code invalid_argument naming NotifyKey.<field>, with the message saying it must be a non-empty string
    And the bridge is not asked to notify

  Scenario: notify with a key that is null, not an object, or an array rejects invalid_argument naming NotifyKey and sends nothing
    Given an open session
    When notify is called with a key that is null, not an object, or an array
    Then it rejects with AtError code invalid_argument naming NotifyKey, with the message saying NotifyKey must be an object
    And the bridge is not asked to notify

  Scenario: composes the recipient, key, session namespace and session atSign
    Given an open session in namespace wavi, as @alice
    When notify is called on key note shared with @bob, key a.b shared with @bob, key k shared with @bob.smith, and key note shared with @Bob.Smith
    Then the key text is @bob:note.wavi@alice, @bob:a.b.wavi@alice, @bob.smith:k.wavi@alice and @Bob.Smith:note.wavi@alice, respectively

  Scenario: adds no namespace, and ignores a given one, when noNamespace is true
    Given an open session in namespace wavi, as @alice
    When notify is called on key k shared with @bob with noNamespace true and no namespace given, or with namespace other, or with a namespace that is not one word
    Then the key text is @bob:k@alice
