Ticket: #11
PRD: docs/prds/reviewed/watch-shop-a.md (decisions 1 and 3; plan item 4)

# Proposal

## Why

A price-protection claim that the person does not see before its window closes is lost money
(decision 1). price-watch has no way to show what needs attention: drafted claims about to close,
watches whose last check failed, and purchases that could still be claimed. `report` gives that
overview locally, without writing or sending anything.

## What Changes

- New command `price-watch report`. It prints `<today> report` and then three sections:
  - `Claims closing within 3 days:` every `drafted` claim whose last claimable date is from today to
    today + 2 (`REPORT_DAYS = 3`, today included), with shop, product, order number, drafted date and
    last claimable date.
  - `Stale watches:` every `stale` watch with its last good check date.
  - A final line, `Purchases in their window without a claim: <n>`.
- The last claimable date is watch-tracking's: the purchase date plus the shop file's
  `claim.window_days`, inclusive (decision 3). No window length is assumed.
- An empty section prints `none`.
- `report` writes nothing and sends nothing. It reads the watchlist and the shop files only.
- The usage line gains `report`.
- Not in this change: the `Window closed, not sent:` section (D-1, ticket #17). The PRD's sample
  output for 2026-12-07 includes that section. This change prints the sample without those two lines,
  and #17 adds them. See design.md, decision 1.

## Requires

The report reads purchases as their own list, claims that name their purchase by
`(shop, order_number)`, and the last claimable date. That model comes from ticket #7, merged (#38) and
archived on this branch at `dfaf30a`; watch-tracking's "A purchase's last claimable date" defines the
date this change uses.

## Capabilities

### New Capabilities

- `report`: the read-only `report` command: which claims, watches and purchases it lists or counts,
  and what it prints.

### Modified Capabilities

- `watch-tracking`: the requirement "Commands that do not work yet" changes its usage line to include
  `report`, and `report` is no longer an unknown command.

## Impact

- New code: `src/report.ts` (builds the report's lines from the watchlist, the shops and today).
- Changed code: `src/cli.ts` (the `report` case, the usage line, and a shops-by-name helper shared with
  `due`); `src/watchlist.ts` exports `purchaseKey`, which its reference check already used.
- `GLOSSARY.md`: "Report" gains the unclaimed-purchase count.
- Uses from #7: the `purchases` list and the last-claimable-date helper in `src/watchlist.ts`.
- Tests: a new `test/report.test.ts`. `test/cli.test.ts` gains a case that the usage line names
  `report`; its existing "prints usage for an unknown command" matches only `usage: price-watch` and
  needs no change.
- No new dependency. No change to shop files, the send guard or the hook.
