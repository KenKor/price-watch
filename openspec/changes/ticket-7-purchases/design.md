# Design

## Context

See proposal.md for why. Today `src/watchlist.ts` defines `Purchase` as `{ date, paid_price,
order_number }` embedded in `Claim`, alongside the claim's `product`. `loadWatchlist` reads `watches`
and `claims` (each `?? []`), runs `checkWatch` and `checkClaim` on every entry with the shared
`checkString`, `checkPrice`, `checkOneOf` and `checkDate`, and reports the first problem through a
path-prefixed `fail`. Nothing writes the file. `addDays` already gives calendar-date arithmetic in
UTC on `YYYY-MM-DD` strings; `due` uses it. The shop file's `claim.window_days` is already parsed and
checked as a positive whole number by `parseShop` in `src/shop.ts`. The only code that reads
`Claim.purchase` or `Claim.product` is `checkClaim` itself and the test "loads watches and claims".

## Goals / Non-Goals

**Goals:**
- One validator serves loading and writing, so nothing can be written that would not load again.
- The writer can never put a field into the file that the model does not name.
- The helpers that #8 to #11 need (cents, the cents formatter, the last claimable date) exist,
  tested, before those tickets start.

**Non-Goals:**
- Any command calling the writer. `check` (#8, #9) and `bought` (#10) do, and each modifies the
  living requirement "Nothing writes the watchlist", which this change leaves as it is.
- Whether a window is open on a given day, and which purchases have no claim. #9 and #11 compare
  `today <= lastClaimable(...)` themselves.
- Migrating an old-shape file. Decision 4: the owner edits it once.
- Checking a purchase's `shop` against the shop files at load time. `due` does not need it, and
  `lastClaimable` refuses a mismatched shop when it is asked.

## Decisions

**Everything stays in `src/watchlist.ts`.** PRD item 2a places `saveWatchlist`, `toCents`, the
formatter and `lastClaimable` there. Alternative: a `src/money.ts` for the two money helpers. Not
taken: they are two one-line functions with no other home yet, and the PRD is the reviewed design.
Moving them later is a refactor ticket.

**Types.** `Purchase` becomes `{ shop, product, date, paid_price, order_number }`. `Claim` becomes
`{ shop, order_number, state, drafted?, sent?, reference? }`, losing `product` and `purchase`.
`Watchlist` becomes `{ watches, purchases, claims }`.

**Validation is one function over parsed data.** `loadWatchlist` keeps reading and parsing; the
checks move into one `validateWatchlist(data, fail)` that returns the typed `Watchlist`. The order is
the spec's: top level; `watches`, `purchases`, `claims` are lists; each watch, each purchase
(`checkPurchase`: shop, product, date, paid_price, order_number, with the existing checkers), each
claim; then the reference rules. The reference rules run after every field rule, so a broken field
is always reported before a reference problem, and they run in one pass: walk `purchases` into a
`Map` keyed on the pair `(shop, order_number)`, failing on a key already present; then walk
`claims`, failing on a key the map lacks or a key an earlier claim already took. Keys compare
exactly (the spec's "case included"). Alternative: check references inside `checkClaim`, claim by
claim. Not taken: `claims[0]`'s missing purchase would then be reported before `claims[1]`'s broken
state, against the spec's "field rules first" order (scenario "Broken claim and claim naming no
purchase").

**The old shape is found by key, first.** `checkClaim` starts with `"purchase" in entry ||
"product" in entry` and fails with the old-shape message before checking `order_number`. Checked
first because an old claim has no `order_number`, and "claims[0].order_number must be a non-empty
string" would send its owner the wrong way. Key presence rather than a valid embedded purchase, so a
half-edited claim (`purchase: null`, or a `product` left behind) is caught too. Alternative: detect
only `purchase`. Not taken: a stray `product` would then load as an unknown field and vanish silently
on the next write; the PRD says a claim carries no product.

**The writer copies known fields, validates, then writes.** `saveWatchlist(watchlist, path)` builds a
plain object: for each entry, the fields its kind names, in a fixed order (the order of the type
above; watch: `shop, product, target_price, state, added, last_checked, last_price`), skipping a
field whose value is `undefined`. It runs `validateWatchlist` on that object with a `fail` that
prefixes `path`, and only then calls `writeFileSync(path, JSON.stringify(data, null, 2) + "\n")`.
Alternatives: write entries as loaded (would echo a hand-added `buyer_email`, against decision 12);
strip a list of known personal fields (a denylist misses the next one). Loading still keeps unknown
fields, as the baseline says; changing that is not asked and would change `due`'s inputs for nothing.

**Money: `toCents(x) = Math.round(x * 100)` and `formatCents(cents)` by integer arithmetic.**
`formatCents` throws a `RangeError` unless `Number.isSafeInteger(cents) && cents >= 0` (whole and exact), then writes
`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`. Alternative: `(cents /
100).toFixed(2)`. Not taken: it goes back through a float, which is what cents avoid, and it would
quietly round a non-whole input instead of refusing it.

**`lastClaimable(purchase, shop)` takes the `Shop`, not a number.** It returns `addDays(purchase.date,
shop.claim.window_days)` and throws an `Error` naming both shops when `shop.name !== purchase.shop`.
Taking the whole shop file means no caller can pass `14`; the review check "the code never assumes
14" becomes a type, not a habit. It throws a plain `Error`, not `WatchlistError`: a mismatch is a
caller's bug, not a broken file, and `main` should not print it as one. `watchlist.ts` gains an
`import type { Shop }` from `shop.ts`; `shop.ts` imports nothing from `watchlist.ts`, so there is no
cycle.

**Delta shape.** Scenario names the baseline already has are kept and their content rewritten
(archive refuses a MODIFIED block that drops one). So "Claim without a purchase" now means a claim
with no `order_number`, and "Purchase without an order number" under *Claim fields* means the
purchase a claim names. New scenarios name the tests the tasks write, by their planned vitest names.

**Test changes under authority.** PRD item 2a names two assertion changes: "is empty when the file
does not exist" (now expects `purchases: []` too) and "loads watches and claims" (now reads
`claims[0]?.order_number` and `purchases[0]?.paid_price`). The shared `claim` fixture in
`test/watchlist.test.ts` moves to the new shape, and a `purchase` fixture joins it; "rejects a claim
in a state it does not know" uses that fixture with its assertion unchanged. `test/cli.test.ts`
writes `{ watches, claims: [] }`, which still loads, so its existing cases do not change.

## Risks / Trade-offs

- [A hand-written watchlist with an embedded claim stops loading, and `due` with it] → the message
  names the new shape; the Migration Plan below is what its owner does. The file is git-ignored and
  no repo fixture has the old shape.
- [`writeFileSync` is not atomic: a crash mid-write could leave a truncated file] → the file is
  small and written once per command; nothing writes it until #9/#10. A temp-file-and-rename write
  can come with the first command that writes, if wanted.
- [A field added to a type but not to the writer's field list is silently dropped] → "loads back what
  it wrote" round-trips every field of every kind, optional ones set, so a missed field fails it.
- [`lastClaimable` with a huge `window_days` (thousands of years) gives a malformed date, as `addDays`
  does past 9999] → `parseShop` accepts any positive whole number. Not handled here; no real shop
  has such a window. Noted for a shop-file baseline.
- [`toCents` rounds half-cents through float (`1.005 * 100` is `100.49999…`, so 100)] → prices are
  written with at most two decimals; decision 9 fixes the formula.

## Migration Plan

No code migration. The owner of a hand-written `watchlist.json` with old-shape claims edits it once:
for each claim, add a purchase `{ shop, product, date, paid_price, order_number }` to `purchases`
from the claim's `shop`, `product` and `purchase`, then remove `product` and `purchase` from the
claim and give it `order_number`. Rollback is reverting the PR; a file already in the new shape would
then fail the old loader's "claims[0].purchase must be an object".
