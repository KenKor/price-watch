# watch-tracking Specification

## Purpose

Keeps the person's watchlist of watches, purchases and claims, with their states and dates, and tells
them which watches are due for a price check on a given day.

## Requirements

### Requirement: Watchlist file location
price-watch SHALL read the watchlist from `watchlist.json` in the directory it runs in. A watchlist
file that does not exist SHALL be read as an empty watchlist: no watches, no purchases and no claims.

#### Scenario: No watchlist file
- **WHEN** the watchlist file does not exist
- **THEN** the watchlist has no watches, no purchases and no claims, and no error is reported
- Covered by: `test/watchlist.test.ts` › watchlist › is empty when the file does not exist

#### Scenario: Default location
- **WHEN** a command that reads the watchlist runs from the command line
- **THEN** it reads `watchlist.json` in the current directory
- Covered by: none (tests always pass their own watchlist path)

### Requirement: Watchlist shape
The watchlist SHALL be a JSON object with a `watches` list, a `purchases` list and a `claims` list. A
missing or null `watches`, `purchases` or `claims` SHALL be read as an empty list. Any other top
level, or a `watches`, `purchases` or `claims` that is not a list, SHALL be rejected. Other top-level
keys SHALL be accepted and dropped.

#### Scenario: Watches and claims load
- **WHEN** the file holds an object with one valid watch, one valid purchase and one valid claim
  that names that purchase
- **THEN** all three load with their fields as written
- Covered by: `test/watchlist.test.ts` › watchlist › loads watches and claims (asserts the watch's
  `target_price`, the purchase's `paid_price` and the claim's `order_number`)

#### Scenario: Missing lists
- **WHEN** the file holds `{}`, or `watches` is null, or the file has `watches` and `claims` but no
  `purchases`
- **THEN** the missing list is read as empty
- Covered by: `test/watchlist.test.ts` › watchlist › reads a missing purchases list as empty (the
  `purchases` case only)

#### Scenario: Top level is not an object
- **WHEN** the file holds a JSON array or `null`
- **THEN** loading fails with "expected an object with watches, purchases and claims"
- Covered by: none

#### Scenario: watches is not a list
- **WHEN** `watches` is an object
- **THEN** loading fails with "watches must be a list"
- Covered by: none

#### Scenario: purchases is not a list
- **WHEN** `purchases` is an object
- **THEN** loading fails with "purchases must be a list"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a purchases that is not a list

#### Scenario: Unknown top-level key
- **WHEN** the file holds `{"watches": [], "purchases": [], "claims": [], "version": 2}`
- **THEN** it loads with no error, and the loaded watchlist has only `watches`, `purchases` and
  `claims`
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
A claim SHALL have `shop` and `order_number` as non-empty strings, which name its purchase, and
`state` as one of `drafted`, `sent`, `refunded`, `refused`, `expired`. A claim with a `purchase` or
`product` key SHALL be rejected (see "A claim in the old embedded shape is rejected"); no other field
is rejected for being on a claim. It MAY have `drafted` and `sent` (calendar dates) and `reference` (a
non-empty string); any of these set to `null` SHALL be rejected as present and malformed, not read as
absent.

#### Scenario: Claim in an unknown state
- **WHEN** a claim has state `watching`
- **THEN** loading fails with "claims[0].state must be one of drafted, sent, refunded, refused, expired"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim in a state it does not know

#### Scenario: Claim without a purchase
- **WHEN** a claim has `shop` and `state` but no `order_number`, so it names no purchase
- **THEN** loading fails with "claims[0].order_number must be a non-empty string"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim without an order number

#### Scenario: Purchase without an order number
- **WHEN** `claims[0]` names `shop-a` `A-1000001` and `purchases[0]`, at `shop-a`, has no
  `order_number`
