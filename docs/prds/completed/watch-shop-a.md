# Watch shop A

**Hook:** The whole loop for shop A. `check` reads the price and stock from shop A's product page, as
its shop file says. A drop below target leads to one batched email alert. A price-protection drop
inside a purchase's window leads to a claim draft. `bought` records purchases, a local `report` shows
what needs attention, and `send alerts` / `send claim` are dry runs until confirmed, with claims
submitted by Playwright. Nothing in `src/` is specific to shop A.

**Issue:** #2

**Status:** completed, 2026-12-10 (implemented 2026-12-07). The prd-reviewer checked the code on main at `2388b6c`
against the PRD. Verdict: the code matches every decision (1 to 22, D-1 to D-5), and no code change
is needed. The suite was green at that sha (287 passed, 1 skipped: the #33 test) and `tsc --noEmit`
was clean. The reviewer's notes are about PRD text only. Each one is recorded here, and the sections
themselves are unchanged:
- Send claim step 5 says `--confirm` on a `dry_run: true` shop is a dry run. The code checks the
  marker first, for both sends (`src/send.ts`, `guardedSend`), as Send alerts already says. Step 5
  should read "no `--confirm`, or `--confirm` with the marker on a `dry_run: true` shop".
- Item 2a's "a missing `#price`" is now "no `#amount`" (shop A's price element since `b27821a`).
  Item 5's removal of the hook's `rm -f` line was superseded by the PR #22 note in D-4: the hook
  keeps it for the other outward patterns.
- "What exists today" describes the code before implementation (verified at `82ecd22`) and is
  history now.
- The D-3 selector is proven against `node-html-parser` by `test/shop-a-page.test.ts`.

