# Design

## Context

See proposal.md for the motivation and the specs for the requirements. The skeleton on this branch has:

- `src/cli.ts` with a working `due` command, a `check` stub, and a `send` that only decides the mode.
- `src/shop.ts`, which loads and validates shop files.
- `src/watchlist.ts`, which loads and validates the watchlist. It has no writer, and its claims embed their
  purchase.
- `src/send.ts`, with the `--confirm` guard and no channel.
- `.claude/hooks/deny-outward-send.sh`, which denies an agent's `price-watch send` unless it has `--confirm`
  and the buyer's marker `.price-watch/confirmed`. The hook consumes the marker before the command runs.

Shop A is a static page served on localhost by `npm run site`. Its price is in the HTML. Its claim form
submits nothing to a server: the page's own script makes the `SA-nnnnnn` reference in the browser.
`docs/agents/review-checks.md` sets the invariants this design keeps: confirmed sends, calendar-day windows
taken from the shop file, no personal data in fixtures or logs, shop behaviour as data, and the page as
untrusted content.

## Goals / Non-Goals

**Goals:**
- Every outside effect (HTTP, SMTP, browser, clock, environment) enters through one injected seam, so
  `npm test` touches no network and needs no browser, except one opt-in integration test.
- Read the watchlist once and write it once per command, atomically.
- Keep every decision rule a pure function over plain data: transitions, drafting, windows, the report.

**Non-Goals:**
- Concurrency: two price-watch commands running at once can lose a write. One buyer runs one command at a time.
- More than one product per URL. A shop file names one fixed `price.url`.

## Decisions

**1. Effects through `CliEnv`.** `CliEnv` grows `fetch`, `mailer`, `submitter` and `vars` (environment
variables). `defaultEnv()` wires the real ones. Commands take what they need from `env`, and tests pass
fakes. *Alternative:* module mocks in vitest. Rejected: an explicit seam is clearer and is already the
pattern for `today` and `print`.

**2. Modules.** Each module does one job:
- `reading.ts`: page text plus shop plus product becomes a reading. Pure, apart from the injected fetch,
  with a per-run cache keyed by URL.
- `check.ts`: the transitions and drafting, pure, as reading plus watchlist in and watchlist out.
- `claim.ts`: the window, filling the form, and the `send claim` steps.
- `alerts.ts`: builds the email.
- `report.ts`: builds the report.
- `submit-browser.ts` and `mail-smtp.ts`: the two real adapters.

`cli.ts` keeps only argument parsing and wiring.

**3. Money in cents inside, euros in the file.** `watchlist.json` keeps prices as numbers in euros (329 or
329.5), because the buyer edits it by hand. The loader refuses more than two decimals and converts to whole
cents, and every comparison is in cents. The writer turns cents back into euros. *Alternative:* storing cents.
Rejected: that's hostile to hand-editing, which is how outcomes are set.

**4. Watchlist shape.** `{ watches, purchases, claims }`:
- A **purchase** is `{ shop, product, date, paid_price, order_number }`.
- A **claim** is `{ shop, order_number, state, drafted?, sent?, reference? }`.

A `sent` claim with no `reference` *is* the "without a reference" case, so there's no extra flag, and the
buyer settles it by adding the reference by hand. The loader checks that every claim names a purchase, that
no two claims name the same one, and that order numbers are unique per shop. Writing goes to a temp file in
the same directory and is then renamed over the original.

**5. Product names are restricted.** The product check fills `{{ product }}` into a CSS selector, so product
names must match `^[A-Za-z0-9._-]+$`. The loader and `bought` both check this. That makes a quote or bracket
in a product name a validation error, not a broken or widened selector.

**6. Shop file additions.**
- `price.product_check` is a required string containing `{{ product }}`. Shop A's is
  `'#product[data-sku="{{ product }}"]'`.
- Form-field templates are checked at load against the known placeholders: `purchase.order_number`,
  `purchase.paid_price`, `price.today`, `buyer.full_name` and `buyer.email`. An unknown placeholder is a
  shop-file error, not a blank field at send time.
- Every selector (price, stock marker, product check, claim form, submit button, receipt) is tried once at
  load with `node-html-parser`. One that doesn't parse is a shop-file error naming the field, not a crash in
  every `check`. The claim form selectors run in Playwright, whose selector engine accepts more than this
  parser (such as `:has-text(...)`); such a selector is refused at load, a known limit.
- A shop is held unless `dry_run` is exactly `false`.

**7. HTML parsing with `node-html-parser`.** It's already installed and supports the attribute selectors
in use, and the price is in the static HTML. It moves from dev dependencies to dependencies. *Alternative:*
reading prices in the browser. Rejected: it needs Chromium for every `check` and is slower.

