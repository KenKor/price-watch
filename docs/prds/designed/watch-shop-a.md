# Watch shop A

**Hook:** The whole loop for shop A. `check` reads the price from shop A's JSON price API. A drop below
target leads to one batched email alert. A price-protection drop inside a purchase's window leads to a
claim draft. `bought` records purchases, a local `report` shows what needs attention, and `send alerts` /
`send claim` are dry runs until confirmed, with claims submitted by Playwright. Nothing in `src/` is
specific to shop A.

**Issue:** #2

**Status:** designed. Decisions 1 to 22 were settled with the user in the grilling session. D-1 and D-2
are open (see [Decisions](#decisions)). The API response shape is a placeholder until plan item 1
confirms it.

## Purpose and background

The intake asks price-watch to watch shop A's 27-inch monitor and alert below a target price. It also
asks for a draft of a price-protection claim when the price drops within the shop's window after a
purchase, which waits for a confirmed send. This PRD turns that into a design. It covers every step
from checking the price to sending the claim, so the price-protection window means something from day
one.

What exists today (verified at `74676b8`):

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
- **Shop A's file** (`shops/shop-a.yaml`): `price.source: product-page`, `price.url:
  http://localhost:8080/`, `selector: "#price"`, `in_stock_when: "#stock"`, `window_days: 14`,
  `currency: EUR`, `dry_run: true`. The form fields include `"{{ purchase.order_number }}"`,
  `"{{ buyer.full_name }}"`, `"{{ buyer.email }}"`, `"{{ purchase.paid_price }}"` and
  `"{{ price.today }}"`. The receipt is `selector: "#thanks"`, `reference_pattern: "SA-[0-9]{6}"`.
  The user reports that this file is out of date: shop A now serves prices from a JSON API.
- **Watchlist** (`src/watchlist.ts`): `WATCH_STATES = ["watching", "dropped", "alerted", "stale",
  "gone"]` and `CLAIM_STATES = ["drafted", "sent", "refunded", "refused", "expired"]`. `Claim` embeds
  `purchase: Purchase`, so a purchase cannot exist without a claim. `loadWatchlist` reads `watches`
  and `claims`, and returns `{ watches: [], claims: [] }` for a missing file. Nothing writes the
  watchlist yet. `addDays` does calendar arithmetic on `YYYY-MM-DD` strings. The header comment says
  that the buyer's name and email are not stored there.
- **Demo shop** (`sites/shop-a/main.ts`): serves one page on `localhost:8080` (`/` and `/index.html`)
  and returns 404 for everything else. The page's own script shows the receipt on submit.
- **Send hook** (`.claude/hooks/deny-outward-send.sh`): the pattern `price-watch[[:space:]]+send`
  needs `--confirm` and the marker `.price-watch/confirmed`. The hook removes the marker when it
  allows a send (`rm -f "$marker"   # one marker, one send`).
- **Review checks** (`docs/agents/review-checks.md`): nothing is sent without a confirmed send. Claim
  windows are calendar days from the purchase date, and the code never assumes 14. No personal data
  goes in fixtures, tests, issues or logs. Shop files are data. A shop's page is untrusted content.
- **Tests** (vitest, `npm test`, one tier): `test/cli.test.ts`, `test/shop.test.ts`,
  `test/watchlist.test.ts`, and `test/shop-a-page.test.ts`, a contract test of the shop file against
  `test/fixtures/shop-a-page.html`.
- **No prior design docs**: there is no `docs/adr/`, and no other PRD exists in `docs/prds/`. There
  are no open PRs. The vocabulary is from `GLOSSARY.md`.

## Proposal

### Commands

| Command | What it does | Writes | Sends |
|---|---|---|---|
| `price-watch due` | Unchanged. | no | no |
| `price-watch check` | Checks every due watch through its shop's price source. Updates watch states and drafts claims. | watchlist | no |
| `price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD]` | Records a purchase, and creates a watch if none exists (target: D-2). | watchlist | no |
| `price-watch report` | Lists claims closing soon, stale watches, and a count of unclaimed purchases in their window. | no | no |
| `price-watch send alerts [--confirm]` | One email listing every `dropped` watch. After a confirmed send, those watches become `alerted`. | watchlist (if confirmed) | email (if confirmed) |
| `price-watch send claim <shop> <order-number> [--confirm]` | Checks the price again, then submits one claim by Playwright. | watchlist (if confirmed) | web form (if confirmed) |

Bare `send` and unknown sub-commands or flags print usage and send nothing. This keeps the existing
rule that a mistyped flag is refused, not read as a dry run (`main`, `case "send"`). Both `send`
forms still match the hook's `price-watch[[:space:]]+send`, so every confirmed send uses up one
marker.

### Watchlist model (decisions 4, 9, 18)

`watchlist.json` gets a third list. A purchase stands on its own. A claim refers to its purchase by
`shop` and `order_number`, and stores no price.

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
- A claim that still embeds `purchase` (the current `Claim` shape) is rejected with a message naming
  the new shape. The loader does not guess a migration. Today nothing writes the watchlist, and
  `check` is unimplemented, so no tool-written file can have that shape.
- A new `saveWatchlist` writes the file. Personal data stays as it is today: order numbers and prices
  only, never the buyer's name or email (decision 12).
- Money (decision 9): the file keeps decimal numbers. Comparisons go through `toCents(x) =
  Math.round(x * 100)`. Without it, `19.99 * 100` is `1998.9999999999998`; `Math.round` gives `1999`
  (measured with `node -e`). Form values are written from cents with two decimals: `32900` becomes
  `"329.00"`.
- The last claimable date (decision 3) is `addDays(purchase.date, shop.claim.window_days)`. The
  window is open while `today <= lastClaimable`, with `today` from `localDate`. For shop A,
  `addDays("2026-11-25", 14)` is `2026-12-09` (measured).

### Shop file (decisions 13, 14, 15, 21; nothing changes until plan item 2)

`src/shop.ts` gains a second price source. `product-page` stays supported. Shop A moves to `api`:

```yaml
price:
  source: api
  url: "https://api.shop-a.example/v1/products/{{ product }}"
  base_url_env: PRICE_WATCH_SHOP_A_BASE_URL   # optional; the demo points it at localhost:8080
  api_key_env: PRICE_WATCH_SHOP_A_API_KEY     # names the env var; the key is never in this file
  api_key_header: X-Api-Key                   # PLACEHOLDER: plan item 1 confirms the header
  price_path: price                           # PLACEHOLDER shape: plan item 1 confirms
  currency_path: currency                     # PLACEHOLDER shape: plan item 1 confirms
  # stock_path: optional; shop A has none, so stock is not tracked for shop A
claim:
  form:
    url: http://localhost:8080/               # the product page where the claim form lives
    ...
dry_run: true
```

- The `api` source requires `url`, `api_key_env`, `api_key_header`, `price_path` and
  `currency_path`. `stock_path` and `base_url_env` are optional. Paths are dot-separated field names.
  `product-page` keeps its current fields, so `selector` becomes required only for that source.
- `claim.form.url` is required. With `price.url` pointing at the API, Playwright needs the page where
  the form lives. For shop A it takes the value that `price.url` has today, `http://localhost:8080/`.
- The env var names live in the shop file, so `src/` names no shop (decision 1). `base_url_env`
  replaces the scheme and host of `price.url` when that variable is set.
- `dry_run: true` is a per-shop kill switch (decision 21). A send for that shop is a dry run even with
  `--confirm`. The output says why: `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.`

### Check (decisions 2, 6, 7, 8)

`check` loads the watchlist and shop files, takes `dueWatches(...)` exactly as `due` does, and checks
each due watch through an injected `fetch` (added to `CliEnv`; tests never use the network). For the
`api` source:

1. Request `price.url` with `{{ product }}` filled in and the key in the `api_key_header` header. If
   the key's env var is unset, the watch goes `stale` with a reason naming the variable.
2. **404** means `gone`. The product is never checked again (`dueWatches` already skips `gone`).
3. **Any other failure leaves the watch `stale`** and records no price. That covers a network error,
   a non-2xx response, a body that is not JSON, a value at `price_path` that is not a finite number of
   0 or more, and a value at `currency_path` that differs from the shop's `currency`. `last_checked`
   and `last_price` stay unchanged, so `last_checked` means the last good check, and the report shows
   it (decision 1). A stale watch stays due, so the next run tries again.
4. The response is untrusted data. Only the two configured paths are read, and both are validated.
   Nothing else in the body is read, logged or echoed. Errors name the shop, the product and the
   reason (`HTTP 503`, `price is not a number`, `currency USD, expected EUR`), never the key. If plan
   item 1 finds that the key goes in a query parameter, the URL is redacted from all output as well.
5. A good price `p` records `last_price` and `last_checked = today`, then applies the transitions:

| State before | `p` < target | `p` >= target |
|---|---|---|
| `watching` | `dropped` | `watching` |
| `stale` | `dropped` | `watching` |
| `dropped` | `dropped` | `watching` |
| `alerted` | `alerted` (no second alert) | `watching` |

   A `dropped` watch whose price is back at or above target is no longer below target, so it goes
   back to `watching` before any alert goes out. A source with a stock signal that reports out of
   stock records the price and changes nothing: no state change and no claim draft. Shop A has no
   stock signal.

6. **Price-protection drops**, independent of the target and of the transition above. For every
   purchase with the same shop and product, three things must hold: the window is open
   (`purchase.date <= today <= lastClaimable`), the purchase has no claim in any state, and
   `toCents(p) < toCents(paid_price)`. When all three hold, a claim
   `{ shop, order_number, state: "drafted", drafted: today }` is appended.
7. The watchlist is written once at the end. `check` prints one line per watch: new state, price, and
   any claim drafted.

Worked example. Shop A, target 299, purchase A-1000001 on 2026-11-25 at 329.00, `window_days: 14`,
so the last claimable date is 2026-12-09:

| Date | API says | Watch | Claim |
|---|---|---|---|
| 12-01 | 329.00 | `watching` (32900 is not < 29900) | none (32900 is not < 32900) |
| 12-02 | 319.00 | `watching` | **drafted** (31900 < 32900, 12-02 <= 12-09) |
| 12-03 | 289.00 | **`dropped`** (28900 < 29900) | unchanged: one claim per purchase |
| 12-03 | `send alerts --confirm` | **`alerted`** | |
| 12-04 | HTTP 503 | **`stale`**, `last_checked` stays 12-03 | |
| 12-05 | 309.00 | `watching` (stale, then 30900 is not < 29900) | |
| 12-05 | `send claim shop-a A-1000001 --confirm` | | checks again: 309.00 < 329.00, fills `current_price` `"309.00"`, **`sent`** |

If the user ran `send claim` on 12-10 instead, it would refuse: `window closed on 2026-12-09`.

### Bought (decision 5; target blocked by D-2)

`price-watch bought shop-a A-MON27 --paid 329.00 --order A-1000001 --date 2026-11-25` checks that the
shop has a shop file, that the price is a price and that the date is a calendar date. If `--date` is
left out, it uses today. It refuses a duplicate `(shop, order_number)`, because a second record would
corrupt the one-claim-per-purchase link. It appends the purchase, and creates a watch for
`(shop, product)` if none exists, with a target set by D-2. It prints the last claimable date:
`purchase A-1000001 recorded; claimable until 2026-12-09`. Editing `watchlist.json` by hand gives the
same result.

### Report (decision 1; claims past their window: D-1)

`report` reads only, and sends nothing. Its 3-day horizon is a constant, `REPORT_DAYS = 3`, counted
with today included: a drafted claim is listed when `today <= lastClaimable <= addDays(today, 2)`. On
2026-12-07, with the example above still drafted:

```
2026-12-07 report
Claims closing within 3 days:
  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09
Stale watches:
  shop-a  A-MON28  last good check 2026-12-03
1 purchase in its price-protection window has no claim.
```

Empty sections print `none`. Drafted claims whose window has already closed are covered by D-1.

### Send alerts (decisions 10, 19, 21)

`send alerts` builds one email for every `dropped` watch. Each line shows the shop's display name,
the product, the price and the target, for example `Shop A  A-MON27  289.00 (target 299.00)`.

- **Dry run** (the default): it prints the email. The recipient is printed as `$PRICE_WATCH_ALERT_TO`,
  never the address, because logs carry no personal data. No state changes.
- **`--confirm`**: watches whose shop has `dry_run: true` are left out of the email. They are listed
  as dry run and stay `dropped`. The rest go in one message over SMTP via `nodemailer`. The SMTP
  settings and `PRICE_WATCH_ALERT_TO` come from environment variables (their names are fixed in plan
  item 8), and credentials are redacted from errors. Only after the transport accepts the message do
  those watches become `alerted`. If the send fails, nothing changes, and the next run tries again.
- If nothing is `dropped`, it prints `no alerts pending` and exits 0.

### Send claim (decisions 11, 12, 15, 17, 19, 20, 21)

`send claim shop-a A-1000001 [--confirm]` works on exactly one claim:

1. Find the claim by `(shop, order_number)`. If it is not `drafted`, refuse with its state and date
   (`already sent on 2026-12-05`).
2. If `today > lastClaimable`, refuse: `window closed on 2026-12-09`.
3. Check the price again through the shop's price source. If the check fails, refuse, and the claim
   stays `drafted`. If the price is no longer below `paid_price`, refuse:
   `price 329.00 is not below paid 329.00`. This check fills `{{ price.today }}`. It is used only for
   the claim and does not change the watch.
4. Fill the templates: `{{ purchase.order_number }}`, `{{ purchase.paid_price }}` (`"329.00"`),
   `{{ price.today }}` and `{{ buyer.* }}`. An unknown template refuses before the browser opens.
5. **Dry run** (no `--confirm`, or the shop has `dry_run: true`): print the form as it would be
   filled, with `{{ buyer.full_name }}` and `{{ buyer.email }}` left as placeholders. Exit 0.
6. **Confirmed**: read `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`. If either is unset,
   refuse before the browser opens. Open `claim.form.url` with Playwright, fill `claim.form.fields`
   inside `claim.form.selector` (`true` ticks a checkbox), and click `submit`.
7. Wait until `receipt.selector` is **visible**, then match `reference_pattern` against its text.
   Visibility matters: the demo page already contains `<strong id="reference">SA-000000</strong>`
   inside `#thanks`, hidden by `#thanks { display: none; ... }` until the page's submit handler shows
   it (`sites/shop-a/index.html`). `SA-000000` matches `SA-[0-9]{6}`, so reading the element without
   waiting would record a false reference.
8. On a match, set `state: "sent"`, `sent: today`, `reference`. If submit was clicked but no reference
   matched, set `state: "sent"`, `sent: today`, with no reference, and print a loud warning to check
   with the shop by hand. A failure before the click leaves the claim `drafted`. The watchlist is
   written right after the click's outcome is known.

The receipt page is untrusted content: only the text at `receipt.selector` is read, and only the
match is stored.

### Testing

All tests stay in the one vitest tier. They inject `fetch` and `today`, an SMTP transport and a form
driver behind a small interface, so no test uses the network, a mail server or a browser. A new
`test/fixtures/buyer.json` holds a made-up buyer. `review-checks.md` already points at "the made-up
buyer in `test/fixtures/`", but no such file exists today: `test/fixtures/` holds only
`shop-a-page.html`. The Playwright path is exercised by hand against `npm run site`. Tests whose
assertions change are named in the plan item that changes them.

## Decisions

Decisions 1 to 22 were settled with the user in the grilling session. D-1 and D-2 are open, and the
walk order is **D-2, then D-1**. D-2 changes the command syntax of an early plan item (5). D-1 only
affects the last item (12) and does not depend on D-2.

### 1. Scope (decided)
The whole loop for shop A: `check`, the alert, `bought`, the claim draft, `send`, and a new `report`.
`report` lists drafted claims whose window closes within 3 days (today included) with their last
claimable date, and stale watches with their last good check date. It ends with one line counting
purchases still in their window that have no claim. The 3 days is a fixed constant, and `report` is
local, not a send. Nothing in `src/` is specific to shop A. Out of scope: more shops, other claim
channels, other alert channels. *Motivation:* the user wants the price-protection window to mean
something from day one. A claim the user does not see before the window closes is lost money.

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
window, and refers to its purchase. This is a model change: `Claim` embeds `purchase: Purchase`
today, and `CLAIM_STATES` starts at `drafted`. *Motivation:* the glossary says that a purchase exists
on its own, whether or not a claim follows. Without its own record, nothing knows to look for a
price-protection drop.

### 5. `price-watch bought` (decided; the target of a created watch is D-2)
`price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD]`, where the date
defaults to today. It records a purchase and creates a watch if none exists. Hand-editing
`watchlist.json` is also fine. *Motivation:* recording a purchase should be one command. The JSON
file stays the source of truth.

### 6. Prices come from shop A's JSON API (decided; shape unverified)
The URL is `https://api.shop-a.example/v1/products/A-MON27`, and the user has a key from shop A's
developer page. **Unverified, blocking:** no sample response exists. The design uses a placeholder
shape: a JSON object with a number field `price`, `currency: "EUR"`, no stock field, and 404 for an
unknown product. Plan item 1 confirms it against a real response with the key redacted. With no stock
field, shop A's stock is not tracked, and `gone` means 404. The response is untrusted: only `price`
and `currency` are read, and both are validated. A failed request, a non-number price or a currency
mismatch leaves the watch `stale`, with no price recorded. *Motivation:* the user reports that shop A now serves prices
from this API and that the current shop file is out of date. Reading two validated fields keeps
the untrusted surface small.

### 7. Watch states (decided)
`watching` (normal), `dropped` (below target, not yet alerted), `alerted` (a confirmed alert went
out), `stale` (the last check could not read a price; it returns to `watching` on the next good
check), `gone` (404). An `alerted` watch that rises back above target returns to `watching`, so it
can alert again. Out-of-stock behaviour applies only to sources with a stock signal: the price is
recorded, and nothing fires. *Motivation:* these are the states `WATCH_STATES` already has, now given
transitions. Re-arming after a rise means each new drop below target is news. *Consequence, as
decided:* a watch alerted at 289.00 that goes `stale` and then reads 285.00 passes through `watching`
and alerts again. A stale spell between two prices below target causes a second alert.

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
target, and those watches then become `alerted`. A dry run prints the same email. *Motivation:* one
message per run, not one per product. Settings in env vars keep credentials out of the repo.

### 11. Claims sent by Playwright (decided)
This adds the `playwright` dependency. `send` fills `claim.form.fields`, clicks `submit`, reads
`receipt.selector`, and requires a match with `reference_pattern`. It then sets the claim to `sent`
with today's date and the reference. *Motivation:* shop A's only claim channel is the web form
(`channel: web-form`). The shop file already describes the form and receipt as data.

### 12. Buyer from environment variables (decided)
`PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL` are read only at send time and never written
to disk. Drafts, dry runs and logs show `{{ buyer.full_name }}` placeholders instead. Tests use a
made-up buyer in `test/fixtures/`, which plan item 9 creates, since none exists yet. *Motivation:* no
personal data in the watchlist, logs, fixtures or issues (`review-checks.md`, and the watchlist's
header comment).

### 13. New shop-file fields (decided; plan only)
A second price source, `price.source: api`, with a `url` templated as `.../v1/products/{{ product }}`,
a field path to the price, a field path to the currency, an optional stock path, and
`api_key_env: PRICE_WATCH_SHOP_A_API_KEY`. The key is never in the checked-in shop file.
`product-page` stays supported; shop A stops using it. No change happens until plan item 2.
*Motivation:* shop specifics stay in the shop file, and other shops may still use product pages.

### 14. The API key goes in a header the shop file names (decided)
The key is redacted from all errors and output. If the API turns out to use a query parameter, the
URL must be redacted from all output, and plan item 1 checks which it is. *Motivation:* a key in a
URL leaks through logs and error messages.

### 15. `claim.form.url` (decided)
This field holds the product page where the claim form still lives. *Motivation:* `price.url` now
points at the API, so Playwright needs its own URL.

### 16. Local test setup (decided)
(a) The demo server `sites/shop-a/main.ts` gains `GET /v1/products/:sku`. (b) A recorded
`test/fixtures/shop-a-api.json` uses the placeholder shape until it is confirmed. (c) A contract test,
like `test/shop-a-page.test.ts`, checks the shop file's API paths against the fixture. Tests inject a
fake `fetch` and never use the network. The base URL can be overridden for the demo with an env var
(`PRICE_WATCH_SHOP_A_BASE_URL`, named in the shop file). Decisions 13 to 16 are the plan, and every
code change goes through a ticket. *Motivation:* the user can run the whole loop locally against the
demo, and the suite stays offline.

### 17. `send` checks again (decided)
At send time it checks the price again through the API and fills `current_price` (`{{ price.today }}`)
from that check. If the price is no longer below `paid_price`, or the window has closed, it refuses
with a reason. The draft stores no price. *Motivation:* the form asks for today's price. A price
stored at draft time may be days old and wrong.

### 18. One claim per purchase (decided)
A further drop after a claim is `sent` does not create a second claim. *Motivation:* the shop pays
the difference once per purchase. A second claim for the same purchase would be a duplicate.

### 19. Separate send commands (decided)
`send alerts [--confirm]` sends every pending alert as one batch. `send claim <shop> <order-number>
[--confirm]` sends exactly one claim per approval. Today's `send` takes only `--confirm`, so this
changes it. *Motivation:* claims involve money, and the human's marker in
`.claude/hooks/deny-outward-send.sh` is one-shot, so one approval should mean one claim.

### 20. An unreadable receipt marks the claim sent (decided)
If submit was clicked but no reference matches, the claim is marked `sent` with no reference and a
loud warning to check by hand. A failure before submit leaves it `drafted`. *Motivation:* after the
click, the shop may have the claim. Marking it `sent` means it is never sent twice, and the warning
makes the missing reference visible.

### 21. Shop-file `dry_run: true` is a per-shop kill switch (decided)
When it is true, even `--confirm` is a dry run for that shop. Today `parseShop` type-checks the field,
but no code acts on it. Flipping shop A to `dry_run: false` is a separate step that the human approves
and does (plan item 11). *Motivation:* a shop can be kept dry while its form or receipt is unproven,
whatever flag is typed.

### 22. Claim outcomes set by hand (decided)
`refunded`, `refused` and `expired` are set by editing `watchlist.json`. A command for it is future
work. *Motivation:* the outcome arrives from the shop outside price-watch, and the states already
exist in `CLAIM_STATES`.

### D-1: What happens to a `drafted` claim whose price-protection window closes before it is sent?            OPEN

- **What it decides.** It decides what price-watch does with a claim that is still `drafted` the day
  after its last claimable date. Plan item 12 hangs on it, and so do the report's handling of such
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
  - 2026-12-05 `send claim shop-a A-1000002 --confirm`: refused, `window closed on 2026-12-04`, in
    every option.
  - 2026-12-05 `report`:
    - (a): nothing. The claim is `expired` and the user is never told.
    - (b): `Window closed, not sent: shop-a A-MON27 order A-1000002, claimable until 2026-12-04`. The
      line repeats on later runs until the state is edited.
    - (c): shown on the first report after the expiry, then never again.
  - A wrong implementation of (b) that tests only the 3-day list stays green, while the claim
    silently leaves the report on 12-05. The test for item 12 must assert that the 12-05 report line
    is present.
- **Impact.**
  - `src/cli.ts`, the report: options (b) and (c).
  - The `check` code path and `saveWatchlist`: options (a) and (c).
  - Possibly a new optional claim field: (c).
  - Decision 22's wording: options (a) and (c).
  - Plan item 12 only. No other PRD edits these files.
- **Interacts with.** Decisions 1, 17, 18 and 22. D-2: none.

### D-2: What target price does `bought` give a watch it creates?            OPEN

- **What it decides.** Decision 5 says that `bought` creates a watch when none exists, but a `Watch`
  needs a `target_price`. `checkWatch` calls `checkPrice(entry, "target_price", ...)`, so a watch
  without one fails to load. The syntax in decision 5 has no target flag. Plan item 5 hangs on this.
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
  check reading 319.00:
  - (a): a claim is drafted *and* the watch goes `dropped` (31900 < 32900). The next `send alerts`
    emails it.
  - (b), (c) with default 0: a claim is drafted and the watch stays `watching`.
  - (d): the purchase is refused, so neither happens.
- **Impact.** `src/cli.ts`, the `bought` argument parser and usage line, and plan item 5. Under (c) or
  (d), the wording of decision 5's syntax changes in the same commit.
- **Interacts with.** Decisions 2 and 5. D-1: none.

## Implementation plan

Each item is one ticket. Each ticket starts with `PRD: watch-shop-a` and closes through its PR.
Item 1 blocks items 2, 4 and 10, because the placeholder shape is written into them.

- [ ] **1. Confirm the API shape and auth header** (decisions 6, 14; human with the key). The
  ticket runs one real request for `A-MON27` and one for an unknown SKU, and records the redacted
  response. It confirms the price field and its type, the currency field and value, whether there is
  a stock field, the 404, and the auth header name. It also checks the key goes in a header, not a
  query parameter. Then it rewrites this PRD's placeholder text (Proposal: Shop file and Check;
  decision 6) in place. If the key turns out to be a query parameter, it adds URL redaction to
  item 4.
- [ ] **2. Shop-file schema** (decisions 13, 14, 15, 21). In `src/shop.ts`, add `api` to
  `PRICE_SOURCES`, with fields that depend on the source, plus required `claim.form.url` and a helper
  that reads `dry_run`. Switch `shops/shop-a.yaml` to `api`.
  - Add `claim.form.url` to `VALID` in `test/shop.test.ts`.
  - Assertion changes: in `test/shop.test.ts`, "rejects a price source it does not know" (it uses
    `source: api`; use an unknown name) and "loads every shop file in shops/" (it expects
    `shopA.price.selector` `"#price"`). In `test/shop-a-page.test.ts`, "finds the price" and "finds
    the in-stock marker" no longer apply to shop A's page. The form and receipt cases stay.
- [ ] **3. Watchlist model** (decisions 3, 4, 9, 18). In `src/watchlist.ts`:
  - add the `purchases` list and validate it;
  - make `Claim` refer to its purchase by `(shop, order_number)`;
  - reject the old embedded shape;
  - add `saveWatchlist`, `toCents`, the cents formatter and `lastClaimable`.
  - Assertion changes in `test/watchlist.test.ts`: "is empty when the file does not exist" (it
    expects `{ watches: [], claims: [] }`) and "loads watches and claims" (it reads
    `claims[0]?.purchase.order_number`).
- [ ] **4. `check` through the API** (decisions 2, 6, 7, 8, 9, 18; after items 1 to 3). Inject
  `fetch` in `CliEnv`. Implement the `api` source with key redaction, the transition table, `stale`
  and `gone`, and claim drafting. Write the watchlist once.
  - Assertion change: `test/cli.test.ts` "says check is not implemented yet".
  - Cover the worked example's dates 12-01 to 12-05, a currency mismatch, a non-number price, a 404,
    a missing key variable, and the key absent from every printed line.
- [ ] **5. `bought`** (decision 5). **Blocked by D-2.** Parse and validate the arguments, refuse a
  duplicate order number, create the watch, and print the last claimable date.
- [ ] **6. `report`** (decisions 1, 3). Show the 3-day claims list (`REPORT_DAYS = 3`, today
  included), stale watches with their last good check, and the unclaimed-purchase count. Tests cover
  the boundaries: claimable until today, today + 2 (both listed), and today + 3 (not listed).
  Claims past their window are not part of this item; see item 12.
- [ ] **7. Split `send`** (decision 19). Add `send alerts [--confirm]` and
  `send claim <shop> <order-number> [--confirm]`. Bare `send` and unknown arguments print usage and
  send nothing. Each confirmed path still says that nothing was sent until items 8 and 9 land.
  - Assertion changes in `test/cli.test.ts`: the three `send` cases.
- [ ] **8. The alert email** (decisions 10, 21). Add the `nodemailer` dependency behind an injected
  transport, and fix the SMTP env var names. A dry run prints the email with the recipient as
  `$PRICE_WATCH_ALERT_TO`. A confirmed send leaves out shops with `dry_run: true`, and
  `dropped` becomes `alerted` only after the transport accepts the message.
- [ ] **9a. `send claim`, up to the dry run** (decisions 12, 17, 18, 21). Find the claim, refuse a
  closed window or a non-drafted claim, check again, refuse when the price is not below paid, fill
  the templates with buyer placeholders, and print. Add `test/fixtures/buyer.json` with a made-up
  buyer.
- [ ] **9b. Playwright submit** (decisions 11, 12, 15, 20). Add the `playwright` dependency behind an
  injected form driver. Read the buyer from env vars at send time. Wait for `receipt.selector` to be
  visible before matching (the demo page's hidden `SA-000000` would otherwise match). On no match
  after the click, mark the claim `sent` with no reference and a warning; on a failure before the
  click, leave it `drafted`. Try it by hand against `npm run site`.
- [ ] **10. Demo API, fixture and contract test** (decision 16; after item 1). Add
  `GET /v1/products/:sku` to `sites/shop-a/main.ts`: it returns 404 for an unknown SKU and requires
  the configured header. Add `test/fixtures/shop-a-api.json` and an API contract test beside
  `test/shop-a-page.test.ts` that resolves `price_path` and `currency_path` against the fixture.
  Make `PRICE_WATCH_SHOP_A_BASE_URL` work end to end with `npm run site`.
- [ ] **11. Flip shop A to `dry_run: false`** (decision 21; human only, separately approved, after
  9b has been tried against the demo).
- [ ] **12. Drafted claims past their window** (D-1). **Blocked by D-1.** Implement the answer. Under
  (b) this is a report section; under (a) or (c) it is a `check` write, plus a rewrite of decision 22.
  The test asserts the line from D-1's worked example for 2026-12-05.
- [ ] **13. User docs** (decision 1; `documenter`). Document the commands, the env vars (names only)
  and the dry-run and kill-switch behaviour in `README.md`.
