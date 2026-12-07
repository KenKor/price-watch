# Proposal

## Why

A shop's claim desk is normally closed at the weekend, so a window whose last day is a Saturday or Sunday
leaves the buyer less time to claim than the window's length suggests. Moving that last day to the
following Monday gives the buyer a working day to claim. The `watch-shop-a` change kept weekends
out of scope on purpose; this change brings them in.

## What Changes

- A last claimable day that falls on a Saturday or Sunday moves to the following Monday: Saturday by two
  days, Sunday by one. A last day from Monday to Friday stays where it is.
- The move applies to every shop, without a setting in the shop file.
- Everything that uses the last claimable day follows it: drafting a claim in `check`, refusing a closed
  window in `send claim`, the window line and the closed-window warning in `bought`, and the closing-soon
  and past-their-window sections of `report`.
- The window still opens on the purchase date. A purchase dated on a weekend is not moved.
- **BREAKING (behaviour)**: this reverses the `claims` requirement that "No day SHALL be moved for
  weekends". A window whose last day falls on a weekend stays open one or two days longer than before. The
  watchlist format does not change, and there is nothing to migrate: the last day is computed, not stored.

Not in this change: public holidays, in any country (that would need a calendar per country); a per-shop
setting to switch the move off or choose other closing days; moving the purchase date.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `claims`: the requirement "The claim window includes its last day" changes. Its last claimable day moves
  from a Saturday or Sunday to the following Monday, where it used to never move.

## Impact

- `src/claim.ts`: `lastClaimableDay`, the one place the last day is computed. `check.ts`, `purchases.ts`
  and `report.ts` call it and need no changes of their own.
- `test/check.test.ts`: the test "does not move a last day that falls on a weekend" now expects the
  opposite. Changing that assertion is authorized by this change.
- `README.md` ("A weekend doesn't move it.") and the `GLOSSARY.md` entry **Claim window** describe the old
  rule and change with it.
- No new dependency. No change to the shop file format or the watchlist.