- **THEN** loading fails with "purchases[0].order_number must be a non-empty string", the purchase's
  own field rule, before the claim is matched to a purchase
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a purchase without an order number (with
  no claim)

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
A watchlist that is not valid JSON or breaks a shape, field or reference rule SHALL fail to load with a
message that starts with the watchlist file's path and names the entry, and the field if one is
wrong, such as `watches[0].state`. Only the first problem SHALL be reported, in this order: the top
level; whether `watches`, `purchases` and `claims` are lists; each watch, each purchase, each claim;
repeated purchases; each claim's purchase. A command that reads it SHALL print that message and exit
with code 1.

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

#### Scenario: Broken claim and claim naming no purchase
- **WHEN** `claims[0]` names no purchase and `claims[1]` has an unknown state
- **THEN** loading fails naming `claims[1].state`, not the missing purchase
- Covered by: none

#### Scenario: due on a broken watchlist
- **WHEN** `due` runs on a watchlist with a watch in an unknown state
- **THEN** it prints the path-prefixed message and exits with code 1
- Covered by: none

### Requirement: States and dates are taken as written
price-watch SHALL accept any listed state with any combination of the optional dates, and SHALL NOT
check dates against each other or against states, including a claim's dates against its purchase's
date. Fields it does not know SHALL be accepted when loading. No state changes on its own: there are
no state transitions yet.

#### Scenario: Sent claim without a sent date
- **WHEN** a claim has state `sent` and no `sent` date
- **THEN** the claim loads
- Covered by: none

#### Scenario: Checked before it was added
- **WHEN** a watch's `last_checked` is earlier than its `added`
- **THEN** the watch loads
- Covered by: none

#### Scenario: Claim drafted before its purchase
- **WHEN** a claim's `drafted` date is earlier than its purchase's `date`
- **THEN** the claim loads
- Covered by: none

#### Scenario: Unknown field
- **WHEN** a watch carries a field such as `buyer_email`
- **THEN** the watch loads and the loaded watch has the field; writing the watchlist leaves it out
  (see "Writing the watchlist")
- Covered by: none for loading; `test/watchlist.test.ts` › writing the watchlist › writes no field it
  does not know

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
`gone` SHALL NOT affect whether it is due. Valid purchases and claims SHALL NOT affect `due`; a
purchase or claim that breaks a field or reference rule fails `due` as any broken watchlist does.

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

#### Scenario: Claim in the old shape
- **WHEN** the watchlist has a due watch and a claim that embeds its purchase
- **THEN** `due` prints the path-prefixed old-shape message, lists nothing, and exits with code 1
- Covered by: `test/cli.test.ts` › due › fails clearly on a claim in the old shape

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
`usage: price-watch <due | check | report | send [--confirm]>` and exit with code 2.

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

#### Scenario: Usage names report
- **WHEN** `frobnicate` runs
- **THEN** it prints exactly `usage: price-watch <due | check | report | send [--confirm]>`
- Covered by: `test/cli.test.ts` › check and unknown commands › names report in the usage line

### Requirement: Purchase fields
A purchase SHALL have `shop`, `product` and `order_number` as non-empty strings, `date` as a calendar
date and `paid_price` as a number 0 or more. A purchase SHALL NOT need a watch or a claim, and SHALL
NOT need a shop file to load.

#### Scenario: Purchase with an empty order number
- **WHEN** a purchase has no `order_number`, or the empty string
- **THEN** loading fails with "purchases[0].order_number must be a non-empty string"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a purchase without an order number

#### Scenario: Paid price that is not a price
- **WHEN** a purchase's `paid_price` is -1 or the string "329"
- **THEN** loading fails with "purchases[0].paid_price must be a price, 0 or more"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a purchase whose paid price is not a price
  (the -1 case)

#### Scenario: Purchase date that is not a calendar date
- **WHEN** a purchase's `date` is "2026-11-31"
- **THEN** loading fails with "purchases[0].date must be a calendar date, YYYY-MM-DD"
- Covered by: none

#### Scenario: Purchase on its own
- **WHEN** the watchlist has one purchase, no watch for its product and no claim
- **THEN** it loads
- Covered by: `test/watchlist.test.ts` › watchlist › loads a purchase that has no watch and no claim

