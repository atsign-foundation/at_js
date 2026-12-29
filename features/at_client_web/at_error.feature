# Threats: forgery, impersonation, replay, race and DoS do not apply: an
# AtError is a local value built from what its caller gives it.

Feature: AtError, the error the package reports

  An AtError is an Error with a code and optional details.

  Scenario: an AtError is an Error carrying its code and the details it is given
    Given a code and details with an id, an owner, a kind and failures
    When an AtError is made from them
    Then it is an Error named AtError with that message, code and details

  Scenario: an AtError without details leaves its detail fields undefined
    Given only a message and a code
    When an AtError is made
    Then its id, owner, kind and failures are undefined

  Scenario: TypeScript refuses to reassign the fields of an AtError or of a failed write
    Given an AtError and one of its failed writes
    When code assigns to the error's code, id, owner, kind or failures, or to the write's op, recipient or kind
    Then the type check refuses each assignment
