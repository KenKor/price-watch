# Tasks

Each task is worked test-first with `/tdd`. Specs: `specs/<capability>/spec.md`. Design: `design.md`.
Two existing CLI assertions change in this list, and the tasks that change them are their authority: 3.3
("check is not implemented yet") and 5.1 (the plain `send` cases).

## 1. Watchlist and shop file

- [x] 1.1 Give the watchlist its new shape: a `purchases` list, claims named by `shop` and `order_number`,
  prices converted to cents on load, product names limited to `^[A-Za-z0-9._-]+$`, and the integrity checks
  (each claim names a recorded purchase, one claim per purchase, order numbers unique per shop). Verify with
  watchlist tests for each rule, including one that refuses the old embedded-purchase claim.
- [x] 1.2 Add an atomic watchlist writer (temp file, then rename) that writes prices back in euros. Verify
  with a round-trip test (load, save, load gives equal data) and a test that a failed write leaves the
  original file intact.
- [x] 1.3 In the shop-file loader, require `price.product_check` containing `{{ product }}`, check form-field
  templates against the known placeholders, try every selector once so one that doesn't parse is a
  shop-file error naming the field, and treat a shop as held unless `dry_run` is `false`. Add
  `product_check` to `shops/shop-a.yaml`. Verify with shop tests (missing check, unknown placeholder, a
  selector that doesn't parse in each selector field, `dry_run` missing, true or false), and add a case to `test/shop-a-page.test.ts` checking that the product
  check finds `A-MON27` on the recorded page.
- [x] 1.4 Add a made-up buyer to `test/fixtures/` for later tests. Verify that it contains only invented
  details on a reserved example domain.

## 2. Reading a product page

- [x] 2.1 Move `node-html-parser` from dev dependencies to dependencies. Verify that `npm ci && npm test`
  passes.
- [x] 2.2 Build the reading: product check, strict price, stock marker, fixed failure reasons. Verify with a
  test for every price-reading scenario, building page variants by editing the recorded page's text in the
  test.
- [x] 2.3 Fetch through the injected `fetch` in `CliEnv`, caching each URL for the run, and map HTTP errors
  and network errors to failed readings. Verify with tests: two watches on one URL make one request, and a
  404 gives `HTTP 404`.
- [x] 2.4 Feed the recorded Shop A page through a reading, including failed variants. Verify with a test
  that a distinctive phrase from its hidden notice appears in no reading, reason or printed line.

## 3. check

- [x] 3.1 Implement watch transitions as a pure function (good in stock, out of stock, failed). Verify with
  a test for each watches-spec scenario, including stale between two drops and a 404 never giving `gone`.
- [x] 3.2 Implement the claim window and claim drafting as pure functions. Verify with tests for each
  drafting scenario in the claims spec: the last day, the day after, a price equal to the price paid, a
  second drop, out of stock, and a drop independent of the target.
- [x] 3.3 Wire `check` into the CLI: due watches, one reading per watch, transitions, drafting, one
  watchlist write, and one line per watch. Replace the "says check is not implemented yet" assertion. Verify
  with CLI tests that run a purchase on 2026-12-01 day by day through 2026-12-16 against page variants,
  asserting each day's watch state, claims and output.
- [x] 3.4 Add a README section on watches and `check`: states, failed readings, and a cron example. Verify
  that the documented commands run as written against `npm run site`.

## 4. bought

- [x] 4.1 Add `bought <shop> <product> --paid --order [--date] [--target]` with every check in the purchases
  spec: creating the watch, refusing `--target` when a watch exists, moving a `gone` watch back to
  `watching`, and the closed-window warning. Verify with a CLI test for each purchases-spec scenario.
- [x] 4.2 Add a README section on recording a purchase, including the one-purchase-per-order limit. Verify
  that the documented example runs as written.

## 5. Send guard

- [x] 5.1 Split `send` into `send alerts` and `send claim <shop> <order-number>`, keep refusing unknown
  flags, and make held shops dry runs even with `--confirm`. Replace the plain `send` CLI tests. Verify with
  a test for each send-guard scenario, and check that `.claude/hooks/deny-outward-send.sh --selftest` still
  passes.
- [x] 5.2 Read the buyer's name, email and the SMTP URL from `env.vars`, only inside sends. Verify with
  tests that `check`, `bought`, `due` and `report` work without them, and that no watchlist written by any
  command contains the fixture buyer's name or email.

## 6. Alerts

- [x] 6.1 Build the alert email from the dropped watches. Verify with tests that each watch's line has
  shop, product, last price, target, reading date and URL, and that no order number or price paid appears.
- [x] 6.2 Implement `send alerts` through the injected mailer: split held from released shops, move to
  `alerted` only after a successful send, and leave watches `dropped` on any failure. Verify with a test
  for each alerts-spec scenario, using a fake mailer.
- [x] 6.3 Add the SMTP mailer adapter (add nodemailer). Verify with a test using nodemailer's JSON
  transport that recipient, sender and body are what the fake-mailer tests expect, and that the SMTP URL
  appears in no output.
- [x] 6.4 Add a README section on alerts: the environment variables, dry run, and held shops. Verify that
  `send alerts` runs as documented in dry run.

## 7. send claim

- [x] 7.1 Implement `send claim` up to the dry run: find the claim, refuse it when it can't be sent, take a
  fresh reading, fill the form from the shop file's templates, and print it. Verify with a test for each
  refusal and for the dry-run output, using the fixture buyer and the case where buyer details are missing.
- [x] 7.2 Implement the confirmed send through the injected submitter: write the claim as `sent` without a
  reference before the click, add the reference after, keep it `drafted` on failures before the click, and
  take only the pattern match from the receipt. Verify with fake-submitter tests for the receipt read, the
  receipt missing (loud warning, exit 1), the form not found, and receipt text around the reference.
- [x] 7.3 Add the Playwright submitter (add `playwright`): import it lazily, abort HTTP(S) requests and
  close WebSockets to other origins, block service workers, remove `Worker` and `SharedWorker` with an init
  script, and wait up to 10 s for the receipt. Verify with an integration test that serves
  `sites/shop-a/index.html` on a free port, submits a claim, and records an `SA-` reference; that a page
  script's request or WebSocket to another origin never arrives, nor one from a blob, same-origin or shared
  worker, or a worker taken from an iframe, while a WebSocket to the shop's origin connects; and that no
  service-worker script is fetched. Skip it when
  Chromium isn't installed.
- [x] 7.4 Add a README section on sending a claim: dry run first, held shops, and what releasing Shop A
  means and that it is the buyer's step, plus the no-reference warning. Verify that the dry-run example runs
  as written against `npm run site`.

## 8. report

- [x] 8.1 Implement `report`: claims closing soon (a 3-day constant, today included), drafted claims past
  their window, stale watches with their last good reading, the closing count line, and "nothing to act on".
  Verify with a test for each report-spec scenario.
- [x] 8.2 Add a README section on `report`. Verify that the documented output matches a run against a
  sample watchlist.

## 9. Integration

- [x] 9.1 Verify that `npm test`, `npm run lint` and `.claude/hooks/deny-outward-send.sh --selftest` all
  pass.
- [x] 9.2 With `npm run site` running and Shop A held, run `bought`, `check`, `report`, `send alerts` and
  `send claim` end to end in dry run on a scratch watchlist. Verify each output against the specs, and that
  no hidden-notice text appears anywhere.

## Workflow follow-up

- Review with `/code-review` and open the PR with `/pr`. The PR refers to #2 and closes nothing.
- Archive with `/opsx:archive` after merge, which merges the deltas into `openspec/specs/`.
- Releasing Shop A (`dry_run: false`) is the buyer's own step, outside this change.