### Requirement: A purchase is identified by its shop and order number
No two purchases SHALL have the same `shop` and the same `order_number`; the second one SHALL be
rejected, naming both entries, the shop and the order number. Both are compared exactly, case
included. The same order number at two different shops SHALL be two purchases.

#### Scenario: Same purchase at the same shop twice
- **WHEN** `purchases[0]` and `purchases[1]` both have shop `shop-a` and order number `A-1000001`
- **THEN** loading fails with "purchases[1] has the same shop and order_number as purchases[0]:
  shop-a A-1000001"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects two purchases with the same shop and order
  number

#### Scenario: Same order number at two shops
- **WHEN** one purchase has shop `shop-a` and another shop `shop-b`, both with order number `1001`
- **THEN** both load
- Covered by: none

#### Scenario: Order numbers that differ only in case
- **WHEN** two purchases at `shop-a` have order numbers `A-1000001` and `a-1000001`
- **THEN** both load
- Covered by: none

### Requirement: Every claim names one purchase, and a purchase has at most one claim
Each claim's `shop` and `order_number` SHALL name exactly one purchase in the watchlist, matched
exactly. A claim that names no purchase SHALL be rejected. A purchase SHALL have at most one claim in
any state: a later claim for a purchase an earlier claim already names SHALL be rejected.

#### Scenario: Claim that names no purchase
- **WHEN** a claim has shop `shop-a` and order number `A-1000009` and no purchase has both
- **THEN** loading fails with "claims[0] names no purchase: none has shop shop-a and order_number
  A-1000009"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim that names no purchase

#### Scenario: Second claim for one purchase
- **WHEN** `claims[0]` is `sent` and `claims[1]` is `drafted`, and both name shop `shop-a` and order
  number `A-1000001`
- **THEN** loading fails with "claims[1] is a second claim for purchase shop-a A-1000001, after
  claims[0]; a purchase has at most one claim"
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a second claim for one purchase

#### Scenario: Claim at the wrong shop
- **WHEN** the only purchase with order number `A-1000001` is at `shop-a` and a claim names `shop-b`
  and `A-1000001`
- **THEN** loading fails with the "names no purchase" message for `claims[0]`
- Covered by: none

### Requirement: A claim in the old embedded shape is rejected
A claim that carries a `purchase` or a `product` key, whatever its value, SHALL be rejected before
any other rule for that claim is checked, with a message that names the new shape. The watchlist
SHALL NOT be migrated or changed.

#### Scenario: Claim that embeds its purchase
- **WHEN** a claim is `{"shop": "shop-a", "product": "A-MON27", "purchase": {"date": "2026-11-25",
  "paid_price": 329, "order_number": "A-1000001"}, "state": "drafted"}`
- **THEN** loading fails with "claims[0] is in the old shape (it carries purchase or product); a claim
  is now {"shop", "order_number", "state"} and names an entry in purchases", and the file is unchanged
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim in the old embedded shape

#### Scenario: Claim that carries only a product
- **WHEN** a claim has `shop`, `order_number`, `state` and `product`, and its purchase exists
- **THEN** loading fails with the same old-shape message
- Covered by: `test/watchlist.test.ts` › watchlist › rejects a claim that carries a product

### Requirement: Writing the watchlist
When price-watch writes the watchlist, it SHALL write a JSON object with `watches`, `purchases` and
`claims`, indented by two spaces and ending in a newline, each entry holding only the fields this spec
lists for it. Any other field, such as a buyer's name or email, SHALL NOT be written. Loading what was
written SHALL give the same watchlist, apart from fields this spec does not list. No command writes
the watchlist yet.

#### Scenario: Written and loaded again
- **WHEN** a watchlist with a watch, a purchase and a claim, some optional fields set and some not, is
  written and loaded again
- **THEN** the loaded watchlist equals the one written
- Covered by: `test/watchlist.test.ts` › writing the watchlist › loads back what it wrote

#### Scenario: Field it does not know
- **WHEN** a loaded purchase carries `buyer_email` and a loaded claim carries `buyer_name`, and the
  watchlist is written
- **THEN** the written file contains neither key, and every other field as it was
- Covered by: `test/watchlist.test.ts` › writing the watchlist › writes no field it does not know

