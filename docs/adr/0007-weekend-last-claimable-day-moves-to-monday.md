# A last claimable day on a weekend moves to Monday, for every shop

The last claimable day is the purchase date plus the shop's `claim.window_days`. When that day falls
on a Saturday or a Sunday, it moves to the following Monday (`lastClaimable`, `src/watchlist.ts`).
This decides when `report` stops listing a claim as closing, when it first lists it as closed, and
the last day `send claim` accepts it. We did this because shop A's price-protection terms say so: its
customer service is closed at weekends, and it still honours a claim it receives on the Monday after
a window that ended at the weekend. Without the shift, price-watch would close the window a day or
two before shop A does and lose money shop A still owes.

From `docs/prds/completed/watch-shop-a.md`, D-5 (amending decision 3).

## Considered options

- **A per-shop setting in the shop file.** Rejected for now: shop A is the only shop. It should be
  added when a second shop's terms differ.
- **No shift.** Rejected: it closes the window before shop A does.

## Consequences

This is a known and accepted exception to two lines in `docs/agents/review-checks.md`. "Claim windows
are calendar days from the purchase date" is no longer exactly true, and "Shop files are data" does
not hold for this rule: it comes from shop A's terms but lives in `src/` and applies to every shop.
The next shop whose terms differ should move the rule into the shop file rather than add a second
hard-coded rule.