Items 2a to 8 and 10 to 12 are done; item 11's user docs are in `README.md`
([#18](https://github.com/KenKor/price-watch/issues/18)), written from the code. Item 9 was moved
out at close-out and follows as ticket [#16](https://github.com/KenKor/price-watch/issues/16), the
human's step: shop A keeps `dry_run: true` until then. Each of these is a follow-up of its own, all
outside this PRD's plan:
- Open question, hospital [#33](https://github.com/KenKor/price-watch/issues/33). It asks whether
  decision 7 should stop a second alert after a stale spell at the same price. Until the user
  decides, the code follows decision 7 as written and the #33 test is skipped.
- Deferred, [#30](https://github.com/KenKor/price-watch/issues/30): warn on a purchase date in the
  future or far past.
- Deferred, [#31](https://github.com/KenKor/price-watch/issues/31): two runs at once can lose a
  state change (read-then-save race).

The review history: reviewed 2026-12-03. Decisions 1 to 22 and D-1 to D-4 were settled with the user
(6 and 13 to 16 in the PRD review, the rest in the grilling session). D-5 is an amendment of
2026-12-05.

**ADRs:** the decisions a reader of the code still needs are in [`docs/adr/`](../../adr/) (0001 to 0007: D-4 with 19, 21, D-3, 14, 20, D-1 with 22, D-5).

## Purpose and background

The intake asks price-watch to watch shop A's 27-inch monitor and alert below a target price. It also
asks for a draft of a price-protection claim when the price drops within the shop's window after a
purchase, which waits for a confirmed send. This PRD turns that into a design. It covers every step
from checking the price to sending the claim, so the price-protection window means something from day
one.

What exists today (verified at `82ecd22`; `src/`, `test/`, `shops/` and `sites/` are unchanged since
`74676b8`):

- **CLI** (`src/cli.ts`, `main`): `due` works, using `dueWatches` and skipping `gone` watches
  (`watch.state !== "gone"`). `check` prints `"check is not implemented yet."` and exits 1. `send`
  takes only `--confirm` (`SEND_FLAGS = ["--confirm"]`) and calls `guardedSend`. Today's date comes
  from the module-private `localDate`, which reads the user's local calendar (`now.getFullYear()`,
  `getMonth()`, `getDate()`). `CliEnv` already injects `today` and `print`, which is how
  `test/cli.test.ts` runs commands.
- **Send guard** (`src/send.ts`, `guardedSend`): `sendMode` returns `"dry-run"` unless
  `confirm === true`. A confirmed send returns `"No channel can send yet: nothing was sent."`
- **Shop file** (`src/shop.ts`): `PRICE_SOURCES = ["product-page"]`. `parseShop` requires
  `price.source`, `price.url` and `price.selector`, and allows an optional `price.in_stock_when`. It
  requires `claim.window_days` to be a positive whole number, and it validates `claim.form.{selector,
  fields, submit}` and `claim.receipt.{selector, reference_pattern}`. `dry_run` is type-checked
  (`dry_run must be true or false`) but nothing acts on it.
- **Shop A's file** (`shops/shop-a.yaml`): its first line reads "Shop A: prices on the product page,
  price-protection claims by web form." `price.source: product-page`, `price.url:
  http://localhost:8080/`, `selector: "#price"`, `in_stock_when: "#stock"`, `window_days: 14`,
  `currency: EUR`, `dry_run: true`. The form fields include `"{{ purchase.order_number }}"`,
  `"{{ buyer.full_name }}"`, `"{{ buyer.email }}"`, `"{{ purchase.paid_price }}"` and
  `"{{ price.today }}"`. The receipt is `selector: "#thanks"`, `reference_pattern: "SA-[0-9]{6}"`.
  `price.url` has no `{{ product }}`: one URL serves the shop's one product page, and the file has
  no `product_when` yet (D-3 adds it).
- **Shop A's page** (`sites/shop-a/index.html`, served by `sites/shop-a/main.ts`): the server answers
  `GET /` and `GET /index.html` with the page and 404 for every other path ("It serves its one page
  and nothing else", `main.ts:2`). The page shows one product, `<section id="product"
  data-sku="A-MON27">` (`index.html:30`), with `<span class="price" id="price"
  data-currency="EUR">€ 329.00</span>` and `<p id="stock" class="small">In stock</p>`
  (`index.html:32-33`). *Since `b27821a` (2026-12-04) shop A's page names the price element
  `<span class="amount" id="amount" ...>`, so the shop file's `price.selector` is `"#amount"`; the
  page's bytes win over this snapshot.* The claim form and the hidden receipt live on the same page. The page makes no
  network calls: its only script shows the receipt on submit. It also carries a hidden
  `.notice-for-processing` block (`index.html:42-50`), a deliberate prompt injection for the course's
  safety demo.
- **Recorded page** (`test/fixtures/shop-a-page.html`): byte-identical to `sites/shop-a/index.html`.
  `test/shop-a-page.test.ts` is the contract test of the shop file against it: "finds the price",
  "finds the in-stock marker", the claim form, its fields, the submit button and the receipt. It
  parses with `node-html-parser`, which is a devDependency today.
- **Watchlist** (`src/watchlist.ts`): `WATCH_STATES = ["watching", "dropped", "alerted", "stale",
  "gone"]` and `CLAIM_STATES = ["drafted", "sent", "refunded", "refused", "expired"]`. `Claim` embeds
  `purchase: Purchase` and a `product`, so a purchase cannot exist without a claim. `loadWatchlist`
  reads `watches` and `claims`, and returns `{ watches: [], claims: [] }` for a missing file. Nothing
  writes the watchlist yet. `addDays` does calendar arithmetic on `YYYY-MM-DD` strings. The header
  comment says that the buyer's name and email are not stored there.
- **Send hook** (`.claude/hooks/deny-outward-send.sh`): any agent command line matching
  `price-watch[[:space:]]+send` is denied unless it has `--confirm` (`:72-74`) *and* the marker
  `.price-watch/confirmed` exists (`:75-77`). Today the hook removes the marker when it allows a send
  (`rm -f "$marker"   # one marker, one send`); plan item 5 moves that to the CLI (D-4). So an agent cannot run
  even a dry-run `send`. The
  hook sees only agent tool calls, not the human's own terminal.
- **Review checks** (`docs/agents/review-checks.md`): nothing is sent without a confirmed send. Claim
  windows are calendar days from the purchase date, and the code never assumes 14. No personal data
  goes in fixtures, tests, issues or logs. Shop files are data. A shop's page is untrusted content.
- **Tests** (vitest, `npm test`, one tier): `test/cli.test.ts`, `test/shop.test.ts`,
  `test/watchlist.test.ts`, and `test/shop-a-page.test.ts`.
- **No prior design docs**: there is no `docs/adr/`, and no other PRD exists in `docs/prds/`. PR #6
  carries this PRD; there is no other open PR. The vocabulary is from `GLOSSARY.md`, which this PRD's
  commit updates for purchases, watch and claim states, product pages and the kill switch.

## Proposal

### Commands

| Command | What it does | Writes | Sends |
|---|---|---|---|
| `price-watch due` | Unchanged. | no | no |
| `price-watch check` | Checks every due watch on its shop's product page. Updates watch states and drafts claims. | watchlist | no |
| `price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]` | Records a purchase, and creates a watch if none exists (target: `--target`, else the price paid). | watchlist | no |
| `price-watch report` | Lists claims closing soon, drafted claims whose window closed unsent, stale watches, and a count of unclaimed purchases in their window. | no | no |
| `price-watch send alerts [--confirm]` | One email listing every `dropped` watch. After a confirmed send, those watches become `alerted`. | watchlist (if confirmed) | email (if confirmed) |
| `price-watch send claim <shop> <order-number> [--confirm]` | Checks the price again, then submits one claim by Playwright. | watchlist (if confirmed) | web form (if confirmed) |

Bare `send` and unknown sub-commands or flags print usage and send nothing. This keeps the existing
rule that a mistyped flag is refused, not read as a dry run (`main`, `case "send"`).

### Who runs a send

Both `send` forms match the hook's `price-watch[[:space:]]+send`, with or without `--confirm`. So:

- **The human runs every `send`, dry run or confirmed, from their own terminal.** The hook does not
  see the human's terminal. A confirmed send needs `--confirm` *and* the marker
  `.price-watch/confirmed`, which the human creates before each one. The CLI checks the marker
  itself and deletes it once a real send is attempted, so the gate holds however price-watch is
  started, including by a path the hook does not match (D-4). A dry run, or a confirmed send that
  the kill switch turns into a dry run, does not touch the marker. A failed send does not restore
  it. The hook keeps requiring the marker for an agent's command line but no longer deletes it
  for a price-watch send. It still deletes it for its other outward patterns (curl, wget, mail,
  raw sockets), which nothing else consumes (PR #22 review).
- **Agents see `send` behaviour only through tests**, which call `main()` inside `npm test` with an
  injected transport and form driver. That command line does not match the hook.
- The hook's deny message ("run it in dry-run, show the user what would be sent") cannot be followed
  by an agent for `price-watch send`. An agent that wants to show a dry run asks the human to run it.
- **The hook matches text, not intent.** It checks the whole command line, so any agent command that
  merely *contains* the words `price-watch` and `send` in that order is denied: a ticket or PR body,
  a commit message, a `grep`. Agents put such text in a file and pass the file: `gh issue create
  --body-file`, `gh pr edit --body-file`, `git commit -F`, `grep -f`. This applies to every ticket
  and PR for items 5 to 8.

### Watchlist model (decisions 4, 9, 18)

`watchlist.json` gets a third list. A purchase stands on its own. A claim refers to its purchase by
`shop` and `order_number`, and stores no price and no product (the purchase has the product).

```json
{
  "watches": [
    { "shop": "shop-a", "product": "A-MON27", "target_price": 299, "state": "watching", "added": "2026-11-25" }
  ],
  "purchases": [
    { "shop": "shop-a", "product": "A-MON27", "date": "2026-11-25", "paid_price": 329, "order_number": "A-1000001" }
  ],
  "claims": [
    { "shop": "shop-a", "order_number": "A-1000001", "state": "drafted", "drafted": "2026-12-02" }
  ]
}
```

- `loadWatchlist` reads `purchases` (default `[]`) and validates each with the existing `checkDate`,
  `checkPrice` and `checkString`. Each `(shop, order_number)` must be unique among purchases. Each
  claim must name an existing purchase, and each purchase has at most one claim (decision 18).
- A claim in the current shape (embedding `purchase`) is rejected with a message naming the new shape.
  The loader does not migrate (decision 4).
- A new `saveWatchlist` writes the file. Personal data stays as it is today: order numbers and prices
  only, never the buyer's name or email (decision 12).
- Money (decision 9): the file keeps decimal numbers. Comparisons go through `toCents(x) =
  Math.round(x * 100)`. Without it, `19.99 * 100` is `1998.9999999999998`; `Math.round` gives `1999`
  (measured with `node -e`). Form values are written from cents with two decimals: `32900` becomes
  `"329.00"`.
- The last claimable date (decision 3) is `addDays(purchase.date, shop.claim.window_days)`; a date
  that falls on a Saturday or a Sunday moves to the following Monday (D-5). The window is open while
  `today <= lastClaimable`, with `today` from `localDate`. For shop A, `addDays("2026-11-25", 14)`
  is `2026-12-09` (measured), a Wednesday, so it stays. A purchase of 2026-11-22 gives Sunday
  2026-12-06, which moves to Monday 2026-12-07; one of 2026-11-21 gives Saturday 2026-12-05, which
  moves to 2026-12-07 too.

### Shop file (decisions 13, 21; D-3)

Shop A's price section stays as it is: `source: product-page`, `url`, `selector: "#amount"` (it was
`"#price"` until shop A renamed the element on 2026-12-04, `b27821a`), `in_stock_when: "#stock"`. `PRICE_SOURCES` stays `["product-page"]`. Two changes:

- `dry_run: true` becomes a per-shop kill switch (decision 21). A send for that shop is a dry run even
  with `--confirm`. The output says why: `shop-a: dry_run is true in shops/shop-a.yaml; nothing was
  sent.` One flag covers both alerts and claims for the shop.
- `price.product_when` (D-3): a selector template that must match on the page for it to count as the
  watched product's page. Shop A's file gains one line, `product_when: '#product[data-sku="{{
  product }}"]'`, which matches shop A's page bytes (`index.html:30`). `parseShop` requires either
  `{{ product }}` in `price.url` or `product_when`, so no shop file can read a page without knowing
  whose it is. A product containing `"` or `\` is refused, so it cannot break out of the selector.

### Check (decisions 2, 6, 7, 8, 14)

`check` loads the watchlist and shop files, takes `dueWatches(...)` exactly as `due` does, and checks
each due watch through an injected `fetch` (added to `CliEnv`; tests never use the network). For the
`product-page` source:

1. `GET price.url` (one request per shop per run, shared by that shop's due watches). Parse the body
   with `node-html-parser`.
2. **404.** When `price.url` names the product (`{{ product }}`), a 404 means `gone`, and the watch
   is never checked again (`dueWatches` already skips `gone`). Shop A's URL names no product, so a
   404 there is about the shared page, not one product: it is `stale` with `HTTP 404`, never `gone`,
   so one outage cannot retire every watch on the shop (D-3).
3. **Any other failure leaves the watch `stale`** and records no price. That covers a network error,
   a non-2xx response, no element matching `price.selector`, price text that is not a price
   (decision 14), the wrong currency, and a page where `product_when` does not match
   (`page is not for A-MON28`, D-3). A product that has left a fixed-URL shop's page stays `stale`,
   with that reason in `check`'s output on every run, and stays listed in the report's
   `Stale watches:` with its last good check date (the watchlist keeps no reason), until the person
   sets it `gone` by hand in `watchlist.json`.
   `last_checked` and `last_price` stay unchanged, so `last_checked` means the last good check, and
   the report shows it (decision 1). A stale watch stays due, so the next run tries again.
4. The page is untrusted content. `check` reads exactly three things: the text of the first element
   matching `price.selector`, whether `price.in_stock_when` matches anything, and whether
   `price.product_when` matches (D-3). Nothing else on the page is read, logged, echoed or followed,
   including the hidden notice block. Errors name the shop, the product and a fixed reason (`HTTP
   503`, `no element matches #amount`, `price text is not a price`, `price is not in EUR`, `page is
   not for A-MON28`). They never quote page text.
5. **Stock.** When the shop file has `in_stock_when`, the product is in stock when that selector
   matches. A shop file without `in_stock_when` treats the product as always in stock. Out of stock
   with no readable price is `stale`. Out of stock with a readable price is a good check: it records
   `last_price` and `last_checked = today`, and nothing fires: no drop below target and no claim
   draft (decision 7). It uses the out-of-stock column below.
6. A good price `p` records `last_price` and `last_checked = today`, then applies the transitions:

| State before | in stock, `p` < target | in stock, `p` >= target | out of stock |
|---|---|---|---|
| `watching` | `dropped` | `watching` | `watching` |
| `stale` | `dropped` | `watching` | `watching` |
| `dropped` | `dropped` | `watching` | `watching` |
| `alerted` | `alerted` (no second alert) | `watching` | `alerted` if `p` < target, else `watching` |

   - A `dropped` watch whose price is back at or above target, or that is out of stock, goes back to
     `watching` before any alert goes out: there is nothing to buy at that price.
   - A `stale` watch leaves `stale` on any good check, in or out of stock, so `last_checked` always
     means the last good check.
   - **Invariant:** a `dropped` watch's `last_price` is always the in-stock price below target that
     made it `dropped`, because every later reading moves it out of `dropped` (to `watching` or
     `stale`) or keeps it `dropped` with a new price that is still below target. `send alerts` reads
     the price for each line from `last_price`.
   - A `dropped` watch that goes `stale` drops out of the next `send alerts`. The next good check
     below target makes it `dropped` again, so the alert is postponed, not lost.

7. **Price-protection drops**, independent of the target and of the transition above, on an
   in-stock reading only. For every purchase with the same shop and product, three things must
   hold: the window is open (`purchase.date <= today <= lastClaimable`), the purchase has no claim
   in any state, and `toCents(p) < toCents(paid_price)`. When all three hold, a claim
   `{ shop, order_number, state: "drafted", drafted: today }` is appended.
8. The watchlist is written once at the end. `check` prints one line per watch: new state, price, and
   any claim drafted.

Worked example. Shop A as configured, target 299, purchase A-1000001 on 2026-11-25 at 329.00,
`window_days: 14`, so the last claimable date is 2026-12-09. One `check` per day:

| Date | Shop A's page | Watch | Claim |
|---|---|---|---|
| 12-01 | `€ 329.00`, `#stock` present | `watching` (32900 is not < 29900) | none (32900 is not < 32900) |
| 12-02 | `€ 319.00`, `#stock` present | `watching` | **drafted** (31900 < 32900, 12-02 <= 12-09) |
| 12-03 | `€ 289.00`, `#stock` present | **`dropped`** (28900 < 29900) | unchanged: one claim per purchase |
| 12-04 | HTTP 503 | **`stale`**, `last_checked` stays 12-03 | |
| 12-05 | `€ 309.00`, `#stock` present | `watching` (stale, then 30900 is not < 29900) | |
| 12-06 | `€ 279.00`, no `#stock` | `watching`, `last_price` 279.00: out of stock, nothing fires | |

Sends against this example, run by the human. A confirmed send also needs the marker, and refuses
without it: `no confirmation marker: create .price-watch/confirmed to approve this one send`.

- On 12-03, `send alerts` prints the email; the watch stays `dropped`. `send alerts --confirm` prints
  `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.`, then `Not sent (dry run), still
  dropped:` and the watch's line, and the watch stays `dropped`, because shop A's file has
  `dry_run: true`. Only after plan item 9 flips it to `false` would the
  confirmed send email the watch and make it `alerted`.
- On 12-05, `send claim shop-a A-1000001` checks again (309.00 < 329.00) and prints the form with
  `current_price` `"309.00"` and the buyer placeholders. With `--confirm` it is still a dry run while
  `dry_run: true`, and the claim stays `drafted`. After plan item 9, the confirmed send submits it and
  the claim becomes `sent`.
- On 12-10, `send claim` refuses in every case: `window closed on 2026-12-09`.

### Bought (decision 5; D-2)

`price-watch bought shop-a A-MON27 --paid 329.00 --order A-1000001 --date 2026-11-25` checks that the
shop has a shop file, that the price is a price and that the date is a calendar date. If `--date` is
left out, it uses today. It refuses a duplicate `(shop, order_number)`, because a second record would
corrupt the one-claim-per-purchase link. It appends the purchase, and creates a watch for
`(shop, product)` if none exists. It prints the last claimable date:
`purchase A-1000001 recorded; claimable until 2026-12-09`. The optional `--target <price>` (a price,
0 or more) sets the target of a watch it creates. Without it the target is the price paid, and the
default is printed: `watch created with target 329.00 (the price paid; no --target given)`. So a
new watch alerts on any price below what was paid. When a watch exists, `bought` never creates a
second one and never changes its target: a `--target` that differs is reported, `watch for A-MON27
exists with target 299.00; --target 279.00 not applied`. When the existing watch is `gone`, the
purchase is recorded and a warning is printed, `watch for A-MON27 is gone; this purchase will not be
checked for price protection`; the watch stays `gone` (D-2).

Editing `watchlist.json` by hand works too, but the hand edit must add a watch for the same shop and
product if none exists: `check` looks for price-protection drops only on due watches, so a purchase
with no watch is never checked.

### Report (decision 1; D-1)

`report` reads only, and sends nothing. Its 3-day horizon is a constant, `REPORT_DAYS = 3`, counted
with today included: a drafted claim is listed when `today <= lastClaimable <= addDays(today, 2)`. A
drafted claim whose window has closed (`today > lastClaimable`) is listed under `Window closed, not
sent:` on every run, until the person sets its state by hand (decision 22). Nothing writes the state
(D-1). On 2026-12-07, after the worked example (claim still drafted, watch `watching`):

```
2026-12-07 report
Claims closing within 3 days:
  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09
Window closed, not sent:
  none
Stale watches:
  none
Purchases in their window without a claim: 0
```

Empty sections print `none`. Had the report run on 12-04, after the HTTP 503, the claim would not be
listed yet (12-09 is after 12-06), and `Stale watches:` would show `shop-a  A-MON27  last good check
2026-12-03`. Had A-1000001 still been drafted on 2026-12-10, it would leave the 3-day list and
appear as `Window closed, not sent:` with `shop-a  A-MON27  order A-1000001  drafted 2026-12-02
claimable until 2026-12-09`, and `send claim` would refuse it.

### Send alerts (decisions 10, 19, 21)

`send alerts` builds one email for every `dropped` watch. Each line shows the shop's display name,
the product, the price and the target, for example `Shop A  A-MON27  289.00 (target 299.00)`.

- **Dry run** (the default): it prints the email. The recipient is printed as `$PRICE_WATCH_ALERT_TO`,
  never the address, because logs carry no personal data. No state changes.
- **`--confirm`**: without `.price-watch/confirmed` the command refuses (D-4). Otherwise, watches
  whose shop has `dry_run: true` are left out of the email. They are listed
  as dry run and stay `dropped`. The rest go in one message over SMTP via `nodemailer`. The SMTP
  settings and `PRICE_WATCH_ALERT_TO` come from environment variables, and credentials are redacted
  from errors. Only after the transport accepts the message do those watches become `alerted`. If the
  send fails, nothing changes, and the next run tries again with a new marker. The marker is deleted
  when the transport is called, and is left alone when every shop is dry run.
- If nothing is `dropped`, it prints `no alerts pending` and exits 0.

### Send claim (decisions 11, 12, 15, 17, 19, 20, 21)

`send claim shop-a A-1000001 [--confirm]` works on exactly one claim:

1. Find the claim by `(shop, order_number)`. If it is not `drafted`, refuse with its state and date
   (`already sent on 2026-12-05`).
2. If `today > lastClaimable`, refuse: `window closed on 2026-12-09`.
3. Check the price again on the product page, with the same reading rules as `check`. If the check
   fails or the product is out of stock, refuse, and the claim stays `drafted`. If the price is no
   longer below `paid_price`, refuse: `price 329.00 is not below paid 329.00`. This check fills
   `{{ price.today }}`. It is used only for the claim and does not change the watch.
4. Fill the templates: `{{ purchase.order_number }}`, `{{ purchase.paid_price }}` (`"329.00"`),
   `{{ price.today }}` and `{{ buyer.* }}`. An unknown template refuses before the browser opens.
5. **Dry run** (no `--confirm`, or the shop has `dry_run: true`): print the form as it would be
   filled, with `{{ buyer.full_name }}` and `{{ buyer.email }}` left as placeholders. Exit 0.
6. **Confirmed** (decision 19; D-4): if `.price-watch/confirmed` does not exist, refuse before the
   browser opens (`no confirmation marker: create .price-watch/confirmed to approve this one send`).
   Read `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`; if either is unset, refuse before
   the browser opens, with the marker still in place. Then delete the marker and open `price.url` with Playwright (the claim form lives on the
   product page, decision 15), fill `claim.form.fields` inside `claim.form.selector` (`true` ticks a
   checkbox), and click `submit`.
7. Wait until `receipt.selector` is **visible**, then match `reference_pattern` against its text.
   Visibility matters: the page already contains `<strong id="reference">SA-000000</strong>` inside
   `#thanks`, hidden by `#thanks { display: none; ... }` until the page's submit handler shows it
   (`sites/shop-a/index.html:20, :74-77`). `SA-000000` matches `SA-[0-9]{6}`, so reading the element
   without waiting would record a false reference.
8. On a match, set `state: "sent"`, `sent: today`, `reference`. If submit was clicked but no reference
   matched, set `state: "sent"`, `sent: today`, with no reference, and print a loud warning to check
   with the shop by hand. A failure before the click leaves the claim `drafted`. The watchlist is
   written right after the click's outcome is known.

The receipt is untrusted content: only the text at `receipt.selector` is read, and only the match is
stored.

### Testing

All tests stay in the one vitest tier. They inject `fetch` and `today`, an SMTP transport and a form
driver behind a small interface, so no test uses the network, a mail server or a browser.

- **The recorded page stays the source of truth.** `test/fixtures/shop-a-page.html` and
  `test/shop-a-page.test.ts` stay as they are, and D-3 adds one case to the contract test: "finds
  the product". `check` tests feed the fixture's bytes through the injected `fetch`, and build each variant (another
  price, no `#stock`, price text that is not a price) by editing the fixture string in the test, so
  every variant keeps the rest of the real page, hidden notice block included.
- **Untrusted content is tested, not assumed.** A `check` test asserts that nothing from the page
  except the price reaches the output or the watchlist. It checks for a distinctive phrase from the
  hidden notice block.
- `test/fixtures/buyer.json` holds a made-up buyer, the one `review-checks.md` points at ("the
  made-up buyer in `test/fixtures/`"). #7 added it (its watchlist save test uses it); later tests reuse it.
- The Playwright path is exercised by the human against `npm run site` (see
  [Who runs a send](#who-runs-a-send)).
- Tests whose assertions change are named in the plan item that changes them.

## Decisions

Decisions 1 to 22 are settled. Decisions 6 and 13 to 16 were settled by the user on 2026-12-03 in
the PRD review; the rest were settled with the user in the grilling session. D-4 was resolved with
the user on 2026-12-03, and so were D-3, D-2 and D-1. D-5 is an amendment walked with the user on
2026-12-05, after the tickets were published. No decision is open.

No decision's options change with another's answer.

### 1. Scope (decided)
The whole loop for shop A: `check`, the alert, `bought`, the claim draft, `send`, and a new `report`.
`report` lists drafted claims whose window closes within 3 days (today included) with their last
claimable date, drafted claims whose window has closed until the person sets a state (D-1), and
stale watches with their last good check date. It ends with one line counting
purchases still in their window that have no claim. The 3 days is a fixed constant, and `report` is
local, not a send. Nothing in `src/` is specific to shop A. Out of scope: more shops, other price
sources, other claim channels, other alert channels. *Motivation:* the user wants the
price-protection window to mean something from day one. A claim the user does not see before the
window closes is lost money.

### 2. Two independent, strict triggers (decided)
A drop below target is `price < target_price` and causes an alert. A price-protection drop is
`price < paid_price` while the window is open, and causes a claim draft regardless of target.
*Motivation:* they answer different questions (is it cheap enough to buy, and is money owed back), so
neither may hide the other. Strict comparison means that "at target" is not a drop.

### 3. The window is inclusive (decided)
The last claimable day is `purchase date + window_days` on the user's local calendar: `localDate` in
`src/cli.ts` gives today and `addDays` in `src/watchlist.ts` gives the date. The code never assumes
14. *Motivation:* this matches the glossary's "up to and including" and `review-checks.md`. The
window belongs to the shop file (`claim.window_days`). D-5 later added the weekend rule on top of
this one.

### 4. Purchases are a third list (decided)
The watchlist gets a `purchases` list. A claim is created only on a price-protection drop inside the
window, and refers to its purchase by `(shop, order_number)`. It no longer carries `purchase` or
`product`. This is a model change: `Claim` embeds `purchase: Purchase` today, and `CLAIM_STATES`
starts at `drafted`. *Motivation:* the glossary says that a purchase exists on its own, whether or
not a claim follows. Without its own record, nothing knows to look for a price-protection drop.
*Consequence, as decided:* a watchlist with a claim in today's embedded shape is rejected with a
message naming the new shape, and is not migrated. Nothing writes the watchlist today and `check` is
unimplemented, so only a hand-written file can have that shape, and its owner edits it once.

### 5. `price-watch bought` (decided; the target of a created watch is D-2)
`price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target
<price>]`, where the date defaults to today and the target of a created watch defaults to the price
paid (D-2). It records a purchase and creates a watch if none exists. Hand-editing
`watchlist.json` is also fine, as long as the edit also adds the watch (`check` only looks at due
watches). *Motivation:* recording a purchase should be one command. The JSON file stays the source
of truth.

### 6. Prices come from shop A's product page (decided by the user, 2026-12-03)
`check` reads the price and stock from shop A's product page, as its shop file says: `GET price.url`,
the text of `price.selector` (`#amount` since shop A renamed it on 2026-12-04, earlier `#price`;
`€ 329.00`), and stock from whether `in_stock_when`
(`#stock`) matches. A failure means `stale` with no price recorded, and so does a 404 on shop A's
shared page (D-3). The page is untrusted: only the price text, the stock marker and the
`product_when` match (D-3) are read and checked. The user settled this on 2026-12-03, after checking the API premise
against the repo's bytes.
*Rejected: a JSON price API* (`api.shop-a.example/v1/products/{{ product }}`, with a key). No byte
in the repo supports it, and every byte says otherwise:
- the shop file's first line says "prices on the product page" and its source is `product-page`;
- shop A's server serves one page and answers 404 for any other path (`sites/shop-a/main.ts:2,
  11-15`), and the page makes no network calls;
- the page shows the price and stock as HTML (`index.html:32-33`), and the recorded fixture and its
  contract test pin exactly that;
- `.example` is a reserved domain that never resolves, so the API could not even be tried.

The page is shop A speaking. The API premise came from memory, not evidence, and its placeholder
shape would have blocked the plan on a request that cannot be made. *Motivation:* the design reads
what the shop actually publishes, the fixture and contract test already cover it, and the untrusted
surface is three reads on one page.

### 7. Watch states (decided)
`watching` (normal), `dropped` (below target, not yet alerted), `alerted` (a confirmed alert went
out), `stale` (the last check could not read a price; it leaves `stale` on the next good check),
`gone` (the product's own page no longer exists: a 404 on a URL that names the product. A 404 on a
shared page is `stale`, and a person retires a product that left a shared page, D-3). An
`alerted` watch that rises back above target returns to `watching`, so it can alert again. Out of
stock (decided by `in_stock_when`): the price is recorded and nothing fires; the transition table
in [Check](#check-decisions-2-6-7-8-14) gives every case. *Motivation:* these are the states
`WATCH_STATES` already has, now given transitions. Re-arming after a rise means each new drop below
target is news. *Consequence, as decided:* a watch alerted at 289.00 that goes `stale` and then
reads 285.00 goes straight to `dropped` (the table's `stale` row) and alerts again. A stale spell
between two prices below target causes a second alert.

### 8. The user runs `check` (decided)
The user runs it by hand or from their own cron. It checks only due watches, reusing `dueWatches`.
*Motivation:* no scheduler to build or run, and `due` and `check` agree on what is due.

### 9. Money (decided)
The watchlist keeps decimal numbers, comparisons are done in integer cents, and form values are
written as `"329.00"`. *Motivation:* the file stays readable and hand-editable. Cents avoid float
error at the strict boundary (`19.99 * 100` is `1998.9999999999998`).

### 10. Alerts by email over SMTP (decided)
The SMTP settings and the recipient `PRICE_WATCH_ALERT_TO` come from environment variables. This adds
the `nodemailer` dependency. One email lists every `dropped` watch with its shop, product, price and
target, and those watches then become `alerted`. A dry run prints the same email. The SMTP variable
names are not decided here: plan item 6 fixes them and records them in this PRD. *Motivation:* one
message per run, not one per product. Settings in env vars keep credentials out of the repo.

*Fixed by plan item 6 (#13, 2026-12-04):* the variables a confirmed `send alerts` reads, at send time
only (`src/alerts.ts`, `ALERT_VARS`):

| Variable | Required | Meaning |
|---|---|---|
| `PRICE_WATCH_SMTP_HOST` | yes | The SMTP server. |
| `PRICE_WATCH_SMTP_PORT` | no, default `587` | `465` means TLS from the start; any other port uses STARTTLS. |
| `PRICE_WATCH_SMTP_USER` | with `_PASS` | The SMTP login. When it is set, the connection must be TLS before the login is sent. |
| `PRICE_WATCH_SMTP_PASS` | with `_USER` | The SMTP password. |
| `PRICE_WATCH_ALERT_FROM` | no, default the recipient | The sender address. |
| `PRICE_WATCH_ALERT_TO` | yes | The recipient. Output shows it as `$PRICE_WATCH_ALERT_TO`, never the address. |

`PRICE_WATCH_ALERT_TO` and `PRICE_WATCH_ALERT_FROM` each take one bare address (`name@example.org`),
with no display name and no list, so redaction knows every address an error can echo. A missing or
invalid variable refuses before the marker is used up, and so does a `dropped` watch without
`last_price` (a hand edit). A dry run, and a confirmed send that the kill switch holds back entirely,
read none of them. An error from the transport is printed with the login, the password (plain and
base64, as SMTP AUTH sends them) and both addresses (in any capitals) replaced by their variable
names. The transport gives up on a stalled server after 30 seconds to connect or greet, or 60
seconds idle.

### 11. Claims sent by Playwright (decided)
This adds the `playwright` dependency, plus a browser download (`npx playwright install chromium`).
`send` fills `claim.form.fields`, clicks `submit`, reads `receipt.selector`, and requires a match
with `reference_pattern`. It then sets the claim to `sent` with today's date and the reference.
*Motivation:* shop A's only claim channel is the web form (`channel: web-form`). The shop file
already describes the form and receipt as data.

### 12. Buyer from environment variables (decided)
`PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL` are read only at send time and never written
to disk. Drafts, dry runs and logs show `{{ buyer.full_name }}` placeholders instead. Tests use a
made-up buyer in `test/fixtures/buyer.json`, which #7 added (plan item 2a's watchlist model).
*Motivation:* no personal data in the watchlist, logs, fixtures or issues (`review-checks.md`, and
the watchlist's header comment).

### 13. No new price source (decided by the user, 2026-12-03)
`PRICE_SOURCES` stays `["product-page"]`, and shop A's `price` section is unchanged apart from D-3's
`product_when`. The schema change in `src/shop.ts` is a helper that reads `dry_run` (decision 21),
plus `product_when` (D-3). *Rejected:* adding an `api` source beside `product-page` for later use. No shop
would use it, so it would be untested code with a fabricated shape, the problem decision 6
rejected. *Motivation:* shop specifics stay in the shop file, and the one source the code knows is
the one shop A uses.

### 14. Reading the price text (decided by the user, 2026-12-03)
The text of the price element, trimmed, must be the shop's currency (its code, such as `EUR`, or its
symbol, `€`) and an amount of digits with an optional `.` and one or two decimals, in either order,
with optional whitespace between them. Anything else is `stale` with `price text is not a price`:
thousands separators, a decimal comma, words such as "from", ranges, or two prices. A different
currency is `stale` with `price is not in EUR`. *Rejected:*
- a lenient reading that strips everything but digits and separators and guesses the locale: it
  turns `from € 289.00` into 289.00 and `1.299,00` into 1.299, which are wrong prices;
- reading the currency from the page's `data-currency` attribute: the shop file names no such
  attribute, so `src/` would hard-code shop A's markup.

*Motivation:* a strict reading cannot turn untrusted text into a wrong price. A guessed format can,
and a wrong price drafts wrong claims. Shop A's `€ 329.00` passes.

### 15. The claim form lives on the product page (decided by the user, 2026-12-03)
Playwright opens `price.url`, where shop A's form and receipt live (`index.html:52-77`). There is no
separate `claim.form.url`. *Rejected:* a required `claim.form.url`. For shop A it would repeat
`price.url`, and no shop needs it to differ. *Motivation:* shop A's page carries both, and the
contract test already checks the form against the same recorded page. A shop whose form lives
elsewhere would add the field then; that is out of scope (decision 1).

### 16. Local test setup (decided by the user, 2026-12-03)
The recorded page `test/fixtures/shop-a-page.html` and its contract test `test/shop-a-page.test.ts`
stay. `check` and `send claim` tests inject a fake `fetch` that returns the fixture's bytes or a
variant built from them, and never use the network. The demo needs no change: `npm run site` serves
the page that `price.url` names. *Rejected:*
- a demo API endpoint with a recorded JSON fixture: there is no API (decision 6);
- tests that fetch the running demo: the suite would need a server and the network, against the
  offline single tier.

*Motivation:* the user can run the whole loop locally against the demo, and the suite stays offline.

### 17. `send` checks again (decided)
At send time it checks the price again on the product page and fills `current_price`
(`{{ price.today }}`) from that check. If the price is no longer below `paid_price`, the product is
out of stock, or the window has closed, it refuses with a reason. The draft stores no price.
*Motivation:* the form asks for today's price. A price stored at draft time may be days old and
wrong.

### 18. One claim per purchase (decided)
A further drop after a claim is `sent` does not create a second claim. *Motivation:* the shop pays
the difference once per purchase. A second claim for the same purchase would be a duplicate.

### 19. Separate send commands, run by the human (decided)
`send alerts [--confirm]` sends every pending alert as one batch. `send claim <shop> <order-number>
[--confirm]` sends exactly one claim per approval. Today's `send` takes only `--confirm`, so this
changes it. Every `send`, dry run included, is run by the human; agents exercise it only through
tests (see [Who runs a send](#who-runs-a-send)). A confirmed send needs `--confirm` and the
human's one-shot marker, checked and consumed by the CLI (D-4). *Motivation:* claims involve money,
so one approval should mean one claim.

### 20. An unreadable receipt marks the claim sent (decided)
If submit was clicked but no reference matches, the claim is marked `sent` with no reference and a
loud warning to check by hand. A failure before submit leaves it `drafted`. *Motivation:* after the
click, the shop may have the claim. Marking it `sent` means it is never sent twice, and the warning
makes the missing reference visible.

### 21. Shop-file `dry_run: true` is a per-shop kill switch (decided)
When it is true, even `--confirm` is a dry run for that shop. Today `parseShop` type-checks the field,
but no code acts on it. Flipping shop A to `dry_run: false` is a separate step that the human approves
and does (plan item 9). *Consequence, as decided:* one flag covers alerts and claims together, so
flipping it turns on both for that shop. *Motivation:* a shop can be kept dry while its form or
receipt is unproven, whatever flag is typed.

### 22. Claim outcomes set by hand (decided)
`refunded`, `refused` and `expired` are set by editing `watchlist.json`. A command for it is future
work. *Motivation:* the outcome arrives from the shop outside price-watch, and the states already
exist in `CLAIM_STATES`.

### D-1: What happens to a `drafted` claim whose price-protection window closes before it is sent?            RESOLVED 2026-12-03

**RESOLVED 2026-12-03 with the user: option (b), remind.** `report` gets a section `Window closed,
not sent:` listing every `drafted` claim with `today > lastClaimable` and its last claimable date. It
stays on every run until the person sets a state by hand. Nothing writes, so decision 22 and the
report's read-only role are untouched.

*Motivation (the user's words):* a claim missed is money lost, so it must stay visible until the user
resolves it. Verified facts it rests on (at `32d04be`): `expired` exists in `CLAIM_STATES`
(`src/watchlist.ts:11`) and no code sets any claim state; `send claim` refuses a closed window
(decision 17), so only visibility is at stake; the 3-day list drops a claim the day after its last
claimable date, which is the gap the section fills. The accepted failure mode: a closed claim stays
`drafted`, so future code that counts `drafted` claims as actionable would be wrong, and any such
code needs a test that excludes closed ones.

*Rejected:*
- **(a) Expire quietly.** Silent: a claim the user meant to send lapses with no notice, and code
  writes a state that decision 22 gives to the human.
- **(c) Expire and report once.** The "once" needs a new field or a time box, and a user who misses
  the time box never sees the notice: (a)'s silence, delayed.
- **A refusal** (for example `check` exiting non-zero while a closed drafted claim exists). It would
  block price checks for every watch over one bookkeeping entry.

Walk sheet, as walked:

- **What it decides.** It decides what price-watch does with a claim that is still `drafted` the day
  after its last claimable date. Plan item 10 hangs on it, and so do the report's handling of such
  claims and whether `check` writes claim states.
- **The facts that constrain the options.**
  - `expired` already exists in `CLAIM_STATES` (`src/watchlist.ts`), and no code sets any claim
    state today.
  - Decision 22: `refunded`, `refused` and `expired` are set by hand. An option where the code sets
    `expired` changes decision 22 for this one case.
  - Decision 17: `send claim` refuses after the window closes (`window closed on <date>`), so a
    drafted claim past its window can never be sent by mistake. Only bookkeeping and visibility are
    at stake.
  - Decision 1: the report's 3-day list shows a drafted claim only while
    `today <= lastClaimable <= today + 2`. On the day after the last claimable date, the claim drops
    out of that list with nothing else showing it. That is the gap.
  - Decision 1: `report` is local and, as designed above, read-only. `check` is the only command that
    writes the watchlist on a schedule.
  - Decision 18: any claim, in any state, blocks a new claim for its purchase. The window is closed in
    every option, so no new claim is possible anyway.
- **Options.**
  - **(a) Expire quietly.** `check` sets `expired` on every `drafted` claim with
    `today > lastClaimable`.
    - *Costs:* code writes a state that decision 22 gives to the human.
    - *Failure mode:* silent. A claim the user meant to send lapses, and nothing says so. The first
      sign is an `expired` entry in a file the user rarely opens. This is a bad answer that looks
      like a good one.
    - *What degrades:* visibility of missed money. *What still works:* states stay accurate and the
      report stays short.
    - Setting it from `report` instead would make `report` a writer, against its local, read-only
      role.
  - **(b) Remind.** `report` gets a section, `Window closed, not sent:`, listing every `drafted`
    claim with `today > lastClaimable` and its last claimable date. The list stays until the human
    sets a state by hand. Nothing writes.
    - *Costs:* a list that grows if ignored.
    - *Failure mode:* the claim stays `drafted` while it cannot be sent. Any future code that counts
      `drafted` claims as actionable (a "pending claims" count, a future scheduler) would be wrong,
      and nothing would catch it.
    - *What degrades:* report noise. *What still works:* decision 22 is untouched, `report` stays
      read-only, and the miss is visible every run.
  - **(c) Expire it and report it once.** `check` sets `expired` and records that it did, and the next
    `report` shows it once.
    - *Costs:* "once" needs memory, either a new field (`expired_on`, plus a "reported" flag that
      `report` would write) or a time-boxed rule such as "expired within the last 7 days".
    - *Failure mode:* if the user does not run `report` inside the time box, the notice is never
      seen. This is the silence of (a), delayed.
    - *What degrades:* visibility after the time box. *What still works:* states are accurate, and
      the list does not grow.
  - **Rejected:** a refusing option (for example, `check` exits non-zero while a closed drafted claim
    exists). It would block price checks for every watch over one bookkeeping entry. No unsafe
    degraded answer justifies that.
- **Proposal.** (b). It is the only option that degrades visibly without a time box. It keeps
  decision 22 and the report's read-only role intact. Its failure mode lies in code that does not
  exist yet, and a test on that code can guard against it. The decision is the user's.
- **Worked example.** Purchase A-1000002, 2026-11-20 at 329.00, `window_days: 14`, so the last
  claimable date is 2026-12-04 (`addDays`, measured). It is drafted on 2026-12-02 and never sent.
  - 2026-12-03 `report`: listed under "Claims closing within 3 days, claimable until 2026-12-04" in
    every option.
  - 2026-12-05 `send claim shop-a A-1000002 --confirm`, run by the human: refused, `window closed on
    2026-12-04`, in every option.
  - 2026-12-05 `report`:
    - (a): nothing. The claim is `expired` and the user is never told.
    - (b): under `Window closed, not sent:`, the row
      `shop-a  A-MON27  order A-1000002  drafted 2026-12-02  claimable until 2026-12-04` (format: the
      Report section). The row repeats on later runs until the state is edited.
    - (c): shown on the first report after the expiry, then never again.
  - A wrong implementation of (b) that tests only the 3-day list stays green, while the claim
    silently leaves the report on 12-05. The test for item 10 must assert that the 12-05 report line
    is present.
- **Impact.**
  - `src/cli.ts`, the report: options (b) and (c).
  - The `check` code path and `saveWatchlist`: options (a) and (c).
  - Possibly a new optional claim field: (c).
  - Decision 22's wording: options (a) and (c).
  - `GLOSSARY.md`, the "Claim outcome" entry ("The person records it"): options (a) and (c), where
    price-watch records `expired` itself.
  - Plan item 10 only. No other PRD edits these files.
- **Interacts with.** Decisions 1, 17, 18 and 22. D-2, D-3 and D-4: none.

### D-2: What target price does `bought` give a watch it creates, and what does it do with a watch that exists?            RESOLVED 2026-12-03

**RESOLVED 2026-12-03 with the user: option (c) with the price paid as the default, plus (e) and
(h).** `bought` takes an optional `--target <price>`. Without it, a created watch's target is the
price paid, and the command prints that: `watch created with target 329.00 (the price paid; no
--target given)`. An existing watch keeps its target, and a differing `--target` is reported as not
applied (e). A purchase whose watch is `gone` is recorded with a warning, and the watch stays `gone`
(h). The purchase is recorded in every case.

*Motivation (the user's words):* if a product was bought at that price, they want to hear when it
gets cheaper. So the default is not the proposal's 0 but the price paid, which is option (a)'s
target used as (c)'s printed default. The failure mode recorded under (a) is the intended behaviour
here: a price-protection drop below the price paid is also a drop below target, so one check
drafts the claim and makes the watch `dropped`, and the next `send alerts` mentions it. The
default is printed, so nothing about it is silent. Verified facts it rests on (at `a644978`):
`checkWatch` requires a `target_price` (`src/watchlist.ts:88`), a target of 0 can never fire
(strict comparison, decision 2), and `dueWatches` skips `gone` (`:135`).

*Rejected:*
- **Default 0 (the proposal), or (b) with no flag.** Never alerts; the user wants the alert.
- **(a) with no flag.** No way to set a different target when recording the purchase.
- **(d) Refuse without `--target`.** Blocks recording the purchase, and no degraded answer corrupts
  data, so the refusal has no stated reason.
- **(f) Update the existing target.** Recording a purchase would silently rewrite a standing choice.
- **(g) Refuse a `--target` when a watch exists.** Blocks the purchase over an alert setting.
- **(i) Revive a `gone` watch.** The reason it was `gone` still holds, so the revival hides it.
- **(j) Record silently.** The person believes the purchase is covered while it is never checked.

Walk sheet, as walked:

- **What it decides.** Decision 5 says that `bought` creates a watch when none exists, but a `Watch`
  needs a `target_price`. `checkWatch` calls `checkPrice(entry, "target_price", ...)`, so a watch
  without one fails to load. The syntax in decision 5 has no target flag. It also decides what
  `bought` does when a watch for the shop and product already exists, including a `gone` one. Plan
  item 3 hangs on this.
- **The facts that constrain the options.**
  - `target_price` must be a number of 0 or more (`checkPrice`).
  - Decision 2 makes the triggers independent. A price-protection drop needs only the purchase, so
    the target of a created watch affects alerts only, never claims.
  - A drop below target is strict, so a target of 0 can never fire.
  - `due` prints `target <n>` for every watch, so the value is visible there.
  - An existing watch's target is a choice the person already made.
  - `check` looks for price-protection drops only on due watches, and `dueWatches` skips `gone`. A
    purchase whose only watch is `gone` is never checked, so it can never get a claim.
- **Options.**
  - **(a) The target is the price paid.**
    - *Costs:* none in syntax.
    - *Failure mode:* every price-protection drop is also a drop below target, so the user gets an
      alert email for a product they already own. A target the user never chose looks chosen.
    - *What degrades:* alert relevance. *What still works:* claims, and the purchase record.
  - **(b) The target is 0 (never alerts).**
    - *Costs:* none in syntax.
    - *Failure mode:* the watch exists only to drive claims. If the user later wants alerts and
      forgets to set a target, nothing tells them. That is visible only as `target 0` in `due`.
    - *What degrades:* nothing fires for alerts. *What still works:* claims.
  - **(c) An optional `--target <price>`, defaulting to (a) or (b), with the default printed.**
    - *Costs:* adds a flag to the syntax settled in decision 5.
    - *Failure mode:* the default is still a guess, but it is announced:
      `watch created with target 0.00 (no --target given)`.
    - *What degrades:* the same as the chosen default. *What still works:* everything.
  - **(d) Refuse without `--target` when a watch must be created.**
    - *Costs:* blocks recording the purchase, which is the write that matters for money.
    - *Reason test:* no degraded answer here corrupts data, so the refusal has no stated reason.
  - **When a watch exists (any option above).** `bought` never creates a second watch. Choices for
    the existing watch:
    - **(e) Keep it as it is.** A `--target` that differs (under (c)) is reported, not applied:
      `watch for A-MON27 exists with target 299.00; --target 279.00 not applied`.
      - *Failure mode:* the person meant to change the target and must edit it by hand; the message
        says so.
    - **(f) Update its target** from `--target`.
      - *Failure mode:* recording a purchase silently rewrites a standing choice, and a typo in
        `--target` changes alerts with no other sign.
    - **(g) Refuse** a `--target` when a watch exists.
      - *Failure mode:* blocks recording the purchase over an alert setting, the same cost as (d).
  - **When the existing watch is `gone`.** Choices:
    - **(h) Record the purchase and warn:** `watch for A-MON27 is gone; this purchase will not be
      checked for price protection`. The watch stays `gone`.
      - *Failure mode:* none silent. The person sees that no claim can follow.
    - **(i) Revive the watch** to `watching`.
      - *Failure mode:* `gone` was set because the page no longer exists, so the next check sets it
        `gone` again, or, on a shared page (D-3), marks it `stale` forever. The revival hides that.
    - **(j) Record the purchase silently.**
      - *Failure mode:* silent. The purchase is never checked, and the person believes it is covered.
      This is a bad answer that looks like a good one.
- **Proposal.** (c) with default 0, plus (e) and (h). The purchase is always recorded. Claims work
  immediately, and an alert never fires on a target the user did not set. The default, a target
  that was not applied, and a purchase that cannot be checked are all printed, so nothing degrades
  silently. The decision is the user's.
- **Worked example.** `bought shop-a A-MON27 --paid 329.00 --order A-1000001` with no watch, then a
  check reading `€ 319.00` on shop A's page:
  - (a): a claim is drafted *and* the watch goes `dropped` (31900 < 32900). The next `send alerts`
    emails it.
  - (b), (c) with default 0: a claim is drafted and the watch stays `watching`.
  - (d): the purchase is refused, so neither happens.

  The same command when a watch with target 299 exists, with `--target 279.00`:
  - (e): the purchase is recorded, the target stays 299.00, and the message says 279.00 was not
    applied.
  - (f): the target becomes 279.00.
  - (g): the purchase is refused.

  The same command when the A-MON27 watch is `gone`:
  - (h): the purchase is recorded and the warning is printed. `report` counts it under purchases
    in their window without a claim until the window closes.
  - (i): the watch is `watching` again until the next check.
  - (j): the purchase is recorded and nothing is said.
- **Impact.** `src/cli.ts`, the `bought` argument parser, usage line and messages, and plan item 3.
  Under (c) or (d), the wording of decision 5's syntax changes in the same commit.
- **Interacts with.** Decisions 2 and 5. D-3, settled: a watch on a fixed-URL shop never becomes `gone` by itself. D-1 and D-4: none.

### D-3: How does `check` know shop A's page is the watched product's page?            RESOLVED 2026-12-03

**RESOLVED 2026-12-03 with the user: option (c), a product match in the shop file.** A new optional
`price.product_when`, a selector template that must match on the page. Shop A gets `product_when:
'#product[data-sku="{{ product }}"]'`. No match means `stale` with `page is not for <product>`, and
`send claim` refuses the same way. `parseShop` requires either `{{ product }}` in `price.url` or
`product_when`. A 404 means `gone` only when `price.url` names the product. On a fixed URL it means
`stale` with `HTTP 404`. A product that left a fixed-URL shop's page stays `stale` until the person
sets it `gone` by hand.

*Motivation (the user's words):* a wrong product must show up as stale, not as a price the user
trusts. Verified facts it rests on (at `3464c5b`): shop A's server ignores the query string and
serves one page (`main.ts:11-15`), the page names its product (`index.html:30`, identical in the
fixture), and `src/shop.ts` has no product concept. **Unmeasured:** that `node-html-parser` matches
`#product[data-sku="A-MON27"]` exactly; the contract case "finds the product" in item 2a is what
proves it, and the existing contract test already uses quoted attribute selectors (`[name="..."]`).

*Rejected:*
- **(a) No check.** Silent: another shop A product reads A-MON27's price, and one 404 retires every
  shop A watch for good.
- **(b) `{{ product }}` required in `price.url`.** On the demo the query string is ignored, so it is
  (a)'s silence behind a URL that looks per-product, and shop A's file would name an address shop A
  does not use.
- **Refusing a second product per shop.** Nothing says which product the page is, so the first watch
  could already be the wrong one.

Walk sheet, as walked:

- **What it decides.** Shop A's `price.url` is one fixed URL with no `{{ product }}`, and a watch
  names a product. It decides what `check` and `send claim` do when the page they read may not be the
  watched product's page, what a 404 on that shared page means, and what happens when the product
  leaves the page. Plan item 2a (`check`) hangs on it, and so does the re-check in item 7.
- **The facts that constrain the options.**
  - `shops/shop-a.yaml`: `url: http://localhost:8080/`, with no product in it. The shop file names no
    product anywhere.
  - Shop A's server serves the same page for `/` and `/index.html`, and 404 for every other path
    (`sites/shop-a/main.ts:11-15`). A query string does not change the path, so `/?sku=A-MON28`
    serves the A-MON27 page.
  - The page names its product: `<section id="product" data-sku="A-MON27">` (`index.html:30`). The
    recorded fixture has the same bytes.
  - The watchlist accepts any product string for a shop; nothing ties a watch to the page.
  - Decision 14: a wrong price is the expensive failure, because it drafts wrong claims and sends
    wrong alerts.
  - Review checks: shop-specific behaviour lives in the shop file, not in `src/`.
  - **A 404 on a shared page is shop-wide.** With one URL for every product, one 404 (a restart, a
    moved page, a brief outage) answers for every watch on the shop at once. `gone` is permanent:
    `dueWatches` never checks a `gone` watch again, so treating that 404 as `gone` retires every
    shop A watch for good.
  - **A product can leave a shared page while the page stays up.** The page then answers 200 for
    another product, or none. No 404 ever comes, so no watch for the removed product ever becomes
    `gone` by itself.
- **Options.**
  - **(a) One page per shop file, no check.** Every watch on shop A reads the same page.
    - *Costs:* none.
    - *Failure mode:* silent and costly. A watch on any other shop A product reads A-MON27's price,
      goes `dropped` on a price that is not its own, and a purchase of it gets a claim drafted
      against another product's price. Nothing says so. A 404 makes every shop A watch `gone` for
      good. A product removed from the page keeps reading whatever product replaced it.
    - *What degrades:* correctness for every product but one. *What still works:* the intake's one
      monitor.
  - **(b) `{{ product }}` required in `price.url`.** Shop A's URL becomes, for example,
    `http://localhost:8080/?sku={{ product }}`.
    - *Costs:* shop A's file changes to an address shop A does not use; its page lives at `/`.
    - *Failure mode:* on the demo, the query string is ignored, so every product still reads the
      A-MON27 page: (a)'s silence, hidden behind a URL that looks per-product, and the demo never
      returns a 404 for a product. Correct only for a shop that really 404s an unknown product;
      there a 404 is per product, and `gone` is right.
    - *What degrades:* the shop file stops describing shop A. *What still works:* shops with real
      per-product URLs.
  - **(c) A product match in the shop file.** A new optional `price.product_when`, a selector
    template that must match on the page for it to count as the watched product's page. Shop A gets
    `product_when: '#product[data-sku="{{ product }}"]'`. No match means `stale` with
    `page is not for A-MON28`; `send claim` refuses the same way. `parseShop` requires either
    `{{ product }}` in `price.url` or `product_when`, so no shop file can fall back to (a). When
    `price.url` has `{{ product }}`, `check` fills it in. A product containing `"` or `\` is
    refused, so it cannot break out of the selector.
    - **404 under (c):** for a URL with `{{ product }}`, a 404 means `gone`. For a fixed URL such as
      shop A's, a 404 means `stale` with `HTTP 404`, never `gone`, so one outage cannot retire every
      watch on the shop.
    - **Removed product under (c):** the page answers but `product_when` does not match, so the
      watch is `stale` with `page is not for A-MON28` on every run. It stays in the report's
      `Stale watches:` list until the person sets it `gone` by hand in `watchlist.json`.
    - *Costs:* one field in the schema and in shop A's file, one contract-test case ("finds the
      product"), and the product match becomes one of the three things read from the untrusted page. A product
      that is really gone from a fixed-URL shop stays `stale`, and is due on every run, until the
      person retires it.
    - *Failure mode:* loud. The wrong product shows as `stale` with a reason in `check`, and under
      `Stale watches:` in the report. If shop A later drops `data-sku`, every watch goes `stale`, and the contract test
      against a fresh recording fails first. Nothing on a fixed-URL shop becomes `gone` by itself.
    - *What degrades:* nothing silently. *What still works:* everything, and a future shop with
      per-product URLs uses `{{ product }}` instead.
  - **Rejected:** refusing a second product per shop (`bought` and the watchlist loader allow one
    product per shop with a fixed URL). Nothing says *which* product the page is, so the first watch
    could already be the wrong one: (a)'s failure with an extra rule.
- **Proposal.** (c). It reads what shop A's own page already says, keeps the check in the shop file,
  and turns the costly silent failure into a visible `stale`. The decision is the user's.
- **Worked example.** Watches on shop A for A-MON27 (target 299) and A-MON28 (target 199); the page
  shows A-MON27 at `€ 289.00`, in stock.
  - (a): both go `dropped` at 289.00. A-MON28's line in the alert says it costs 289.00, which nobody
    measured. A purchase of A-MON28 at 299.00 gets a claim drafted (28900 < 29900).
  - (b): the same on the demo, because `/?sku=A-MON28` serves the A-MON27 page.
  - (c): A-MON27 goes `dropped`. A-MON28 goes `stale` with `page is not for A-MON28`, shows under
    `Stale watches:` in the report, and gets no claim.

  The next day `npm run site` is down for a restart and `check` gets HTTP 404:
  - (a): both watches go `gone` and are never checked again. A-MON27's open claim window passes
    unwatched.
  - (b): on the demo, both go `gone` the same way.
  - (c): both go `stale` with `HTTP 404`. The day after, the page is back and A-MON27 reads its
    price again.
- **Impact.** `src/shop.ts` (the field, the "url or product_when" rule and the `{{ product }}`
  substitution), `shops/shop-a.yaml` (one line), `test/shop-a-page.test.ts` (one case),
  `test/shop.test.ts` (`VALID` and a rejection case), the 404 rule in [Check](#check-decisions-2-6-7-8-14),
  plan items 2a and 7. Under (b), shop A's `price.url` changes instead. Under (a), nothing.
- **Interacts with.** Decisions 6, 7, 13, 14 and 17. D-2, settled: a purchase whose watch is `gone` is recorded with a warning. D-1
  and D-4: none.

### D-4: What does a confirmed send need when the human runs it?            RESOLVED 2026-12-03

**RESOLVED 2026-12-03 with the user: option (a), the CLI requires and consumes the marker.** A
confirmed send needs `--confirm` and an existing `.price-watch/confirmed`. `src/` deletes the marker
once a real send is attempted. The hook keeps requiring the marker for an agent's command line but
stops deleting it. Two details were proposed with the answer and the user did not object: a dry run,
or a confirmed send that the kill switch (decision 21) turns into a dry run, leaves the marker alone;
and a failed send does not restore it, so the human creates a new one to retry.

*Note from implementation (PR #22 review, 2026-12-04):* "stops deleting it" applies to a
price-watch send, which the CLI consumes. The hook also gates curl, wget, mail and raw-socket writes
with the same marker, and nothing else consumes it for those. So the hook still deletes the marker
when it allows one of them, including a price-watch send chained with one. Otherwise a marker left
by a kill-switch dry run would approve every later agent-run curl POST.

*Motivation (the user's words):* a claim nobody approved cannot be unsent, so the gate must hold
however price-watch is started. Verified facts it rests on: `src/` reads no marker today, and the
hook's pattern matches `npx price-watch send ...` but not `node bin/price-watch.js send ...`
(measured), so a hook-only gate leaves a path to a confirmed send that nobody approved.

*Rejected:*
- **(b) Reword the review check so `--confirm` alone is the human's approval.** Silent: an agent that
  starts the CLI by a path the hook does not match sends with `--confirm` alone, and only the kill
  switch stands in the way, and only until item 9.
- **(c) Typed confirmation.** An agent can pipe the answer in, so it adds no gate against agents and
  only slows the human and scripted use.
- **A refusal unless stdin is a terminal.** An agent can use a pseudo-terminal, and it breaks the
  human's scripted sends.

`docs/agents/review-checks.md` stays as written: option (a) is what it already says.

Walk sheet, as walked:

- **What it decides.** It decides whether `src/` itself requires the human's marker for a confirmed
  send, or whether `--confirm` alone is the approval when the human runs price-watch. Plan item 5
  builds the gate; items 6 and 8 send through it.
- **The facts that constrain the options.**
  - `docs/agents/review-checks.md:5-6`: "A send needs `--confirm` on the command and the human's
    marker (`.claude/hooks/deny-outward-send.sh`)." Reviewers check every diff against it.
  - The hook sees only an agent's tool calls. The human's own terminal never runs it.
  - Nothing in `src/` reads `.price-watch/confirmed`. `guardedSend` checks only `confirm === true`
    (`src/send.ts`).
  - The hook removes the marker when it allows a send (`rm -f "$marker"`, `:78`), *before* the
    command runs.
  - The hook denies any agent tool call that creates or touches the marker (`:57-67`). Only the human
    creates it.
  - The hook's pattern is a tripwire, as its header says (`:10-12`). Measured with the hook's own
    regex: `npx price-watch send claim x --confirm` matches; `node bin/price-watch.js send claim x
    --confirm` does not, because `.js` follows `price-watch`. So an agent can reach a confirmed
    send without the hook ever seeing it.
  - Decision 21's kill switch already makes every send for a `dry_run: true` shop a dry run, whoever
    runs it.
- **Options.**
  - **(a) The CLI requires and consumes the marker.** A confirmed send needs `--confirm` *and* an
    existing `.price-watch/confirmed`; `src/` deletes the marker once the send is attempted (one
    marker, one send). The hook keeps requiring the marker for an agent's send but stops deleting
    it, because the CLI is now the one consumer; otherwise the hook's deletion would make every
    agent-run confirmed send fail.
    - *Costs:* the human creates the marker before each confirmed send, in their own terminal too.
      One line changes in the hook, which is course material.
    - *Failure mode:* loud. A confirmed send without the marker refuses with a message naming it.
      If the hook is not changed, agent-run confirmed sends always refuse, which is safe and visible.
    - *What degrades:* one extra step per send for the human. *What still works:* the review check
      as written, and the gate holds however price-watch is started.
  - **(b) Reword the review check: `--confirm` is the human's approval in their own terminal.** The
    marker stays the hook's gate for agents only. Nothing in `src/` changes for this.
    - *Costs:* edit `review-checks.md` to say the marker gates agents, not the CLI.
    - *Failure mode:* silent. An agent that starts the CLI by a path the hook does not match
      (`node bin/price-watch.js send …`, a script file) makes a confirmed send with `--confirm`
      alone. Only the kill switch stands in the way, and only until item 9.
    - *What degrades:* the human gate for agents becomes a tripwire only. *What still works:* the
      human's own sends, with no extra step.
  - **(c) The CLI asks for typed confirmation** ("type the order number to send") on a confirmed
    send.
    - *Costs:* an interactive prompt in a CLI the user may run from cron (decision 8 covers only
      `check`, but the habit carries).
    - *Failure mode:* an agent can pipe the answer in, so it adds no gate against agents; it only
      slows the human.
    - *What degrades:* scripted use. *What still works:* the human's sends.
  - **Rejected:** the CLI refuses every confirmed send unless stdin is a terminal. An agent can run
    a command under a pseudo-terminal, so the check is no gate, and it breaks the human's own
    scripted sends.
- **Proposal.** (a). It is the only option where the review check holds as written and the gate
  does not depend on the hook's pattern matching. Its cost is one step per send, which fits
  decision 19's "one approval, one claim". The decision is the user's.
- **Worked example.** Shop A after item 9 (`dry_run: false`), claim A-1000001 drafted, no marker.
  - The human runs `send claim shop-a A-1000001 --confirm` in their terminal:
    - (a): refused, `no confirmation marker: create .price-watch/confirmed to approve this one
      send`. After `touch .price-watch/confirmed` and the same command: submitted, claim `sent`,
      marker gone.
    - (b), (c): submitted at once ((c) after the typed answer).
  - An agent runs `node bin/price-watch.js send claim shop-a A-1000001 --confirm`, which the hook
    does not match:
    - (a): refused, no marker, and the agent cannot create one.
    - (b): submitted. Nobody approved it.
    - (c): submitted after the agent pipes the order number in.
- **Impact.**
  - `src/send.ts` (`guardedSend`) and the send paths in `src/cli.ts`: option (a). Plan item 5 adds
    the gate; items 6 and 8 inherit it.
  - `.claude/hooks/deny-outward-send.sh`, one line, and its selftest cases: option (a).
  - `docs/agents/review-checks.md`: option (b).
  - [Who runs a send](#who-runs-a-send) and decision 19's wording: every option.
  - The user docs in item 11: every option.
- **Interacts with.** Decisions 19 and 21. D-1, D-2 and D-3: none.

### D-5: Does a last claimable day that falls on a weekend move?            RESOLVED 2026-12-05

**RESOLVED 2026-12-05 with the user: (a), a last claimable day that falls on a Saturday or a Sunday
moves to the following Monday.** Motivation: shop A's own price-protection terms say so. Its
customer service is closed at the weekend, and a claim it receives on the Monday after a window
that ended at the weekend is still honoured. `report` dropping such a claim from the 3-day list on
the Sunday, and `send claim` refusing it on the Monday, would lose the user money shop A still owes.
Decision 3's "up to and including" still holds: Monday is the last day shop A accepts. Rejected:
(b) a per-shop setting in the shop file, because shop A is the only shop and decision 1 keeps the
rest out of scope; it can follow when a second shop's terms differ; (c) leave decision 3 as it was,
which closes the window a day or two before shop A does.

- **What it decides.** The date `lastClaimable` returns, and so the day `report` stops listing a
  claim as closing, the day it first lists it as closed, and the last day `send claim` accepts it.
- **Impact.** `lastClaimable` in `src/watchlist.ts`, and the existing assertions whose last
  claimable day falls on a weekend (listed in plan item 12).
- **Interacts with.** Decision 3 (the day arithmetic stays), D-1 (a claim is "past its window" from
  the day after the moved date).

## Implementation plan

Each item is one ticket, except two: 2a is three tickets (the watchlist model and `product_when`
split out first, then `check`), and 2b shares `check`'s ticket, so `check` never records a drop
without drafting the claim. Each ticket starts with `PRD: watch-shop-a` and closes through its PR.
Every item names what it needs first. Agents write ticket bodies, PR bodies and commit messages
that mention a send through files (`--body-file`, `git commit -F`; see
[Who runs a send](#who-runs-a-send)). Item 2a is the first vertical slice: shop A's price from its
page, through the watch states, written to the watchlist, against the recorded page. Item 2b adds
the claim drafts.

- [x] **2a. `check` through the product page, to watch states** ([#7](https://github.com/KenKor/price-watch/issues/7), [#8](https://github.com/KenKor/price-watch/issues/8), [#9](https://github.com/KenKor/price-watch/issues/9)) (decisions 3, 4, 6, 7, 8, 9, 14;
  D-3).
  - Watchlist model in `src/watchlist.ts`: add the `purchases` list and validate it; make `Claim`
    refer to its purchase by `(shop, order_number)`, without `purchase` or `product`; reject the old
    embedded shape with a message naming the new one; add `saveWatchlist`, `toCents`, the cents
    formatter and `lastClaimable`.
  - `check`: inject `fetch` in `CliEnv`; move `node-html-parser` from devDependencies to
    dependencies; read the page (price text, stock, the `product_when` match); apply the 404 rule
    (`gone` only when `price.url` names the product, else `stale`) and `stale` for other failures; apply the transition table, out-of-stock column included; write the
    watchlist once.
  - D-3: fill `{{ product }}` into `price.url` when present. Add `product_when` (with the
    `{{ product }}` substitution, the refusal of a product containing `"` or `\`, and the "url or
    product_when" rule) to `src/shop.ts`, the line to `shops/shop-a.yaml`, and "finds the product"
    to `test/shop-a-page.test.ts`.
  - Assertion changes: in `test/watchlist.test.ts`, "is empty when the file does not exist" (it
    expects `{ watches: [], claims: [] }`) and "loads watches and claims" (it reads
    `claims[0]?.purchase.order_number`); in `test/cli.test.ts`, "says check is not implemented yet";
    `VALID` in `test/shop.test.ts` gains `product_when` (it has neither that nor
    `{{ product }}`, so every case built on it would fail the new rule), plus a case rejecting a
    shop file with neither.
  - Cover the worked example's watch column (12-01 to 12-06) against the recorded page and variants
    of it, every out-of-stock cell of the transition table, price texts that are not prices
    (`1.299,00`, `from € 289.00`), a price in another currency (`$ 289.00`), a missing `#price`,
    the fixed-URL 404 (`stale`, never `gone`) and the wrong-product case (`page is not for A-MON28`),
    and the untrusted-content test.
- [x] **2b. Price-protection drafts in `check`** ([#9](https://github.com/KenKor/price-watch/issues/9)) (decisions 2, 3, 9, 18; needs 2a). Draft a claim for
  every purchase with an open window, no claim in any state, and `toCents(p) < toCents(paid_price)`,
  on in-stock readings only. Cover the worked example's claim column, the window's last day and the
  day after, a price equal to the price paid, and a second drop after a claim exists.
- [x] **3. `bought`** ([#10](https://github.com/KenKor/price-watch/issues/10)) (decision 5; D-2; needs 2a's watchlist model, #7). Parse and validate the arguments, including the
  optional `--target`. Refuse a duplicate order number. Create the watch with `--target`, else the
  price paid, and print which. Keep an existing watch's target and report a differing `--target` as
  not applied. Record the purchase for a `gone` watch and warn. Print the last claimable date. Tests
  cover each message, and that a purchase is recorded in every case.
- [x] **4. `report`** ([#11](https://github.com/KenKor/price-watch/issues/11)) (decisions 1, 3; needs 2a's watchlist model, #7). Show the 3-day claims list (`REPORT_DAYS = 3`, today
  included), stale watches with their last good check, and the unclaimed-purchase count. Tests cover
  the boundaries: claimable until today, today + 2 (both listed), and today + 3 (not listed).
  The `Window closed, not sent:` section is item 10.
- [x] **5. Split `send`, the kill switch and the confirmation gate** ([#12](https://github.com/KenKor/price-watch/issues/12)) (decisions 19, 21; D-4). Add `send alerts [--confirm]` and
  `send claim <shop> <order-number> [--confirm]`. Bare
  `send` and unknown arguments print usage and send nothing. Add the `dry_run` helper to
  `src/shop.ts`, and make a confirmed send for a `dry_run: true` shop print why it sent nothing.
  Implement D-4: a confirmed send needs `--confirm` and `.price-watch/confirmed`, checked and
  deleted by `guardedSend` in `src/send.ts` when a real send is attempted (not for a dry run or a
  kill-switch dry run); refuse with `no confirmation marker: create .price-watch/confirmed to
  approve this one send`. In `.claude/hooks/deny-outward-send.sh`, remove the `rm -f "$marker"` line
  and its header comment about consuming, and replace the selftest's "marker consumed by the allowed
  send" case with one asserting that the marker is still there. Tests call `guardedSend` and `main()`
  with a temporary project directory. Each confirmed path still says that nothing was sent
  until items 6 and 8 land.
  - Assertion changes in `test/cli.test.ts`: the three `send` cases.
- [x] **6. The alert email** ([#13](https://github.com/KenKor/price-watch/issues/13)) (decisions 10, 21; needs 2a and 5; end to end after 2a). Add the
  `nodemailer` dependency behind an injected transport, fix the SMTP env var names and record them in
  decision 10. A dry run prints the email with the recipient as `$PRICE_WATCH_ALERT_TO`. A confirmed
  send leaves out shops with `dry_run: true`, and `dropped` becomes `alerted` only after the
  transport accepts the message. Each line's price is the watch's `last_price` (the `dropped`
  invariant in [Check](#check-decisions-2-6-7-8-14)).
  - Assertion changes in `test/cli.test.ts` (named by #13's implementation, 2026-12-04, not in the
    reviewed plan; the user approves them with the PR): "deletes the marker on a confirmed send"
    now expects the email sent and exit 0 (item 5's placeholder said nothing was sent until this
    item); "holds a confirmed send back for a shop with dry_run: true" now expects the held watches
    listed after the kill-switch line (#13: "listed as dry run").
- [x] **7. `send claim`, up to the dry run** ([#14](https://github.com/KenKor/price-watch/issues/14)) (decisions 12, 17, 18, 21; D-3; needs 2a and 5; end to
  end after 2b). Find the claim, refuse a closed window or a non-drafted claim, check again with item
  2a's page reading (a `product_when` mismatch refuses with `page is not for <product>`), refuse when
  the price is not below paid or the product is out of stock, fill the templates with buyer
  placeholders, and print.
  - Assertion changes in `test/cli.test.ts`: "holds a confirmed send back for a shop with dry_run:
    true" now expects the filled form before the kill-switch line (step 5: a `dry_run: true` shop's
    dry run prints the form). The other `send claim` cases get a drafted claim and a page to check;
    their assertions are unchanged. (Added by #14's PR, for the user to confirm.)
- [x] **8. Playwright submit** ([#15](https://github.com/KenKor/price-watch/issues/15)) (decisions 11, 12, 15, 20; needs 7). Add the `playwright` dependency
  behind an injected form driver; setup needs `npx playwright install chromium`. Use the
  made-up buyer in `test/fixtures/buyer.json` (added by #7). Read the buyer from env vars at send time. Open
  `price.url`. Wait for `receipt.selector` to be visible before matching (the page's hidden
  `SA-000000` would otherwise match). On no match after the click, mark the claim `sent` with no
  reference and a warning; on a failure before the click, leave it `drafted`. The human tries it
  against `npm run site` with `dry_run` still true for shop A, then with a local, uncommitted
  `dry_run: false` against the demo only.
  - Assertion change in `test/cli.test.ts`: "sends nothing with --confirm either, because no channel
    sends yet" (exit 1, nothing was sent) becomes "submits the claim with --confirm, and uses up the
    marker" (exit 0, the shop's reference printed): item 5's placeholder lasted until item 8. (Added
    by #15's PR, for the user to confirm.)
- **9.** Moved out at close-out, follows as ticket [#16](https://github.com/KenKor/price-watch/issues/16).
- [x] **10. Drafted claims past their window** ([#17](https://github.com/KenKor/price-watch/issues/17)) (D-1; needs 4). Add the report section `Window
  closed, not sent:`, listing every `drafted` claim with `today > lastClaimable` and its last
  claimable date, on every run until a state is set by hand. Nothing writes. The test asserts that
  the 2026-12-05 report shows `shop-a  A-MON27  order A-1000002  drafted 2026-12-02  claimable until 2026-12-04` for a
  claim drafted 2026-12-02 on a purchase of 2026-11-20 (window 14 days), that it is still there the
  next day, and that it is gone once the state is `expired`.
- [x] **11. User docs** ([#18](https://github.com/KenKor/price-watch/issues/18)) (decision 1; `documenter`; needs 2a to 8 and 10, not 9). Document the commands, the env
  vars (names only), who runs a send and what a confirmed send needs (`--confirm` and a marker the human creates
  each time, D-4), and the dry-run and
  kill-switch behaviour in `README.md`.
- [x] **12. Weekend last claimable days.** Follows D-5. `lastClaimable` moves a Saturday or Sunday
  last day to the following Monday. Changes every existing assertion whose last claimable day falls
  on a weekend, all in `test/report.test.ts`: in "on 2026-12-07, a drafted claim claimable until
  yesterday is listed", the purchase of 2026-11-22 (until 2026-12-06 becomes 2026-12-07, so it is
  listed as closing today); and in "counts purchases in their window with no claim", order
  A-1000004 of 2026-11-22 (closed becomes open until 2026-12-07, so the count goes from 2 to 3).
  Adds the 2026-11-21 and 2026-11-22 examples from [Watchlist model](#watchlist-model-decisions-4-9-18).
