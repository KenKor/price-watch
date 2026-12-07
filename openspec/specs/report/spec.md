# report Specification

## Purpose

Gives the person a local, read-only overview of what needs attention: drafted claims whose
price-protection window is about to close, stale watches, and purchases that could still be claimed.

## Requirements

### Requirement: report reads only
`report` SHALL NOT create, change or delete the watchlist file or any shop file, and SHALL NOT send
anything. It SHALL exit with code 0 once it has printed the report.

#### Scenario: Watchlist and shop file unchanged
- **WHEN** `report` runs on an existing watchlist with a watch, a purchase and a drafted claim
- **THEN** the watchlist file's bytes and the shop file's bytes are the same as before, and it exits
  with code 0
- Covered by: `test/report.test.ts` › report › leaves the watchlist file as it was

#### Scenario: No watchlist file
- **WHEN** `report` runs and the watchlist file does not exist
- **THEN** it prints every section as `none`, the count as 0, exits with code 0, and no watchlist file
  exists afterwards
- Covered by: `test/report.test.ts` › report › reports nothing on an empty watchlist and creates no file

### Requirement: What report prints
`report` SHALL print `<today> report`, then `Claims closing within 3 days:` and its lines, then
`Stale watches:` and its lines, then `Purchases in their window without a claim: <n>`. Each listed line
SHALL start with two spaces and separate its fields with two spaces. A section with nothing to list
SHALL print `  none`. Lines within a section SHALL follow watchlist order. Arguments after `report`
SHALL be ignored.

#### Scenario: The PRD's 2026-12-07 sample
- **WHEN** today is 2026-12-07, shop A's window is 14 days, and the watchlist holds a `watching` watch
  for `shop-a` `A-MON27`, a purchase `A-1000001` of `A-MON27` on 2026-11-25 at 329.00, and a `drafted`
  claim for `shop-a` `A-1000001` drafted 2026-12-02
- **THEN** it prints exactly these lines:
  `2026-12-07 report`,
  `Claims closing within 3 days:`,
  `  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09`,
  `Stale watches:`,
  `  none`,
  `Purchases in their window without a claim: 0`
- Covered by: `test/report.test.ts` › report › prints the PRD's 2026-12-07 sample

#### Scenario: Watchlist order
- **WHEN** the watchlist lists a drafted claim claimable until 2026-12-09 before one claimable until
  2026-12-07, and a stale watch for `A-MON28` before one for `A-MON27`
- **THEN** each section lists them in that order, not sorted by date or product
- Covered by: `test/report.test.ts` › report › keeps watchlist order within a section

#### Scenario: Extra arguments
- **WHEN** `report --bogus x` runs
- **THEN** it prints the same report as `report` and exits with code 0
- Covered by: `test/report.test.ts` › report › ignores extra arguments

### Requirement: Today is the local calendar date for report
`report` SHALL take today as the date on the person's own computer's calendar, `YYYY-MM-DD`, the same
way `due` does.

#### Scenario: Running report
- **WHEN** `report` runs from the command line
- **THEN** it uses the local date as today and prints it at the start of its output
- Covered by: none (tests inject today)

