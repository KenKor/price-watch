# watches Specification

## Purpose

Follows one product's price at one shop against the buyer's target price: which watches are due, and how each
reading moves a watch through its states so that the buyer gets one alert per crossing below the target.

## Requirements

### Requirement: check reads every due watch
`price-watch check` SHALL take a reading for every watch that `due` lists, apply it, look for
price-protection drops (see the claims capability), write the watchlist once at the end, and print one line
per watch with its new state and price.

#### Scenario: Nothing due
- **WHEN** no watch is due
- **THEN** `check` prints that nothing is due, takes no readings, and leaves the watchlist unchanged

#### Scenario: One due watch
- **WHEN** one watch is due and its reading succeeds
- **THEN** `check` prints one line with the shop, the product, the new state and the price, and exits 0

#### Scenario: Failed reading does not fail the run
- **WHEN** one due watch gets a failed reading and another a good one
- **THEN** both are recorded, the failed one's line gives its reason, and `check` exits 0

### Requirement: A watch is due by its last good reading
A watch SHALL be due when it is not `gone` and either has no `last_checked` or was last checked at least its
shop's `check_every` days ago. `last_checked` SHALL record the date of the last good reading, in stock or not.

#### Scenario: Stale watch is due again
- **WHEN** a watch got a failed reading today and its last good reading was yesterday, on a shop checked
  every day
- **THEN** the watch is due on the next run

### Requirement: Target drops are strictly below the target
A target drop SHALL be an in-stock reading whose price, in cents, is strictly below the watch's target price.

#### Scenario: Price equal to the target
- **WHEN** the target is 299.00 and an in-stock reading is 299.00
- **THEN** there is no target drop

#### Scenario: One cent below
- **WHEN** the target is 299.00 and an in-stock reading is 298.99
- **THEN** there is a target drop

### Requirement: Good in-stock readings move the watch
On a good in-stock reading, price-watch SHALL record `last_price` and `last_checked` and set the state:
from `watching` or `stale`, a target drop gives `dropped`, otherwise `watching`; from `dropped` or `alerted`,
a target drop keeps the state, otherwise `watching`.

#### Scenario: First crossing
- **WHEN** a `watching` watch gets a target drop
- **THEN** it becomes `dropped`

#### Scenario: Further fall after the alert
- **WHEN** an `alerted` watch gets a lower price that is still a target drop
- **THEN** it stays `alerted` and no new alert is pending

#### Scenario: Price recovers
- **WHEN** an `alerted` or `dropped` watch gets a price at or above the target
- **THEN** it becomes `watching`, and the next target drop makes it `dropped` again

#### Scenario: Stale between two drops
- **WHEN** an `alerted` watch gets a failed reading and then a target drop
- **THEN** it becomes `stale` and then `dropped`, so a second alert is pending

### Requirement: Out-of-stock readings trigger nothing
On a good out-of-stock reading, price-watch SHALL record `last_price` and `last_checked`. A `stale` watch
SHALL become `watching`; any other state SHALL stay as it was.

#### Scenario: Out of stock below the target
- **WHEN** a `watching` watch gets an out-of-stock reading below its target
- **THEN** it stays `watching` and records the price

### Requirement: Failed readings make the watch stale
On a failed reading, the watch SHALL become `stale`, and `last_price` and `last_checked` SHALL keep their
values.

#### Scenario: Price element changed
- **WHEN** a `watching` watch with `last_price` 329.00 gets a failed reading
- **THEN** it becomes `stale` and `last_price` stays 329.00

### Requirement: Only the buyer sets gone
price-watch SHALL never set a watch to `gone` itself, not even on an HTTP 404. A `gone` watch SHALL not be
checked, and its shop file need not exist.

#### Scenario: 404 on the product page
- **WHEN** the shop's page answers 404
- **THEN** the watch becomes `stale`, not `gone`
