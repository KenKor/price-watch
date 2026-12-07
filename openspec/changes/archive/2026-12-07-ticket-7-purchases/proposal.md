Ticket: #7
PRD: docs/prds/reviewed/watch-shop-a.md (decisions 3, 4, 9, 18; plan item 2a, the watchlist model)

# Proposal

## Why

A purchase exists on its own, whether or not a claim ever follows (GLOSSARY, *Purchase*). Today the
watchlist has no purchases: a claim embeds its purchase, so nothing records a purchase before a
price-protection drop, and nothing knows to look for one. `check` (#8, #9), `bought` (#10) and
`report` (#11) all need purchases as a list of their own, money compared without float error, and
the last claimable date of a purchase. This ticket is that prefactor.

## What Changes

- The watchlist gets a third list, `purchases`. A missing or null `purchases` is an empty list. Each
  purchase has a shop, a product, a date, the price paid and the shop's order number, checked with
  the same rules as today's fields.
- **BREAKING** A claim names its purchase by `shop` and `order_number`, and carries no `purchase`
  and no `product` (decision 4). A claim in today's embedded shape is rejected with a message that
  names the new shape. There is no migration: nothing writes the watchlist today, so only a
  hand-written file can have the old shape, and its owner edits it once.
- `(shop, order_number)` is unique among purchases, every claim names an existing purchase, and a
  purchase has at most one claim in any state (decision 18). Each break is rejected with a message
  naming the entries involved.
- A way to write the watchlist back. It writes only the fields the model knows, so order numbers
  and prices go into the file and a buyer's name or email never does, even when a hand edit put one
  in. It refuses to write a watchlist that loading would reject.
- Money (decision 9): amounts compare in integer cents, `Math.round(x * 100)`, so `19.99` is 1999
  cents, and whole cents format with two decimals, so 32900 cents is `"329.00"`. The file keeps
  decimal numbers.
- The last claimable date (decision 3): the purchase date plus the shop file's `window_days`, on
  calendar dates, inclusive. Shop A's purchase on 2026-11-25 is claimable until 2026-12-09.
- No command changes what it prints or writes. `due` reads the new shape; nothing calls the writer
  yet (`check` and `bought` will).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `watch-tracking`: the watchlist gains purchases; a claim refers to its purchase instead of
  embedding it; purchases are unique and claims must name one, at most one per purchase; the old
  claim shape is rejected; the watchlist can be written back with known fields only; money is
  compared in cents and formatted from cents; a purchase's last claimable date comes from its
  shop's window.

## Impact

- `src/watchlist.ts`: the `Purchase`, `Claim` and `Watchlist` types, `loadWatchlist`, and new
  `saveWatchlist`, `toCents`, `formatCents` and `lastClaimable`.
- `src/cli.ts`: none in behaviour; `due` loads through the changed `loadWatchlist`.
- `test/watchlist.test.ts`: the assertions of "is empty when the file does not exist" and "loads
  watches and claims" change to the new shape, as PRD item 2a names; the shared claim fixture moves
  to the new shape; new tests for the new rules.
- Any hand-written `watchlist.json` with an embedded claim stops loading until its owner moves the
  purchase into `purchases`. The file is git-ignored; no fixture in the repo has that shape.
- No new dependencies. No change to shop files, `send` or the send guard.