### Requirement: Claims closing within 3 days
The section SHALL list every `drafted` claim whose purchase's last claimable date (as watch-tracking
defines it, from the shop file) is on or after today and on or before today plus 2 days. Each line SHALL hold the shop, the purchase's product, `order
<order_number>`, `drafted <date>` when the claim has a drafted date, and `claimable until <date>`.
Claims in any other state SHALL NOT be listed.

#### Scenario: Boundaries of the 3 days
- **WHEN** today is 2026-12-07, the window is 14 days, and there are drafted claims on purchases dated
  2026-11-23, 2026-11-25 and 2026-11-26
- **THEN** the claims claimable until 2026-12-07 (today) and 2026-12-09 (today + 2) are listed, and the
  one claimable until 2026-12-10 (today + 3) is not
- Covered by: `test/report.test.ts` › report › lists claims closing today and in two days, not in three

#### Scenario: Window from the shop file
- **WHEN** today is 2026-12-07, a shop's `window_days` is 7, and a drafted claim's purchase is dated
  2026-12-02
- **THEN** the claim is listed with `claimable until 2026-12-09`
- Covered by: `test/report.test.ts` › report › takes the window from the shop file

#### Scenario: Window already closed
- **WHEN** today is 2026-12-07 and a drafted claim's last claimable date is 2026-12-06
- **THEN** the claim is not listed under `Claims closing within 3 days:`
- Covered by: `test/report.test.ts` › report › does not list a claim whose window has closed

#### Scenario: Claim already sent
- **WHEN** a `sent` claim's last claimable date is today
- **THEN** it is not listed
- Covered by: `test/report.test.ts` › report › lists only drafted claims

#### Scenario: Claim with no drafted date
- **WHEN** a drafted claim has no `drafted` date and its window closes tomorrow
- **THEN** its line leaves out the `drafted <date>` field:
  `  shop-a  A-MON27  order A-1000001  claimable until <date>`
- Covered by: `test/report.test.ts` › report › leaves out a drafted date the claim does not have

### Requirement: Stale watches
The section SHALL list every watch in state `stale`, as its shop, its product and
`last good check <last_checked>`, or `never checked` when it has no `last_checked`. Watches in any
other state SHALL NOT be listed.

#### Scenario: The PRD's 2026-12-04 example
- **WHEN** today is 2026-12-04, the watch for `shop-a` `A-MON27` is `stale` with `last_checked`
  2026-12-03, and the drafted claim on the 2026-11-25 purchase is claimable until 2026-12-09
- **THEN** `Claims closing within 3 days:` prints `  none`, and `Stale watches:` prints
  `  shop-a  A-MON27  last good check 2026-12-03`
- Covered by: `test/report.test.ts` › report › shows a stale watch with its last good check

#### Scenario: Stale and never checked
- **WHEN** a `stale` watch has no `last_checked`
- **THEN** it is listed as `  shop-a  A-MON27  never checked`
- Covered by: `test/report.test.ts` › report › shows a stale watch that was never checked

#### Scenario: Other states
- **WHEN** the watchlist has watches in `watching`, `dropped`, `alerted` and `gone`, and none `stale`
- **THEN** `Stale watches:` prints `  none`
- Covered by: `test/report.test.ts` › report › lists only stale watches

### Requirement: Purchases in their window without a claim
The final line SHALL count every purchase whose date is on or before today, whose last claimable date
is on or after today, and that has no claim in any state.

#### Scenario: What is counted
- **WHEN** today is 2026-12-07, the window is 14 days, and there are six purchases: dated 2026-11-30
  with no claim, 2026-11-23 with no claim (last day today), 2026-12-07 with no claim (bought today),
  2026-11-20 with no claim (closed 2026-12-04), 2026-12-01 with a `sent` claim, and 2026-12-08 with
  no claim (in the future)
- **THEN** it prints `Purchases in their window without a claim: 3`
- Covered by: `test/report.test.ts` › report › counts purchases in their window that have no claim

### Requirement: Every purchase names a known shop
`report` SHALL load every shop file in the shops directory, as `due` does, before printing anything.
If a purchase names a shop with no shop file, `report` SHALL print an error naming the watchlist
path, the shop and the shops directory, print no report, and exit with code 1.

#### Scenario: Purchase without a shop file
- **WHEN** a purchase names `shop-z` and there is no shop file for it
- **THEN** `report` prints a message containing the watchlist path and `shop-z`, and exits with code 1
- Covered by: `test/report.test.ts` › report › fails clearly on a purchase for a shop without a shop file

### Requirement: Broken watchlist stops the report
A watchlist that fails to load SHALL make `report` print the loader's path-prefixed message, print no
report, and exit with code 1.

#### Scenario: report on a broken watchlist
- **WHEN** `report` runs on a watchlist with a watch in an unknown state
- **THEN** it prints the path-prefixed message naming `watches[0].state` and exits with code 1
- Covered by: `test/report.test.ts` › report › reports a broken watchlist and prints no report
