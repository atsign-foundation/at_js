# Threats: DoS: a stalled bundle request gives up after 60 s, so it does not pin
# every later load; a failed load is forgotten, so the next call tries again.
# Race: removing the script does not stop an in-flight script; it may still run
# and install the bridge, and the next call then reuses it instead of
# injecting. Both handlers are cleared and the pending install poll is stopped.
# Forgery: any script on the page is trusted, as it can set the bridge's global;
# a value there with no create function is not taken for the bridge. The
# script's URL is resolved from the module's own URL. Replay does not apply.

Feature: The Dart bundle loads once and a failed load can be retried

  The first call that needs the bridge injects dart/at_client.js beside the
  module and resolves with the global it installs, unless the bridge is already
  installed. Later calls share a load only while it is pending or after it
  succeeded; a failed load is forgotten. One deadline starts just before the
  script is appended: download and install must finish within 60 s. A removed
  script may still run and install the bridge; the next call then reuses it
  instead of injecting.

  Scenario: does not load until asked
    Given an installed loader
    When nothing calls loadBridge
    Then the loader has not run

  Scenario: loads once however many calls and callers
    Given an installed loader
    When loadBridge is called twice at once and then once more
    Then the loader ran once
    And all three calls resolved with the same bridge

  Scenario: reuses a bridge that is already installed without injecting
    Given the bridge global is already installed on the page
    When loadBridge is called
    Then it resolves with that bridge
    And no script is injected

  Scenario: rejects with an internal AtError when the script installs nothing
    Given the bundle script loads but installs no bridge
    When the install wait ends
    Then loadBridge rejects with AtError code internal
    And the script is removed from the page

  Scenario: rejects with an internal AtError when the script fails to load
    Given the bundle script is injected and fails to load
    When the load fails
    Then loadBridge rejects with AtError code internal
    And the failed script is removed from the page

  Scenario: rejects with an unsupported AtError when there is no document
    Given no document is available
    When loadBridge is called
    Then loadBridge rejects with AtError code unsupported saying it needs a page with a document
    And no timer is started

  Scenario: rejects with an internal AtError when the script cannot be added to the page
    Given appending the bundle script to the page throws
    When loadBridge is called
    Then loadBridge rejects with AtError code internal saying the script could not be added to the page, with the underlying message
    And the timer and handlers are cleared and the script is removed

  Scenario: the next call tries again after the document check or the script add fails
    Given a load failed because there is no document or because adding the script to the page threw
    When loadBridge is called again with a working document
    Then a script is injected and resolves with the bridge it installs

  Scenario: injects a fresh script on the retry after a failed load
    Given a failed load and no bridge installed meanwhile
    When loadBridge is called again
    Then a second script is injected
    And it resolves with the bridge the script installs, leaving the script in place

  Scenario: keeps a loader installed while an earlier load was failing
    Given a load in progress on one loader
    When a replacement loader is installed and the earlier load then fails
    Then the replacement is used and is kept for later calls

  Scenario: rejects and forgets a loader that throws synchronously
    Given an installed loader that throws on its first call
    When loadBridge is called twice
    Then the first call rejects with that error and the second runs the loader again

  Scenario: a wall clock jump during the install wait does not end it
    Given the bundle script has loaded and the bridge is not installed yet
    When the wall clock jumps past the install wait and the bridge is then installed
    Then the load resolves with that bridge
    And the script is not removed

  Scenario: a bundle request that never loads rejects timeout after 60 s
    Given the bundle script is injected and neither loads nor fails
    When 60 s pass
    Then loadBridge rejects with AtError code timeout saying the bundle did not load within 60 s
    And the script is removed and its onload and onerror are cleared

  Scenario: a retry after a timed-out bundle load injects the bundle again
    Given a bundle load that timed out after 60 s and no bridge installed meanwhile
    When loadBridge is called again
    Then a second script is appended and it resolves with the bridge that script installs

  Scenario: a removed script that installs the bridge after the deadline is reused
    Given a bundle load that timed out and its script was removed
    When that script installs the bridge and loadBridge is called again
    Then loadBridge resolves with that bridge and no second script is injected

  Scenario: a script error after the bridge installed is ignored
    Given the bundle script loads and installs the bridge
    When the script then reports an error
    Then loadBridge still resolves with that bridge
    And the script is not removed

  Scenario: the bundle deadline covers a slow download and the install
    Given the script loads at 59 s and the bridge is installed at 59.5 s
    When the 60 s deadline passes
    Then the load resolves
    And a script that loads at 59.9 s and installs nothing rejects timeout, not internal, at 60 s

  Scenario: does not take a global without a create function for the bridge
    Given the bridge global holds a value with no create function
    When loadBridge is called and the injected script installs nothing
    Then the script is injected
    And loadBridge rejects with AtError code internal
