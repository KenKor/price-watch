# report Specification

## Purpose

Shows the buyer what needs their attention: claims about to run out of time, claims that already have, watches
that stopped reading, and purchases still protected without a claim.

## Requirements

### Requirement: report lists drafted claims closing soon
`price-watch report` SHALL list every `drafted` claim whose last claimable day is today or one of the next two
days, with its shop, order number, product and last claimable day, soonest first. The three days SHALL be a
fixed constant.

#### Scenario: Last day today
- **WHEN** today is 2026-12-15 and a drafted claim's last claimable day is 2026-12-15
- **THEN** it is listed as closing soon with last claimable day 2026-12-15

#### Scenario: Last day in three days
- **WHEN** today is 2026-12-12 and a drafted claim's last claimable day is 2026-12-15
- **THEN** it is not listed as closing soon

### Requirement: report lists drafted claims past their window
`report` SHALL list every `drafted` claim whose window has closed, with its shop, order number, product and
last claimable day, until the buyer sets its outcome.

#### Scenario: Window closed yesterday
- **WHEN** today is 2026-12-16 and a drafted claim's last claimable day was 2026-12-15
- **THEN** it is listed as past its window

### Requirement: report lists stale watches
`report` SHALL list every `stale` watch with its shop, product and the date of its last good reading, or
`never` when it has none.

#### Scenario: Never read
- **WHEN** a watch is `stale` and has no `last_checked`
- **THEN** it is listed with `never`

### Requirement: report counts unclaimed purchases
`report` SHALL end with one line counting the purchases whose window is open and which have no claim.

#### Scenario: Two protected purchases
- **WHEN** two purchases are in their window without a claim
- **THEN** the last line says 2 purchases are still in their window with no claim

#### Scenario: Nothing to report
- **WHEN** no section has entries and the count is 0
- **THEN** `report` says there is nothing to act on and exits 0
