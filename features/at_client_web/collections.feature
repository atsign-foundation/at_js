# Threats: a kind the package does not declare never surfaces as a declared
# kind: watch maps it to unknown and keeps its other fields. A watch nobody
# reads buffers at most 4096 events and stream errors, then stops; close ends
# open watches. Events are not de-duplicated.

Feature: A collection offers eight operations over typed items

  client.collection(name, { type, eventSource }) returns a Collection with
  create, get, list, query, update, share, remove and watch. A failed call
  rejects with an AtError: invalid_argument for a value of the wrong type or
  shape or an address owner that is not an atSign, COLLECTION_INVALID_ARGUMENT
  for a well-formed value the collection refuses or a where clause whose path,
  operator or value it refuses, closed after close, or the collection code with
  the failing item's id, owner and kind when known. Item data is an object
  with no prototype. An event kind this version does not know arrives as
  unknown.

  Scenario: passes name and options to the bridge
    Given an open client
    When collection is called with a name, a type, an event source and an expiration
    Then the bridge receives them

  Scenario: create passes data and options and resolves the item
    Given an open collection
    When create is called with data and options
    Then the bridge receives both and the item is returned

  Scenario: get takes an id string or an address and resolves null for none
    Given an open collection
    When get is called with an id, with an address, and for an item that does not exist
    Then the bridge receives an address each time and the missing item resolves null

  Scenario: list and query resolve items and unreadable
    Given an open collection holding one unreadable item
    When list is called and query is called with where clauses
    Then the bridge receives the clauses and both resolve the items and the unreadable ids

  Scenario: update, share and remove pass the address
    Given an open collection
    When update, share and remove are called with an id string or an address
    Then update and share resolve the item, remove resolves nothing, the bridge receives an address each time with its arguments, and a failed remove rejects with its code as an AtError

  Scenario: a collection failure rejects with its code and details
    Given a bridge that rejects with a partial failure naming an id, an owner and failures
    When share is called
    Then it rejects with that code and carries the id, owner, kind and failures

  Scenario: a failed open rejects with the bridge code
    Given a bridge that refuses the collection
    When collection is called
    Then it rejects with the bridge's code

  Scenario: item data keeps a prototype-less object as it arrives
    Given an item whose data has the key __proto__
    When get resolves it
    Then the data has no prototype and keeps the key as plain data

  Scenario: watch delivers events, including unknown ones
    Given a watch on a collection
    When an updated event and an unknown event arrive
    Then both are delivered in order

  Scenario: watch errors reject one next() and the stream carries on
    Given a watch on a collection
    When the bridge reports an error and then an event
    Then one next rejects with the error's code and the next one delivers the event
    And a stream error thrown out of a for await loop leaves the watch running

  Scenario: breaking out of watch stops it once
    Given a watch on a collection
    When the loop breaks
    Then the bridge watch is stopped once

  Scenario: an error thrown by the loop body stops the watch once
    Given a watch on a collection
    When the loop body throws
    Then the loop rejects with that error and the bridge watch is stopped once

  Scenario: close still closes the session when a watch stop throws
    Given an open watch whose bridge stop throws
    When the client closes
    Then close resolves and the bridge session is closed once

  Scenario: a watch the bridge cannot start throws its AtError
    Given a bridge that cannot start the watch, by refusing or by throwing
    When watch is called
    Then it throws an AtError with the bridge's code

  Scenario: close ends open watches
    Given a watch with a reader waiting
    When the client closes
    Then the read finishes and the watch is stopped once

  Scenario: every operation rejects closed after close, without touching the bridge
    Given a closed client with a collection
    When any operation is called
    Then it rejects with code closed and watch throws code closed
    And collection on the client rejects with code closed without opening one

  Scenario: watch keeps a null owner on a sub-item ancestor
    Given an open watch
    When a subItemUpdated event arrives whose ancestor has owner null
    Then next() yields the event with that ancestor's owner still null

  Scenario: a watch event of a kind the package does not know arrives as unknown with its fields
    Given an open watch
    When an available event arrives
    Then next() yields it with type unknown and its other fields kept

  Scenario: a watch event of a known kind arrives unchanged
    Given an open watch
    When an event of each known kind arrives
    Then next() yields each one unchanged and a sub-item ancestry keeps its identity

  Scenario: a watch event that is not an object rejects one next() with internal and the watch carries on
    Given a watch on a collection
    When a null, undefined, text, number, boolean or array event arrives, each followed by a valid event
    Then each rejects one next() with AtError code internal and the next one delivers the event

  Scenario: a watch that buffers past the cap stops and rejects with overflow
    Given a watch the app is not reading
    When 4097 events arrive
    Then the watch is stopped once
    And next() rejects with AtError code overflow and the message "the subscription buffered more than 4096 events"
    And the next next() is done

  Scenario: watch registers when it is called
    Given an open collection
    When watch is called and nothing is read
    Then the bridge watch is already registered
