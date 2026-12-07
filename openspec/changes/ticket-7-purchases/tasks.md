# Tasks

Worked with `/tdd`: in each task, write the named tests first, see them fail, then make them pass.
Test names are the ones the spec's `Covered by:` lines cite. Only the two assertion changes PRD item
2a names may change an existing assertion; any other existing test that goes red goes to `healer`.

## 1. Purchases and the new claim shape on load

- [x] 1.1 Change the types in `src/watchlist.ts` (`Purchase` gains `shop` and `product`; `Claim` becomes `shop, order_number, state, drafted?, sent?, reference?`; `Watchlist` gains `purchases`), move the `claim` fixture in `test/watchlist.test.ts` to the new shape and add a `purchase` fixture, and make the two PRD 2a assertion changes: "is empty when the file does not exist" expects `{ watches: [], purchases: [], claims: [] }`, and "loads watches and claims" loads a watch, a purchase and a claim and asserts the watch's `target_price`, the purchase's `paid_price` and `claims[0]?.order_number`; verify both are red, then green after 1.2
- [x] 1.2 Move the checks in `loadWatchlist` into one `validateWatchlist(data, fail)`: read `purchases` (missing or null is `[]`, a non-list fails "purchases must be a list"), the new top-level message "expected an object with watches, purchases and claims", `checkPurchase` (shop, product, date, paid_price, order_number with the existing checkers) between watches and claims, and `checkClaim` on the new fields; verify with new tests "reads a missing purchases list as empty", "rejects a purchases that is not a list", "rejects a purchase without an order number", "rejects a purchase whose paid price is not a price", "rejects a claim without an order number" and "loads a purchase that has no watch and no claim", plus `npm run lint`
- [x] 1.3 Reject the old claim shape first in `checkClaim` (a `purchase` or `product` key, whatever its value) with the spec's exact message; verify with "rejects a claim in the old embedded shape" (asserting the whole message) and "rejects a claim that carries a product", and add "fails clearly on a claim in the old shape" to the `due` block of `test/cli.test.ts` (exit code 1, the path-prefixed message, nothing listed)

## 2. Reference rules

- [x] 2.1 After every field rule, walk `purchases` into a map keyed on the exact pair `(shop, order_number)` and fail on a repeat, then walk `claims` and fail on a claim whose pair is not in the map or was already taken by an earlier claim, each with the spec's exact message; verify with "rejects two purchases with the same shop and order number", "rejects a claim that names no purchase" and "rejects a second claim for one purchase", each asserting the whole message, and that "rejects a claim in a state it does not know" still passes unchanged

## 3. Writing the watchlist

- [x] 3.1 Add `saveWatchlist(watchlist, path)`: copy each entry's known fields in the design's fixed order, skipping `undefined`; validate the copy with `validateWatchlist` and a `path`-prefixed `fail`; only then write `JSON.stringify(data, null, 2) + "\n"`; verify with new tests in a `writing the watchlist` block: "loads back what it wrote" (every field of every kind, optional ones set and unset, `toEqual` after reloading, and no `last_checked` key for a watch without one), "writes no field it does not know" (`buyer_email` on a purchase and `buyer_name` on a claim are absent from the file text) and "refuses to write a watchlist that would not load" (duplicate purchases: throws naming `purchases[1]`, existing file byte-for-byte unchanged)

## 4. Money and the window

- [x] 4.1 Add `toCents(x) = Math.round(x * 100)` and `formatCents(cents)` by integer arithmetic, throwing `RangeError` on cents that are negative or not whole; verify with a `money` block: "compares 19.99 as 1999 cents" (also `toCents(0.1 + 0.2)` and `toCents(0.3)` are both 30), "formats cents with two decimals" (32900, 1999, 5, 0 and 123456789 give `329.00`, `19.99`, `0.05`, `0.00`, `1234567.89`) and "refuses cents that are not whole and 0 or more" (1999.5 and -1)
- [x] 4.2 Add `lastClaimable(purchase, shop)` returning `addDays(purchase.date, shop.claim.window_days)` and throwing an `Error` naming both shops when `shop.name !== purchase.shop`, with `import type { Shop }` from `src/shop.ts`; verify with a `last claimable date` block: "is the purchase date plus the shop's window" (shop A's file from `loadShops("shops")`, 2026-11-25 gives 2026-12-09), "takes the window from the shop file" (a 30-day shop built with `parseShop`, 2026-12-25), "counts calendar days across a year end and a leap day" (2026-12-25 to 2027-01-08, 2028-02-20 to 2028-03-05) and "refuses a shop file for another shop"; and verify by search that no `14` appears in the new code

## 5. Whole-change checks

- [x] 5.1 Verify the suite is green and the types check: `npm test` and `npm run lint` both pass
- [x] 5.2 Verify every `Covered by:` line in `specs/watch-tracking/spec.md` that names a test matches a test of that name in `test/`, with `npx vitest run --reporter=verbose` and a search for each name
- [x] 5.3 Verify the change is valid: `openspec validate ticket-7-purchases --strict` reports it valid
- [x] 5.4 Verify scope: `git diff openspec-brownfield --stat` shows changes only in `src/watchlist.ts`, `test/watchlist.test.ts`, `test/cli.test.ts` and `openspec/changes/ticket-7-purchases/`, and no buyer name or email in any fixture or test

## Workflow follow-up

- Review with `/code-review` and open the PR with `/pr`; the PR body links #7 (already closed by the
  earlier build on `main`).
- After the PR merges, archive with `/opsx:archive` in merge order, then verify
  `openspec/specs/watch-tracking/spec.md` has the purchase, reference, writing, money and window
  requirements.
- In the same archive commit, edit the Purpose of `openspec/specs/watch-tracking/spec.md` (a delta
  cannot change it) to: "Keeps the person's watchlist of watches, purchases and claims, with their
  states and dates, and tells them which watches are due for a price check on a given day."
