Feature: Every failure is an AtError whose code the caller branches on

  A call that returns a promise rejects with an AtError; onStatus throws one
  synchronously, and status is a plain getter. A {code, message} the bridge reports
  keeps its code when it is a known one; anything else is internal. An argument
  the bridge rejects names the parameter, never the value it received.

  Scenario: maps a {code, message} rejection to an AtError
    Given a bridge that rejects with { code: 'pkam_refused', message: 'refused' }
    When create is called
    Then it rejects with an AtError, an Error with that message and the code pkam_refused

  Scenario: maps an unknown code or a thrown Error to internal
    Given a bridge that rejects with an unknown code, or with a thrown Error, or a bundle loader that rejects
    When create is called
    Then it rejects with AtError code internal and the message each rejection carries

  Scenario: maps every code through unchanged
    Given a bridge whose create rejects with each known code, and whose otp rejects with unsupported
    When each is called
    Then each rejects with an AtError carrying that code

  Scenario: toAtError keeps every manifest code and maps an unknown one to internal
    Given every code in the pinned release's manifest and one it does not list
    When each is passed to toAtError as { code, message }
    Then each listed code is kept and the unlisted one becomes internal

  Scenario: toAtError returns an AtError unchanged
    Given an AtError
    When it is passed to toAtError
    Then the same AtError comes back

  Scenario: toAtError keeps the details of a known code and copies its failures
    Given a { code, message } with an id, an owner, a kind, failures and another field
    When it is passed to toAtError
    Then the AtError carries the code, message, id, owner, kind and copies of the failures, and nothing else
    And details that are not strings, or failures that are not an array, stay undefined

  Scenario: toAtError maps a reason that cannot be turned into a string to internal
    Given a rejection with no message and no usable toString
    When toAtError converts it
    Then it returns an AtError with code internal and a fixed message

  Scenario: toAtError names a reason that is not a message object
    Given a { code } whose message is not a string, or a reason that is not an object
    When it is passed to toAtError
    Then the message is the reason as a string
    And a known code is kept
    And a reason that is not an object becomes internal

  Scenario: maps enrollment_conveyance_failed through unchanged
    Given a bridge whose approve rejects with enrollment_conveyance_failed
    When approve is called
    Then it rejects with an AtError carrying that code and the bridge's message

  Scenario: maps COLLECTION_ITEM_TOO_DEEP through unchanged
    Given a bridge whose collection get rejects with COLLECTION_ITEM_TOO_DEEP
    When get is called on the collection
    Then it rejects with an AtError carrying that code

  Scenario: maps invalid_argument through unchanged
    Given a bridge whose subscribe answers with { code: 'invalid_argument', message }
    When subscribe is called
    Then it throws an AtError carrying that code and the bridge's message

  Scenario: maps enrollment_in_flight through unchanged
    Given a bridge whose deny rejects with enrollment_in_flight
    When deny is called
    Then it rejects with an AtError carrying that code and the bridge's message

  Scenario: every closed rejection from the client says the session is closed
    Given a closed client
    When otp, subscribe and onStatus are called
    Then each fails with AtError code closed and the message the session is closed

  Scenario: maps session call rejections too
    Given an open client whose bridge notify rejects with offline, timeout or bad_key and whose bridge otp rejects with closed
    When notify or otp is called
    Then each rejects with an AtError carrying that code

  Scenario: maps a notify_failed rejection through unchanged
    Given an open client whose bridge notify rejects with notify_failed and the message that the atServer could not reach the notification recipient
    When notify is called
    Then it rejects with an AtError carrying notify_failed and that message
