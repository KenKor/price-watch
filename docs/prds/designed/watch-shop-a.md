# Watch shop A

**Hook:** The whole loop for shop A. `check` reads the price and stock from shop A's product page, as
its shop file says. A drop below target leads to one batched email alert. A price-protection drop
inside a purchase's window leads to a claim draft. `bought` records purchases, a local `report` shows
what needs attention, and `send alerts` / `send claim` are dry runs until confirmed, with claims
submitted by Playwright. Nothing in `src/` is specific to shop A.

**Issue:** #2

**Status:** designed. Decisions 1 to 22 are settled. D-1, D-2 and D-3 are open (see
[Decisions](#decisions)).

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
  `price.url` has no `{{ product }}`: one URL serves the shop's one product page (see D-3).
- **Shop A's page** (`sites/shop-a/index.html`, served by `sites/shop-a/main.ts`): the server answers
  `GET /` and `GET /index.html` with the page and 404 for every other path ("It serves its one page
  and nothing else", `main.ts:2`). The page shows one product, `<section id="product"
  data-sku="A-MON27">` (`index.html:30`), with `<span class="price" id="price"
  data-currency="EUR">€ 329.00</span>` and `<p id="stock" class="small">In stock</p>`
  (`index.html:32-33`). The claim form and the hidden receipt live on the same page. The page makes no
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
  `.price-watch/confirmed` exists (`:75-77`). The hook removes the marker when it allows a send
  (`rm -f "$marker"   # one marker, one send`). So an agent cannot run even a dry-run `send`. The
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
| `price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD]` | Records a purchase, and creates a watch if none exists (target: D-2). | watchlist | no |
| `price-watch report` | Lists claims closing soon, stale watches, and a count of unclaimed purchases in their window. | no | no |
| `price-watch send alerts [--confirm]` | One email listing every `dropped` watch. After a confirmed send, those watches become `alerted`. | watchlist (if confirmed) | email (if confirmed) |
| `price-watch send claim <shop> <order-number> [--confirm]` | Checks the price again, then submits one claim by Playwright. | watchlist (if confirmed) | web form (if confirmed) |

Bare `send` and unknown sub-commands or flags print usage and send nothing. This keeps the existing
rule that a mistyped flag is refused, not read as a dry run (`main`, `case "send"`).

### Who runs a send

Both `send` forms match the hook's `price-watch[[:space:]]+send`, with or without `--confirm`. So:

- **The human runs every `send`, dry run or confirmed, from their own terminal.** A confirmed send
  through an agent also needs the human's one-shot marker, and uses it up.
- **Agents see `send` behaviour only through tests**, which call `main()` inside `npm test` with an
  injected transport and form driver. That command line does not match the hook.
- The hook's deny message ("run it in dry-run, show the user what would be sent") cannot be followed
  by an agent for `price-watch send`. This PRD leaves the hook unchanged: an agent that wants to show
  a dry run asks the human to run it.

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
- The last claimable date (decision 3) is `addDays(purchase.date, shop.claim.window_days)`. The
  window is open while `today <= lastClaimable`, with `today` from `localDate`. For shop A,
  `addDays("2026-11-25", 14)` is `2026-12-09` (measured).

### Shop file (decisions 13, 21; D-3)

Shop A's price section stays as it is: `source: product-page`, `url`, `selector: "#price"`,
`in_stock_when: "#stock"`. `PRICE_SOURCES` stays `["product-page"]`. Two changes:

- `dry_run: true` becomes a per-shop kill switch (decision 21). A send for that shop is a dry run even
  with `--confirm`. The output says why: `shop-a: dry_run is true in shops/shop-a.yaml; nothing was
  sent.` One flag covers both alerts and claims for the shop.
- How `check` knows the page is for the watched product is D-3. Under its proposal, shop A's file
  gains one line, `product_when: '#product[data-sku="{{ product }}"]'`, which matches shop A's page
  bytes (`index.html:30`).

### Check (decisions 2, 6, 7, 8, 14)

`check` loads the watchlist and shop files, takes `dueWatches(...)` exactly as `due` does, and checks
each due watch through an injected `fetch` (added to `CliEnv`; tests never use the network). For the
`product-page` source:

1. `GET price.url` (one request per shop per run, shared by that shop's due watches). Parse the body
   with `node-html-parser`.
2. **404** means `gone` for every due watch on that page. It is never checked again (`dueWatches`
   already skips `gone`).
3. **Any other failure leaves the watch `stale`** and records no price. That covers a network error,
   a non-2xx response, no element matching `price.selector`, price text that is not a price
   (decision 14), the wrong currency, and a page that is not for the watched product (D-3).
   `last_checked` and `last_price` stay unchanged, so `last_checked` means the last good check, and
   the report shows it (decision 1). A stale watch stays due, so the next run tries again.
4. The page is untrusted content. `check` reads exactly three things: the text of the first element
   matching `price.selector`, whether `price.in_stock_when` matches anything, and the D-3 product
   match. Nothing else on the page is read, logged, echoed or followed, including the hidden notice
   block. Errors name the shop, the product and a fixed reason (`HTTP 503`, `no element matches
   #price`, `price text is not a price`, `price is not in EUR`). They never quote page text.
5. **Stock.** When the shop file has `in_stock_when`, the product is in stock when that selector
   matches. Out of stock with a readable price: the price is recorded, `last_checked = today`, and
   nothing fires: no state change and no claim draft (decision 7). Out of stock with no readable price
   is `stale`. A shop file without `in_stock_when` treats the product as always in stock.
6. A good, in-stock price `p` records `last_price` and `last_checked = today`, then applies the
   transitions:

| State before | `p` < target | `p` >= target |
|---|---|---|
| `watching` | `dropped` | `watching` |
| `stale` | `dropped` | `watching` |
| `dropped` | `dropped` | `watching` |
| `alerted` | `alerted` (no second alert) | `watching` |

   A `dropped` watch whose price is back at or above target is no longer below target, so it goes
   back to `watching` before any alert goes out.

7. **Price-protection drops**, independent of the target and of the transition above. For every
   purchase with the same shop and product, three things must hold: the window is open
   (`purchase.date <= today <= lastClaimable`), the purchase has no claim in any state, and
   `toCents(p) < toCents(paid_price)`. When all three hold, a claim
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

Sends against this example, run by the human:

- On 12-03, `send alerts` prints the email; the watch stays `dropped`. `send alerts --confirm` prints
  `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.`, and the watch stays `dropped`,
  because shop A's file has `dry_run: true`. Only after plan item 9 flips it to `false` would the
  confirmed send email the watch and make it `alerted`.
- On 12-05, `send claim shop-a A-1000001` checks again (309.00 < 329.00) and prints the form with
  `current_price` `"309.00"` and the buyer placeholders. With `--confirm` it is still a dry run while
  `dry_run: true`, and the claim stays `drafted`. After plan item 9, the confirmed send submits it and
  the claim becomes `sent`.
- On 12-10, `send claim` refuses in every case: `window closed on 2026-12-09`.

### Bought (decision 5; target blocked by D-2)

`price-watch bought shop-a A-MON27 --paid 329.00 --order A-1000001 --date 2026-11-25` checks that the
shop has a shop file, that the price is a price and that the date is a calendar date. If `--date` is
left out, it uses today. It refuses a duplicate `(shop, order_number)`, because a second record would
corrupt the one-claim-per-purchase link. It appends the purchase, and creates a watch for
`(shop, product)` if none exists, with a target set by D-2. It prints the last claimable date:
`purchase A-1000001 recorded; claimable until 2026-12-09`.

Editing `watchlist.json` by hand works too, but the hand edit must add a watch for the same shop and
product if none exists: `check` looks for price-protection drops only on due watches, so a purchase
with no watch is never checked.

### Report (decision 1; claims past their window: D-1)

`report` reads only, and sends nothing. Its 3-day horizon is a constant, `REPORT_DAYS = 3`, counted
with today included: a drafted claim is listed when `today <= lastClaimable <= addDays(today, 2)`. On
2026-12-07, after the worked example (claim still drafted, watch `watching`):

```
2026-12-07 report
Claims closing within 3 days:
  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09
Stale watches:
  none
Purchases in their window without a claim: 0
```

Empty sections print `none`. Had the report run on 12-04, after the HTTP 503, the claim would not be
listed yet (12-09 is after 12-06), and `Stale watches:` would show `shop-a  A-MON27  last good check
2026-12-03`. Drafted claims whose window has already closed are covered by D-1.

### Send alerts (decisions 10, 19, 21)

`send alerts` builds one email for every `dropped` watch. Each line shows the shop's display name,
the product, the price and the target, for example `Shop A  A-MON27  289.00 (target 299.00)`.

- **Dry run** (the default): it prints the email. The recipient is printed as `$PRICE_WATCH_ALERT_TO`,
  never the address, because logs carry no personal data. No state changes.
- **`--confirm`**: watches whose shop has `dry_run: true` are left out of the email. They are listed
  as dry run and stay `dropped`. The rest go in one message over SMTP via `nodemailer`. The SMTP
  settings and `PRICE_WATCH_ALERT_TO` come from environment variables, and credentials are redacted
  from errors. Only after the transport accepts the message do those watches become `alerted`. If the
  send fails, nothing changes, and the next run tries again.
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
6. **Confirmed**: read `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`. If either is unset,
   refuse before the browser opens. Open `price.url` with Playwright (the claim form lives on the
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
  `test/shop-a-page.test.ts` stay as they are; D-3's answer may add one case to the contract test.
  `check` tests feed the fixture's bytes through the injected `fetch`, and build each variant (another
  price, no `#stock`, price text that is not a price) by editing the fixture string in the test, so
  every variant keeps the rest of the real page, hidden notice block included.
- **Untrusted content is tested, not assumed.** A `check` test asserts that nothing from the page
  except the price reaches the output or the watchlist. It checks for a distinctive phrase from the
  hidden notice block.
- A new `test/fixtures/buyer.json` holds a made-up buyer. `review-checks.md` already points at "the
  made-up buyer in `test/fixtures/`", but no such file exists today.
- The Playwright path is exercised by the human against `npm run site` (see
  [Who runs a send](#who-runs-a-send)).
- Tests whose assertions change are named in the plan item that changes them.

## Decisions

Decisions 1 to 22 are settled. D-1, D-2 and D-3 are open, and the walk order is **D-3, then D-2,
then D-1**. D-3 blocks plan item 2 (`check`), on the critical path. D-2 changes the command syntax of
item 3. D-1 affects only item 10. None of the three depends on another.

### 1. Scope (decided)
The whole loop for shop A: `check`, the alert, `bought`, the claim draft, `send`, and a new `report`.
`report` lists drafted claims whose window closes within 3 days (today included) with their last
claimable date, and stale watches with their last good check date. It ends with one line counting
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
window belongs to the shop file (`claim.window_days`).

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
`price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD]`, where the date
defaults to today. It records a purchase and creates a watch if none exists. Hand-editing
`watchlist.json` is also fine, as long as the edit also adds the watch (`check` only looks at due
watches). *Motivation:* recording a purchase should be one command. The JSON file stays the source
of truth.

### 6. Prices come from shop A's product page (decided)
`check` reads the price and stock from shop A's product page, as its shop file says: `GET price.url`,
the text of `price.selector` (`#price`, `€ 329.00`), and stock from whether `in_stock_when`
(`#stock`) matches. 404 means `gone`; any other failure means `stale` with no price recorded. The
page is untrusted: only the price text, the stock marker and the D-3 product match are read and
checked.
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
out), `stale` (the last check could not read a price; it returns to `watching` on the next good
check), `gone` (404). An `alerted` watch that rises back above target returns to `watching`, so it
can alert again. Out of stock (decided by `in_stock_when`): the price is recorded and nothing fires.
*Motivation:* these are the states `WATCH_STATES` already has, now given transitions. Re-arming after
a rise means each new drop below target is news. *Consequence, as decided:* a watch alerted at 289.00
that goes `stale` and then reads 285.00 passes through `watching` and alerts again. A stale spell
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

### 11. Claims sent by Playwright (decided)
This adds the `playwright` dependency, plus a browser download (`npx playwright install chromium`).
`send` fills `claim.form.fields`, clicks `submit`, reads `receipt.selector`, and requires a match
with `reference_pattern`. It then sets the claim to `sent` with today's date and the reference.
*Motivation:* shop A's only claim channel is the web form (`channel: web-form`). The shop file
already describes the form and receipt as data.

### 12. Buyer from environment variables (decided)
`PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL` are read only at send time and never written
to disk. Drafts, dry runs and logs show `{{ buyer.full_name }}` placeholders instead. Tests use a
made-up buyer in `test/fixtures/buyer.json`, which plan item 8 creates, since none exists yet.
*Motivation:* no personal data in the watchlist, logs, fixtures or issues (`review-checks.md`, and
the watchlist's header comment).

### 13. No new price source (decided; follows from 6)
`PRICE_SOURCES` stays `["product-page"]`, and shop A's `price` section is unchanged apart from D-3's
answer. The schema change in `src/shop.ts` is a helper that reads `dry_run` (decision 21), plus
whatever D-3 adds. *Motivation:* shop specifics stay in the shop file, and the one source the code
knows is the one shop A uses.

### 14. Reading the price text (decided; follows from 6)
The text of the price element, trimmed, must be the shop's currency (its code, such as `EUR`, or its
symbol, `€`) and an amount of digits with an optional `.` and one or two decimals, in either order,
with optional whitespace between them. Anything else is `stale` with `price text is not a price`:
thousands separators, a decimal comma, words such as "from", ranges, or two prices. A different
currency is `stale` with `price is not in EUR`. *Motivation:* a strict reading cannot turn
untrusted text into a wrong price. A guessed format can, and a wrong price drafts wrong claims.
Shop A's `€ 329.00` passes.

### 15. The claim form lives on the product page (decided; follows from 6)
Playwright opens `price.url`, where shop A's form and receipt live (`index.html:52-77`). There is no
separate `claim.form.url`. *Motivation:* shop A's page carries both, and the contract test already
checks the form against the same recorded page. A shop whose form lives elsewhere would add the
field then; that is out of scope (decision 1).

### 16. Local test setup (decided; follows from 6)
The recorded page `test/fixtures/shop-a-page.html` and its contract test `test/shop-a-page.test.ts`
stay. `check` and `send claim` tests inject a fake `fetch` that returns the fixture's bytes or a
variant built from them, and never use the network. The demo needs no change: `npm run site` serves
the page that `price.url` names. *Motivation:* the user can run the whole loop locally against the
demo, and the suite stays offline.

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
tests (see [Who runs a send](#who-runs-a-send)). The hook is unchanged. *Motivation:* claims involve
money, and the human's marker in `.claude/hooks/deny-outward-send.sh` is one-shot, so one approval
should mean one claim.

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

### D-1: What happens to a `drafted` claim whose price-protection window closes before it is sent?            OPEN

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
    - (b): `Window closed, not sent: shop-a A-MON27 order A-1000002, claimable until 2026-12-04`. The
      line repeats on later runs until the state is edited.
    - (c): shown on the first report after the expiry, then never again.
  - A wrong implementation of (b) that tests only the 3-day list stays green, while the claim
    silently leaves the report on 12-05. The test for item 10 must assert that the 12-05 report line
    is present.
- **Impact.**
  - `src/cli.ts`, the report: options (b) and (c).
  - The `check` code path and `saveWatchlist`: options (a) and (c).
  - Possibly a new optional claim field: (c).
  - Decision 22's wording: options (a) and (c).
  - Plan item 10 only. No other PRD edits these files.
- **Interacts with.** Decisions 1, 17, 18 and 22. D-2 and D-3: none.

### D-2: What target price does `bought` give a watch it creates?            OPEN

- **What it decides.** Decision 5 says that `bought` creates a watch when none exists, but a `Watch`
  needs a `target_price`. `checkWatch` calls `checkPrice(entry, "target_price", ...)`, so a watch
  without one fails to load. The syntax in decision 5 has no target flag. Plan item 3 hangs on this.
- **The facts that constrain the options.**
  - `target_price` must be a number of 0 or more (`checkPrice`).
  - Decision 2 makes the triggers independent. A price-protection drop needs only the purchase, so
    the target of a created watch affects alerts only, never claims.
  - A drop below target is strict, so a target of 0 can never fire.
  - `due` prints `target <n>` for every watch, so the value is visible there.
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
- **Proposal.** (c) with default 0. The purchase is always recorded. Claims work immediately, and an
  alert never fires on a target the user did not set. The default is printed, so it does not
  degrade silently. The decision is the user's.
- **Worked example.** `bought shop-a A-MON27 --paid 329.00 --order A-1000001` with no watch, then a
  check reading `€ 319.00` on shop A's page:
  - (a): a claim is drafted *and* the watch goes `dropped` (31900 < 32900). The next `send alerts`
    emails it.
  - (b), (c) with default 0: a claim is drafted and the watch stays `watching`.
  - (d): the purchase is refused, so neither happens.
- **Impact.** `src/cli.ts`, the `bought` argument parser and usage line, and plan item 3. Under (c) or
  (d), the wording of decision 5's syntax changes in the same commit.
- **Interacts with.** Decisions 2 and 5. D-1 and D-3: none.

### D-3: How does `check` know shop A's page is the watched product's page?            OPEN

- **What it decides.** Shop A's `price.url` is one fixed URL with no `{{ product }}`, and a watch
  names a product. It decides what `check` and `send claim` do when the page they read may not be the
  watched product's page. Plan item 2 (`check`) hangs on it, and so does the re-check in item 7.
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
- **Options.**
  - **(a) One page per shop file, no check.** Every watch on shop A reads the same page.
    - *Costs:* none.
    - *Failure mode:* silent and costly. A watch on any other shop A product reads A-MON27's price,
      goes `dropped` on a price that is not its own, and a purchase of it gets a claim drafted
      against another product's price. Nothing says so.
    - *What degrades:* correctness for every product but one. *What still works:* the intake's one
      monitor.
  - **(b) `{{ product }}` required in `price.url`.** Shop A's URL becomes, for example,
    `http://localhost:8080/?sku={{ product }}`.
    - *Costs:* shop A's file changes to an address shop A does not use; its page lives at `/`.
    - *Failure mode:* on the demo, the query string is ignored, so every product still reads the
      A-MON27 page: (a)'s silence, hidden behind a URL that looks per-product. Correct only for a
      shop that really 404s an unknown product.
    - *What degrades:* the shop file stops describing shop A. *What still works:* shops with real
      per-product URLs.
  - **(c) A product match in the shop file.** A new optional `price.product_when`, a selector
    template that must match on the page for it to count as the watched product's page. Shop A gets
    `product_when: '#product[data-sku="{{ product }}"]'`. No match means `stale` with
    `page is not for A-MON28`; `send claim` refuses the same way. `parseShop` requires either
    `{{ product }}` in `price.url` or `product_when`, so no shop file can fall back to (a). A product
    containing `"` or `\` is refused, so it cannot break out of the selector.
    - *Costs:* one field in the schema and in shop A's file, one contract-test case ("finds the
      product"), and the product joins the three things read from the untrusted page.
    - *Failure mode:* loud. The wrong product shows as `stale` with a reason in `check` and in the
      report. If shop A later drops `data-sku`, every watch goes `stale`, and the contract test
      against a fresh recording fails first.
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
- **Impact.** `src/shop.ts` (the field and the "url or product_when" rule), `shops/shop-a.yaml` (one
  line), `test/shop-a-page.test.ts` (one case), `test/shop.test.ts` (`VALID` and a rejection case),
  plan items 2 and 7. Under (b), shop A's `price.url` changes instead. Under (a), nothing.
- **Interacts with.** Decisions 6, 13, 14 and 17. D-1 and D-2: none.

## Implementation plan

Each item is one ticket. Each ticket starts with `PRD: watch-shop-a` and closes through its PR.
Every item names what it needs first. Item 2 is the first vertical slice: shop A's price from its
page, through the transitions, to a drafted claim, against the recorded page.

- [ ] **1. Watchlist model** (decisions 3, 4, 9, 18; needs nothing). In `src/watchlist.ts`:
  - add the `purchases` list and validate it;
  - make `Claim` refer to its purchase by `(shop, order_number)`, without `purchase` or `product`;
  - reject the old embedded shape with a message naming the new one;
  - add `saveWatchlist`, `toCents`, the cents formatter and `lastClaimable`.
  - Assertion changes in `test/watchlist.test.ts`: "is empty when the file does not exist" (it
    expects `{ watches: [], claims: [] }`) and "loads watches and claims" (it reads
    `claims[0]?.purchase.order_number`).
- [ ] **2. `check` through the product page** (decisions 2, 6, 7, 8, 9, 14, 18; D-3; needs 1 and
  D-3). Inject `fetch` in `CliEnv`. Move `node-html-parser` from devDependencies to dependencies.
  Implement the page reading (price text, stock, D-3's product match), 404 as `gone`, other failures
  as `stale`, the transition table, and claim drafting. Write the watchlist once. Under D-3 (c), add
  `product_when` to `src/shop.ts`, to `shops/shop-a.yaml` and to the contract test.
  - Assertion change: `test/cli.test.ts` "says check is not implemented yet".
  - Cover the worked example's six checks (12-01 to 12-06) against the recorded page and variants of
    it, price texts that are not prices (`1.299,00`, `from € 289.00`), a price in another currency
    (`$ 289.00`), a missing `#price`, and the untrusted-content test.
- [ ] **3. `bought`** (decision 5; D-2; needs 1 and D-2). Parse and validate the arguments, refuse a
  duplicate order number, create the watch, and print the last claimable date.
- [ ] **4. `report`** (decisions 1, 3; needs 1). Show the 3-day claims list (`REPORT_DAYS = 3`, today
  included), stale watches with their last good check, and the unclaimed-purchase count. Tests cover
  the boundaries: claimable until today, today + 2 (both listed), and today + 3 (not listed).
  Claims past their window are not part of this item; see item 10.
- [ ] **5. Split `send` and the kill switch** (decisions 19, 21; needs nothing). Add
  `send alerts [--confirm]` and `send claim <shop> <order-number> [--confirm]`. Bare `send` and
  unknown arguments print usage and send nothing. Add the `dry_run` helper to `src/shop.ts`, and make
  a confirmed send for a `dry_run: true` shop print why it sent nothing. Each confirmed path still
  says that nothing was sent until items 6 and 8 land.
  - Assertion changes in `test/cli.test.ts`: the three `send` cases.
- [ ] **6. The alert email** (decisions 10, 21; needs 1 and 5; end to end after 2). Add the
  `nodemailer` dependency behind an injected transport, fix the SMTP env var names and record them in
  decision 10. A dry run prints the email with the recipient as `$PRICE_WATCH_ALERT_TO`. A confirmed
  send leaves out shops with `dry_run: true`, and `dropped` becomes `alerted` only after the
  transport accepts the message.
- [ ] **7. `send claim`, up to the dry run** (decisions 12, 17, 18, 21; D-3; needs 1, 2 and 5). Find
  the claim, refuse a closed window or a non-drafted claim, check again with item 2's page reading,
  refuse when the price is not below paid or the product is out of stock, fill the templates with
  buyer placeholders, and print.
- [ ] **8. Playwright submit** (decisions 11, 12, 15, 20; needs 7). Add the `playwright` dependency
  behind an injected form driver; setup needs `npx playwright install chromium`. Add
  `test/fixtures/buyer.json` with a made-up buyer. Read the buyer from env vars at send time. Open
  `price.url`. Wait for `receipt.selector` to be visible before matching (the page's hidden
  `SA-000000` would otherwise match). On no match after the click, mark the claim `sent` with no
  reference and a warning; on a failure before the click, leave it `drafted`. The human tries it
  against `npm run site` with `dry_run` still true for shop A, then with a local, uncommitted
  `dry_run: false` against the demo only.
- [ ] **9. Flip shop A to `dry_run: false`** (decision 21; human only, separately approved; needs 6
  and 8 tried by the human against the demo). This turns on both alerts and claims for shop A.
- [ ] **10. Drafted claims past their window** (D-1; needs D-1, and 4 under (b) or 2 under (a) and
  (c)). Implement the answer. Under (b) this is a report section; under (a) or (c) it is a `check`
  write, plus a rewrite of decision 22. The test asserts the line from D-1's worked example for
  2026-12-05.
- [ ] **11. User docs** (decision 1; `documenter`; needs 1 to 10). Document the commands, the env
  vars (names only), who runs a send, and the dry-run and kill-switch behaviour in `README.md`.
