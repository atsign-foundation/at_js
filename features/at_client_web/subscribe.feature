# Threats: inbound, subscribe takes a key's owner only from the bridge's
# verified sender: a notification whose from is not an @ followed by a name
# is dropped. Forgery: the owner comes only from `from`. DoS: each subscription buffers at most
# 4096 unread events and stream errors.

Feature: subscribe delivers only genuine events

  subscribe registers when called and hands the app events as an async
  iterator. Each event's key owner is the verified sender; a notification
  whose from is not an @ followed by a name is skipped. The iterator buffers
  up to 4096 events and stream errors; past that it ends and its next()
  rejects overflow. close ends every open iterator.

  Scenario: a subscription that buffers past the cap unsubscribes and rejects with overflow
    Given an open subscription the app is not reading
    When 4097 events arrive
    Then the subscription is unsubscribed once
    And next() rejects with AtError code overflow
    And the message is "the subscription buffered more than 4096 events"
    And the next next() is done

  Scenario: close ends every open iterator, unsubscribes each and closes the bridge session
    Given two open subscriptions, one with a next() waiting
    When close is called
    Then both iterators finish done
    And each subscription is unsubscribed
    And the bridge session is closed once
    And an iterator ends even when the bridge close never finishes

  Scenario: close returns the same promise to every call and ends iterators once
    Given two open subscriptions
    When close is called twice
    Then both calls return the same promise object
    And each subscription is ended once
    And the bridge session is closed once, also after a later call

  Scenario: calls after a failed close reject closed
    Given a client whose close failed
    When notify is called
    Then it rejects with AtError code closed
    And the bridge is not asked to notify

  Scenario: subscribe after close throws closed without touching the bridge
    Given a closed client
    When subscribe is called
    Then it throws AtError code closed synchronously
    And the bridge is not asked to subscribe

  Scenario: a failed subscribe surfaces its code as an AtError
    Given a bridge whose subscribe answers with { code: 'closed', message }
    When subscribe is called
    Then it throws an AtError with that code

  Scenario: an error on the stream rejects one next() and the stream carries on
    Given an open subscription
    When the bridge reports an error and then a notification
    Then one next rejects with the error's code and the next one delivers the notification
    And a stream error thrown out of a for await loop leaves the subscription open

  Scenario: delivers buffered events and failures in FIFO arrival order
    Given an open subscription
    When an event, a stream error, and another event arrive before next()
    Then next() yields the first event, then rejects with the error, then yields the second event
    And waiting next() calls are settled in the order they were made, by events or by stream errors

  Scenario: subscribe lowercases namespace in the default regex
    Given an open client with an uppercase namespace
    When subscribe is called without a regex
    Then the bridge subscribes with the escaped lowercase namespace regex

  Scenario: subscribe maps a delivered notification's malformed key parts to bad_key without crashing the listener
    Given an open subscription
    When a notification arrives without usable key parts followed by a valid notification
    Then next() rejects with AtError code bad_key and the next next() yields the valid event
    And a notification that is null or undefined rejects one next() with internal

  Scenario: rejects parts that are missing or of another shape with bad_key
    Given notification key parts that are absent, not an object, without a name, without a namespace field, or with a name, namespace or recipient of another type or empty
    When they are mapped to an event's key
    Then it throws AtError code bad_key with the message "notification keyParts: missing or malformed"

  Scenario: an event's key is built from the notification's key parts and its sending atSign
    Given an open subscription
    When a notification arrives with key parts, a recipient, the public and cached flags or no namespace
    Then the event's key carries the name, namespace, recipient and flags, sharedBy is the sending atSign, and a missing namespace is marked noNamespace

  Scenario: subscribe takes the key owner from the verified sender
    Given an open subscription
    When a notification arrives from @bobsmith with key parts that name another owner
    Then the event's key owner is @bobsmith and its from is @bobsmith

  Scenario: subscribe skips a notification with no verified sender
    Given an open subscription
    When notifications arrive with a from that is not an @ followed by a name and then a well-formed one
    Then only the well-formed notification is yielded

  Scenario: registers on the bridge at call time, not at the first next()
    Given an open client
    When subscribe is called with the regex rpc and nothing reads it yet
    Then the bridge subscribes once, with rpc

  Scenario: break unsubscribes once
    Given an open subscription with one event buffered
    When the app breaks out of a for-await loop over it
    Then the subscription is unsubscribed once
    And a later event is not delivered: the next next() is done

  Scenario: buffers events and maps them to AtEvents
    Given an open subscription
    When notifications arrive before next(), with update and delete operations and with values that are text, empty, null or absent
    Then each next() yields an AtEvent with operation, from and key, a text or empty value is kept, and a null or absent value leaves the value field out

  Scenario: throws the AtError of a {code, message} the bridge throws
    When subscribe is called on an open client whose bridge throws a { code, message }
    Then it throws an AtError with that code

  Scenario: defaults the regex to the namespace
    Given an open client in namespace tally.v1
    When subscribe is called without a regex, and then with an empty string
    Then the bridge is asked for the escaped namespace regex and then for the empty regex

  Scenario: an error while a reader waits rejects that read
    Given an open subscription with a next() waiting
    When the bridge reports an error
    Then that next() rejects with the error's code

  Scenario: carries the sending atSign from the bridge
    Given an open subscription
    When a notification arrives from @bob
    Then the event's from is @bob

  Scenario: carries the recipient and the public and cached flags
    Given notification key parts with a recipient, true or truthy public and cached flags and a sending atSign
    When the notification's key parts are mapped to an event's key
    Then it keeps the recipient and only the true flags, with sharedBy the sending atSign

  Scenario: keeps dots in the name
    Given notification key parts whose name is rpc.req.1
    When the notification's key parts are mapped to an event's key
    Then the key's name is rpc.req.1

  Scenario: hands a push to a waiting next()
    Given an open subscription with a next() waiting
    When an event arrives
    Then that next() resolves with it

  Scenario: buffers up to the cap
    Given a subscription buffer holding 4096 unread events
    When the app reads them
    Then it is not ended and each event comes back in order

  Scenario: return() ends the queue once, runs onDone once and settles waiters
    Given an open subscription with a next() waiting
    When return() is called twice
    Then the waiter settles done, the subscription ends once and later next() calls are done

  Scenario: drops pushes after it has ended and discards what was buffered
    Given an open subscription with one event buffered
    When it is ended and another event arrives
    Then next() is done

  Scenario: counts unread failures against the cap: ends once and next() rejects overflow
    Given a subscription the app is not reading
    When 4097 stream failures arrive
    Then the subscription ends once, next() rejects with AtError code overflow, and the next next() is done

  Scenario: counts events and failures together against the cap
    Given a subscription the app is not reading
    When 2048 events and 2048 stream failures arrive
    Then it stays open until the next event, which ends it

  Scenario: an unsubscribe that throws does not escape close, break or overflow
    Given four open subscriptions on three clients whose unsubscribe throws
    When close is called on one client, then a loop breaks on a second and a subscription overflows on a third
    Then close resolves, both iterators end, the bridge session is closed once, and break and overflow do not throw

  Scenario: an error thrown by the loop body unsubscribes once
    Given an open subscription with one event buffered
    When the loop body throws
    Then the error comes out and the subscription is unsubscribed once

  Scenario: subscribe skips a payload that is not a notification
    Given an open subscription
    When text, a number, a boolean, an array, an empty object and then a notification arrive
    Then only the notification is yielded

  Scenario: the default regex escapes every metacharacter of the namespace
    Given an open client in namespace tally+x
    When subscribe is called without a regex
    Then the bridge is subscribed with the escaped namespace regex

  Scenario: a value and operation of another kind are passed on
    Given an open subscription
    When a notification arrives with a numeric value and an operation that is not listed
    Then the event carries both as received

  Scenario: a null regex is the default regex
    Given an open client
    When subscribe is called with null
    Then the bridge is asked for the namespace regex

  Scenario: leaves the namespace out of a key that has none and says so
    Then a namespace of null leaves the namespace out and marks noNamespace

  Scenario: subscribe key conformance: plain key
    Given an open subscription
    When a notification arrives whose key parts name a plain key
    Then the event's key carries the name, namespace, recipient and verified sender

  Scenario: subscribe key conformance: dotted owner
    Given an open subscription
    When a notification arrives from a dotted owner whose key parts name another owner
    Then the event's key is owned by the sender as received

  Scenario: subscribe key conformance: no verified sender
    Given an open subscription
    When a notification arrives whose from is not an @atSign and then one that is
    Then only the second notification is yielded