#### Scenario: Optional field not set
- **WHEN** a watch with no `last_checked` is written
- **THEN** the written watch has no `last_checked` key, not `null`
- Covered by: `test/watchlist.test.ts` › writing the watchlist › loads back what it wrote

### Requirement: A broken watchlist is not written
Writing a watchlist that loading would reject SHALL fail with the message loading would give,
prefixed with the file's path, and SHALL leave the file as it was, or absent if it was absent.

#### Scenario: Two purchases with one order number
- **WHEN** a watchlist whose two purchases share shop `shop-a` and order number `A-1000001` is written
  over an existing file
- **THEN** writing fails naming `purchases[1]`, and the existing file is unchanged
- Covered by: `test/watchlist.test.ts` › writing the watchlist › refuses to write a watchlist that would
  not load

### Requirement: Money is compared in whole cents
price-watch SHALL compare amounts of money as whole cents, where an amount's cents are the amount
times 100, rounded to the nearest whole number. The watchlist SHALL keep amounts as
decimal numbers.

#### Scenario: An amount with float error
- **WHEN** the amount 19.99 is taken in cents
- **THEN** it is 1999, not 1998.9999999999998
- Covered by: `test/watchlist.test.ts` › money › compares 19.99 as 1999 cents

#### Scenario: Equal amounts written differently
- **WHEN** 0.1 + 0.2 and 0.3 are taken in cents
- **THEN** both are 30
- Covered by: `test/watchlist.test.ts` › money › compares 19.99 as 1999 cents

### Requirement: Money is written from cents with two decimals
An amount in whole cents SHALL be written as its whole units, a point, and exactly two digits of
cents, with no currency and no thousands separator. Cents that are negative, not whole, or too large
to be held exactly (above 9007199254740991) SHALL be refused, not written.

#### Scenario: Whole amount
- **WHEN** 32900 cents are written
- **THEN** the text is `329.00`
- Covered by: `test/watchlist.test.ts` › money › formats cents with two decimals

#### Scenario: Small and large amounts
- **WHEN** 1999, 5, 0 and 123456789 cents are written
- **THEN** the texts are `19.99`, `0.05`, `0.00` and `1234567.89`
- Covered by: `test/watchlist.test.ts` › money › formats cents with two decimals

#### Scenario: Cents that are not whole
- **WHEN** 1999.5, -1 or 1e23 cents are written
- **THEN** writing fails
- Covered by: `test/watchlist.test.ts` › money › refuses cents that are not whole and 0 or more

### Requirement: A purchase's last claimable date
A purchase's last claimable date SHALL be its `date` plus its shop file's `claim.window_days`
calendar days; its window is open up to and including that date. The number of days SHALL come from
the shop file whose `name` is the purchase's `shop`, never from a constant. Given a shop file for
another shop, it SHALL fail rather than give a date.

#### Scenario: Shop A's 14-day window
- **WHEN** a purchase at `shop-a` is dated 2026-11-25 and shop A's file has `window_days: 14`
- **THEN** its last claimable date is 2026-12-09
- Covered by: `test/watchlist.test.ts` › last claimable date › is the purchase date plus the shop's
  window

#### Scenario: Another window length
- **WHEN** a purchase dated 2026-11-25 is at a shop whose file has `window_days: 30`
- **THEN** its last claimable date is 2026-12-25
- Covered by: `test/watchlist.test.ts` › last claimable date › takes the window from the shop file

#### Scenario: Across a year end and a leap day
- **WHEN** a 14-day window starts on 2026-12-25, and another on 2028-02-20
- **THEN** the last claimable dates are 2027-01-08 and 2028-03-05
- Covered by: `test/watchlist.test.ts` › last claimable date › counts calendar days across a year end
  and a leap day

#### Scenario: Shop file for another shop
- **WHEN** the last claimable date of a `shop-a` purchase is asked for with the shop file named
  `shop-x`
- **THEN** it fails naming both shops
- Covered by: `test/watchlist.test.ts` › last claimable date › refuses a shop file for another shop
