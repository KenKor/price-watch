# watch-tracking Specification

## Purpose

Keeps the person's watchlist of watches and claims, with their states and dates, and tells them which
watches are due for a price check on a given day.

## Requirements

### Requirement: Watchlist file location
price-watch SHALL read the watchlist from `watchlist.json` in the directory it runs in. A watchlist
file that does not exist SHALL be read as an empty watchlist: no watches and no claims.

#### Scenario: No watchlist file
- **WHEN** the watchlist file does not exist
- **THEN** the watchlist has no watches and no claims, and no error is reported
- Covered by: `test/watchlist.test.ts` › watchlist › is empty when the file does not exist

#### Scenario: Default location
- **WHEN** a command that reads the watchlist runs from the command line
- **THEN** it reads `watchlist.json` in the current directory
- Covered by: none (tests always pass their own watchlist path)

### Requirement: Watchlist shape
The watchlist SHALL be a JSON object with a `watches` list and a `claims` list. A missing or null
`watches` or `claims` SHALL be read as an empty list. Any other top level, or a `watches` or `claims`
that is not a list, SHALL be rejected. Other top-level keys SHALL be accepted and dropped.

#### Scenario: Watches and claims load
- **WHEN** the file holds an object with one valid watch and one valid claim
- **THEN** both load with their fields as written
- Covered by: `test/watchlist.test.ts` › watchlist › loads watches and claims (asserts only the watch's
  `target_price` and the claim's `order_number`)

#### Scenario: Missing lists
- **WHEN** the file holds `{}`, or `watches` is null
- **THEN** the missing list is read as empty
- Covered by: none

#### Scenario: Top level is not an object
- **WHEN** the file holds a JSON array or `null`
- **THEN** loading fails with "expected an object with watches and claims"
- Covered by: none

#### Scenario: watches is not a list
- **WHEN** `watches` is an object
- **THEN** loading fails with "watches must be a list"
- Covered by: none

#### Scenario: Unknown top-level key
- **WHEN** the file holds `{"watches": [], "claims": [], "version": 2}`
- **THEN** it loads with no error, and the loaded watchlist has only `watches` and `claims`
- Covered by: none

### Requirement: Watch fields
A watch SHALL have `shop` and `product` as non-empty strings, `target_price` as a number 0 or more,
`state` as one of `watching`, `dropped`, `alerted`, `stale`, `gone`, and `added` as a calendar date.
It MAY have `last_checked` (a calendar date) and `last_price` (a number 0 or more); either one set to
`null` SHALL be rejected as present and malformed, not read as absent.

#### Scenario: Watch in an unknown state
- **WHEN** a watch has state `drafted`
- **THEN** loading fails with "watches[0].state must be one of watching, dropped, alerted, stale, gone"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a watch in a state it does not know

#### Scenario: Target price that is not a price
- **WHEN** a watch's `target_price` is -1 or the string "299"
- **THEN** loading fails with "watches[0].target_price must be a price, 0 or more"
- Covered by: none

#### Scenario: Target price of zero
- **WHEN** a watch's `target_price` is 0
- **THEN** the watch loads
- Covered by: none

#### Scenario: Empty shop name
- **WHEN** a watch's `shop` is the empty string
- **THEN** loading fails with "watches[0].shop must be a non-empty string"
- Covered by: none

#### Scenario: Optional fields that are malformed
- **WHEN** a watch's `last_checked` is "2026-1-2" or its `last_price` is negative
- **THEN** loading fails naming that field
- Covered by: none

#### Scenario: Optional watch field set to null
- **WHEN** a watch has `last_checked: null`
- **THEN** loading fails with "watches[0].last_checked must be a calendar date, YYYY-MM-DD"
- Covered by: none

### Requirement: Claim fields
A claim SHALL have `shop` and `product` as non-empty strings, `state` as one of `drafted`, `sent`,
`refunded`, `refused`, `expired`, and a `purchase` object with `date` (a calendar date), `paid_price`
(a number 0 or more) and `order_number` (a non-empty string). It MAY have `drafted` and `sent`
(calendar dates) and `reference` (a non-empty string); any of these set to `null` SHALL be rejected
as present and malformed, not read as absent.

#### Scenario: Claim in an unknown state
- **WHEN** a claim has state `watching`
- **THEN** loading fails with "claims[0].state must be one of drafted, sent, refunded, refused, expired"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim in a state it does not know

#### Scenario: Claim without a purchase
- **WHEN** a claim has no `purchase` object
- **THEN** loading fails with "claims[0].purchase must be an object"
- Covered by: none

#### Scenario: Purchase without an order number
- **WHEN** a claim's purchase has no `order_number`
- **THEN** loading fails with "claims[0].purchase.order_number must be a non-empty string"
- Covered by: none

#### Scenario: Malformed optional claim fields
- **WHEN** a claim's `sent` is "yesterday" or its `reference` is the empty string
- **THEN** loading fails naming that field
- Covered by: none

#### Scenario: Optional claim field set to null
- **WHEN** a claim has `sent: null`
- **THEN** loading fails with "claims[0].sent must be a calendar date, YYYY-MM-DD"
- Covered by: none

### Requirement: Calendar dates
Every date in the watchlist SHALL be a real calendar date written as `YYYY-MM-DD`. A string in that
form that names no real day SHALL be rejected.

#### Scenario: A day that does not exist
- **WHEN** a watch's `added` is "2026-02-30"
- **THEN** loading fails naming `watches[0].added`
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a date that is not a calendar date

### Requirement: Broken watchlist is reported, not guessed at
A watchlist that is not valid JSON or breaks a shape or field rule SHALL fail to load with a message
that starts with the watchlist file's path; for a broken entry it SHALL name the entry and field, such
as `watches[0].state`. Only the first problem SHALL be reported, in this order: the top level, whether
`watches` is a list, whether `claims` is a list, then each watch, then each claim. A command that reads
it SHALL print that message and exit with code 1.

#### Scenario: Not JSON
- **WHEN** the file holds `{ not json`
- **THEN** loading fails with a message containing the file's path and "not valid JSON"
- Covered by: `test/watchlist.test.ts` › watchlist › says which file is broken when it is not JSON (asserts
  the path only, not "not valid JSON")

#### Scenario: Several broken entries
- **WHEN** `watches[0]` has an unknown state and `watches[1]` has a malformed date
- **THEN** only the problem in `watches[0]` is reported
- Covered by: none

#### Scenario: Broken claims list and broken watch
- **WHEN** `watches[0]` has an unknown state and `claims` is an object
- **THEN** loading fails with "claims must be a list", not the problem in `watches[0]`
- Covered by: none

#### Scenario: due on a broken watchlist
- **WHEN** `due` runs on a watchlist with a watch in an unknown state
- **THEN** it prints the path-prefixed message and exits with code 1
- Covered by: none

### Requirement: States and dates are taken as written
price-watch SHALL accept any listed state with any combination of the optional dates, and SHALL NOT
check dates against each other or against states. Fields it does not know SHALL be accepted. No state
changes on its own: there are no state transitions yet.

#### Scenario: Sent claim without a sent date
- **WHEN** a claim has state `sent` and no `sent` date
- **THEN** the claim loads
- Covered by: none

#### Scenario: Checked before it was added
- **WHEN** a watch's `last_checked` is earlier than its `added`
- **THEN** the watch loads
- Covered by: none

#### Scenario: Unknown field
- **WHEN** a watch carries a field such as `buyer_email`
- **THEN** the watch loads and the field is kept
- Covered by: none

### Requirement: Nothing writes the watchlist
No command SHALL create, change or delete the watchlist file. The person edits it by hand.

#### Scenario: Commands leave the watchlist as it was
- **WHEN** `due`, `check` or `send` runs on an existing watchlist
- **THEN** the watchlist file's contents are unchanged
- Covered by: none

### Requirement: Watches due for a price check
`due` SHALL list every watch that is not `gone` and either has no `last_checked`, or whose
`last_checked` plus its shop's `check_every` days is on or before today; a sum after 9999-12-31 SHALL
count as on or before today. A watch's state other than
`gone` SHALL NOT affect whether it is due. Valid claims SHALL NOT affect `due`; a claim that breaks a
field rule fails `due` as any broken watchlist does.

#### Scenario: Never checked
- **WHEN** a `watching` watch has no `last_checked`
- **THEN** `due` lists it
- Covered by: `test/cli.test.ts` › due › lists a watch that has never been checked

#### Scenario: Checked today on a one-day shop
- **WHEN** today is 2026-12-03, the shop checks every 1 day, and the watch was last checked 2026-12-03
- **THEN** `due` does not list it
- Covered by: `test/cli.test.ts` › due › does not list a watch checked today on a shop checked every day

#### Scenario: Checked yesterday on a one-day shop
- **WHEN** today is 2026-12-03, the shop checks every 1 day, and the watch was last checked 2026-12-02
- **THEN** `due` lists it
- Covered by: `test/cli.test.ts` › due › lists a watch checked yesterday on a shop checked every day

#### Scenario: Multi-day interval
- **WHEN** today is 2026-12-03 and the shop checks every 7 days
- **THEN** a watch last checked 2026-11-26 is listed and one last checked 2026-11-27 is not
- Covered by: none

#### Scenario: Interval past the year 9999
- **WHEN** today is 2026-12-03, the shop checks every 3000000 days, and the watch was last checked
  2026-12-02
- **THEN** `due` lists it
- Covered by: none

#### Scenario: Last checked in the future
- **WHEN** a watch's `last_checked` is after today
- **THEN** `due` does not list it
- Covered by: none

#### Scenario: Gone watch
- **WHEN** a watch is `gone`
- **THEN** `due` does not list it, however long ago it was checked
- Covered by: `test/cli.test.ts` › due › does not list a product the shop no longer sells (a gone watch
  that was never checked; a gone watch with an old `last_checked` is not tested)

#### Scenario: Stale, dropped and alerted watches
- **WHEN** a `stale`, `dropped` or `alerted` watch meets the date rule
- **THEN** `due` lists it, the same as a `watching` watch
- Covered by: none

#### Scenario: Claim in an unknown state
- **WHEN** the watchlist has a due watch and a claim in state `nope`
- **THEN** `due` prints the path-prefixed message naming `claims[0].state`, lists nothing, and exits with
  code 1
- Covered by: none

### Requirement: Today is the local calendar date
`due` SHALL take today as the date on the person's own computer's calendar, `YYYY-MM-DD`, not the UTC
date.

#### Scenario: Running due
- **WHEN** `due` runs from the command line
- **THEN** it uses the local date as today and prints it at the start of its output
- Covered by: none (tests inject today as 2026-12-03)

### Requirement: Every watch that can be due names a known shop
`due` SHALL read every shop file in `shops/` and match a watch's `shop` to a shop file's `name` field.
If a watch that is not `gone` names a shop with no shop file, `due` SHALL print an error naming the
watchlist path, the shop and the shops directory, and exit with code 1. A `gone` watch SHALL NOT need a
shop file.

#### Scenario: Shop without a shop file
- **WHEN** a `watching` watch names `shop-z` and there is no shop file for it
- **THEN** `due` prints a message containing `shop-z` and exits with code 1
- Covered by: `test/cli.test.ts` › due › fails clearly on a watch for a shop without a shop file

#### Scenario: Gone watch whose shop file was removed
- **WHEN** a `gone` watch names `shop-z` and there is no shop file for it
- **THEN** `due` says nothing is due and exits with code 0
- Covered by: `test/cli.test.ts` › due › ignores a gone watch whose shop file has been removed

#### Scenario: Matched by name, not file name
- **WHEN** `shops/shop-a.yaml` has `name: other` and a watch names `shop-a`
- **THEN** `due` reports that `shop-a` has no shop file and exits with code 1
- Covered by: none

### Requirement: due loads every shop file first
`due` SHALL load every shop file (`*.yaml`, `*.yml`) in the shops directory before listing anything,
even those no watch names. A file that is valid YAML but breaks a shop-file rule SHALL make `due` print
that file's error and exit with code 1. A file that is not valid YAML SHALL end `due` with an uncaught
parse error whose message does not name the file. Two shop files with the same `name` SHALL give no
error: the one whose file name sorts last SHALL be used.

#### Scenario: Shop file that breaks a rule
- **WHEN** the shops directory holds a shop file missing a required field, or an empty one
- **THEN** `due` prints that file's error, prefixed with its file name, and exits with code 1
- Covered by: none

#### Scenario: Shop file that is not YAML
- **WHEN** the shops directory holds `bad.yaml` containing `name: [unclosed`
- **THEN** `due` ends with an uncaught YAML parse error and a stack trace, neither of which names
  `bad.yaml`
- Covered by: none

#### Scenario: Two shop files with one name
- **WHEN** `a.yaml` and `b.yaml` both have `name: shop-a`, `a.yaml` checks every 1 day and `b.yaml`
  every 7 days, and a watch for `shop-a` was last checked yesterday
- **THEN** `due` reports no error and uses `b.yaml`: nothing is due
- Covered by: none

### Requirement: What due prints
When no watch is due, `due` SHALL print `<today>: nothing is due.` and exit with code 0. Otherwise it
SHALL print `<today>: <n> due for a price check:` and then one line per due watch, in watchlist order,
with its shop, product, target price, and either `never checked` or `last checked <date>`, and exit
with code 0. `due` SHALL NOT check any price. Arguments after `due` SHALL be ignored.

#### Scenario: Empty watchlist
- **WHEN** `due` runs with no watchlist file
- **THEN** it prints that nothing is due and exits with code 0
- Covered by: `test/cli.test.ts` › due › says nothing is due on an empty watchlist

#### Scenario: Two watches due
- **WHEN** a never-checked watch and a watch last checked 2026-12-02 are due on 2026-12-03
- **THEN** it prints `2026-12-03: 2 due for a price check:`, then
  `  shop-a  A-MON27  target 299  (never checked)` and a line ending `(last checked 2026-12-02)`
- Covered by: none for the exact lines; `test/cli.test.ts` › due › lists a watch that has never been
  checked checks only that the shop and product appear

#### Scenario: Extra arguments
- **WHEN** `due --bogus x` runs
- **THEN** it behaves as `due` and exits with code 0
- Covered by: none

### Requirement: Commands that do not work yet
`check` SHALL print that it is not implemented yet and exit with code 1, without reading the watchlist
or any shop. A missing or unknown command SHALL print the usage line
`usage: price-watch <due | check | send [--confirm]>` and exit with code 2.

#### Scenario: check
- **WHEN** `check` runs
- **THEN** it prints "check is not implemented yet." and exits with code 1
- Covered by: `test/cli.test.ts` › check and unknown commands › says check is not implemented yet

#### Scenario: Unknown command
- **WHEN** `frobnicate` runs
- **THEN** it prints the usage line and exits with code 2
- Covered by: `test/cli.test.ts` › check and unknown commands › prints usage for an unknown command

#### Scenario: No command
- **WHEN** price-watch runs with no arguments
- **THEN** it prints the usage line and exits with code 2
- Covered by: none