**8. Strict price read.** The pattern is `^(€|EUR)\s?(\d+)(\.\d{1,2})?$` after trimming, with the
symbol-to-code map kept small (€ is EUR, $ is USD, £ is GBP) so that it can recognise another currency. Any
other shape is `price text is not a price`. The matched text is never echoed.

**9. Claim submission with Playwright, headless Chromium.** The submitter opens `price.url`, fills fields by
`name` inside `claim.form.selector`, ticks the `true` fields, and clicks `claim.form.submit`. It then waits up
to 10 s for `claim.receipt.selector` to be visible and returns its text. It reports two distinct outcomes:
*failed before the click* (the claim stays `drafted`) and *clicked* (with or without receipt text). The
browser context aborts the HTTP(S) requests that go through its route handler to other origins than
`price.url`'s, closes the WebSockets to them that the page opens with `new WebSocket(url)` and uses normally,
blocks service workers, and removes `Worker` and `SharedWorker` from every page and frame with an init
script, because `routeWebSocket` doesn't see a WebSocket opened inside a worker. These blocks are a
tripwire, not a wall, like the send hook: they catch a page script that sends the filled-in data elsewhere
in those ways, but a hostile page can get around them (`_apiConnect()` on a WebSocket, a speculation-rules
prefetch or prerender, a same-origin request that redirects to another site, DNS prefetch, WebRTC). The held
shop and the buyer's confirmed send for one claim decide whether the browser starts at all. Once the buyer
releases a shop and confirms a send, a hostile page can send the buyer's name, email and order number
elsewhere, so until #42 the buyer releases a shop only if they trust its page. A local proxy that lets only
the shop's origin through would make the blocks a wall: #42. *Alternative:* an HTTP POST. Rejected: Shop A's
form posts nothing.

**10. The form price comes from the HTTP reading.** `send claim` takes its fresh reading through
`reading.ts`, the same path `check` uses, and then hands fixed values to the browser. The browser fills
fields and reads the receipt, and decides nothing.

**11. SMTP with nodemailer.** The variables are `PRICE_WATCH_SMTP_URL` (for example
`smtps://user:pass@host:465`), `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`. The email goes from
and to the buyer's address. The SMTP URL is never printed: a dry run shows the recipient, subject and body.

**12. The CLI checks `--confirm`; the hook checks the marker.** The hook removes the marker before letting an
agent's command run, so the CLI can't also require it. The buyer's own terminal needs only `--confirm`, plus
the shop being released. That's the behaviour the skeleton already has, and the two layers stay separate.

**13. Exit codes.** 0 for success, a clean dry run, or nothing to do. 1 for a refusal or failed send,
including a sent claim without a reference. 2 for usage errors. A failed reading inside `check` doesn't fail
the run.

## Risks / Trade-offs

- [The browser submits, but the process dies before the watchlist is written] → The claim stays `drafted`
  and could be sent twice. Mitigation: write the watchlist with the claim as `sent` without a reference
  *before* the click, then add the reference afterwards. A crash then leaves the safe state that the claims
  spec requires.
- [Playwright adds a large install and a browser download] → It's needed only by `send claim --confirm`, and
  the adapter imports it lazily. The integration test is skipped when Chromium isn't installed.
- [Stale watches are fetched on every run, because `last_checked` is the last good reading] → `check` is run
  from cron once a day, so that's at most one extra request per stale watch per run.
- [Order numbers end up in shell history and the hook's denial message, because claims are named by order
  number] → The buyer accepted this. The report and `send claim` output show order numbers only to the buyer.
- [The page is hostile, as the recorded Shop A page is] → Only the named elements are read, reasons are
  fixed strings, and only the pattern match is taken from the receipt. In the claim browser, the blocks on
  other-origin requests, WebSockets and workers are a tripwire a hostile page can get around (decision 9).
  The held shop and the buyer's confirmed send for one claim keep the browser from starting; once the buyer
  releases a shop and confirms a send, a hostile page can send their name, email and order number
  elsewhere, so until #42 the buyer releases a shop only if they trust its page.
  A test feeds the recorded page through and checks that a phrase from its hidden notice appears nowhere.
- [The recorded fixture drifts from the live page] → The existing contract test `test/shop-a-page.test.ts`
  gains the product check.

## Migration Plan

No `watchlist.json` is in use on this branch. The loader refuses the old claim shape with a message naming
the missing `order_number`, so a stray old file fails clearly. `shops/shop-a.yaml` gains `product_check` and
keeps `dry_run: true`. Rollback means reverting the change. Shop A stays held throughout.
