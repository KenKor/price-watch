# price-watch

price-watch keeps an eye on product prices at shops for you. It does two jobs:

- **Alerts.** You give a product a target price. When a check finds it below that target,
  price-watch adds it to one email that lists every product below its target.
- **Price-protection claims.** Some shops refund the difference when something you bought gets
  cheaper within a set number of days. price-watch records your purchases, notices when the price
  drops below what you paid inside that window, drafts the claim, and submits it on the shop's web
  form once you confirm.

Nothing goes out unless you confirm it. Every send is a dry run until you pass `--confirm` and
create a one-time approval file. A per-shop switch can also hold back every send for a shop. The
shops are invented: shop A is a demo shop that runs on your own machine.

## Setup

- Node 22.18 or later. There is no build step: `bin/price-watch.js` runs the TypeScript directly.
- `npm install`.
- `npx playwright install chromium`. Only a confirmed `send claim` needs it, because it fills in the
  shop's form in a headless browser.
- `npm run site` serves shop A's product page on `http://localhost:8080/`. `check` and `send claim`
  read the page there, so keep it running while you use shop A.

Run every command from the repository root as `npx price-watch <command>`. price-watch looks for
its files relative to the directory you run it from:

| Path | What it is |
|---|---|
| `watchlist.json` | Your watches, purchases and claims. A missing file means an empty watchlist. Git ignores it. |
| `shops/*.yaml` | One shop file per shop. |
| `.price-watch/confirmed` | The approval file for one confirmed send (see [Sending](#sending)). Git ignores it. |

## Terms

- **Watch**: your interest in one product at one shop, with a target price.
- **Drop below target**: a check finds a price strictly below the target. A price equal to the
  target does not count.
- **Purchase**: something you bought. It records the shop, product, date, price paid and the shop's
  order number.
- **Price-protection window**: from the purchase date up to and including the purchase date plus the
  shop's `claim.window_days`. If that last day falls on a Saturday or Sunday, it moves to the
  following Monday.
- **Price-protection drop**: a check inside a purchase's window finds a price strictly below the
  price paid. This does not depend on the target.
- **Claim**: a request to the shop for price protection on one purchase. Each purchase has at most
  one claim.
- **Dry run**: shows what would be sent, and sends nothing.
- **Kill switch**: `dry_run: true` in a shop file. Every send for that shop is a dry run, even a
  confirmed one.

[GLOSSARY.md](GLOSSARY.md) has the full vocabulary.

## How you use it

1. When you buy something, record it with `bought`. If the product has no watch yet, `bought`
   creates one.
2. Run `check` by hand or from your own cron. It checks every watch that is due, updates its state,
   and drafts a claim when a purchase has a price-protection drop.
3. Run `report` to see claims whose window is closing or has closed, and watches that could not be
   checked.
4. Run `send alerts` and `send claim` yourself, first as a dry run, then confirmed.
5. Record what the shop did with a claim by editing `watchlist.json` (see
   [Editing the watchlist by hand](#editing-the-watchlist-by-hand)).

## Worked example

Shop A gives 14 days of price protection. You buy its 27-inch monitor, A-MON27, on 2026-11-25 for
329.00, order A-1000001, and you want to hear when it drops below 299.00:

```
$ npx price-watch bought shop-a A-MON27 --paid 329.00 --order A-1000001 --date 2026-11-25 --target 299
purchase A-1000001 recorded; claimable until 2026-12-09
watch created with target 299.00
```

Then you run `check` once a day. Here is what it prints as shop A's page changes:

```
2026-12-01: checked 1:
  shop-a  A-MON27  watching  329.00

2026-12-02: checked 1:
  shop-a  A-MON27  watching  319.00
    claim drafted for order A-1000001

2026-12-03: checked 1:
  shop-a  A-MON27  dropped  289.00

2026-12-04: checked 1:
  shop-a  A-MON27  stale  HTTP 503

2026-12-05: checked 1:
  shop-a  A-MON27  watching  309.00

2026-12-06: checked 1:
  shop-a  A-MON27  watching  279.00 (out of stock)
```

- On 12-02, 319.00 is below the 329.00 you paid, so `check` drafts a claim. 319.00 is not below the
  target of 299.00, so the watch stays `watching`.
- On 12-03, 289.00 is below the target, so the watch becomes `dropped`. No second claim is drafted,
  because a purchase gets one claim.
- On 12-04 the page answered HTTP 503. The watch is `stale`, and its last price and last good check
  stay as they were.
- On 12-06 the product is out of stock. The price is recorded and nothing else happens.

On 12-03, a dry run of the alert shows the email:

```
$ npx price-watch send alerts
To: $PRICE_WATCH_ALERT_TO
Subject: price-watch: 1 price below target

Shop A  A-MON27  289.00 (target 299.00)

Dry run: nothing was sent. A real send needs --confirm.
```

On 12-05, a dry run of the claim checks the price again and shows the form as it would be filled.
Your name and email stay placeholders:

```
$ npx price-watch send claim shop-a A-1000001
shop-a order A-1000001: the claim form form#claim-form on http://localhost:8080/, as it would be filled:
  order_number: "A-1000001"
  full_name: "{{ buyer.full_name }}"
  email: "{{ buyer.email }}"
  paid_price: "329.00"
  current_price: "309.00"
  confirm_purchase: true
  then click button#submit_claim
Dry run: nothing was sent. A real send needs --confirm.
```

On 12-07 the claim is still drafted and its window closes on 12-09:

```
$ npx price-watch report
2026-12-07 report
Claims closing within 3 days:
  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09
Window closed, not sent:
  none
Stale watches:
  none
Purchases in their window without a claim: 0
```

On 12-10, `send claim shop-a A-1000001` refuses:
`shop-a order A-1000001: window closed on 2026-12-09; nothing was sent.`

## Commands

Running price-watch with no command, or with an unknown one, prints the usage and exits 2:

```
usage: price-watch <due | check | bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>] | report [--json] | send alerts [--confirm] | send claim <shop> <order-number> [--confirm]>
```

Exit codes: `0` for success, a dry run, or nothing to do. `1` when a command refuses or fails. `2`
when the arguments are malformed, in which case the usage is printed.

Dates are your local calendar date. A broken `watchlist.json` or shop file stops every command with
a message naming the file and the problem.

### `due`

```
npx price-watch due
```

Lists the watches that are due for a check, and changes nothing. A watch is due if it has never been
checked, or if its last good check was at least the shop's `check_every` days ago. A `gone` watch is
never due. A `stale` watch stays due, so the next `check` tries again.

```
2026-12-03: 1 due for a price check:
  shop-a  A-MON27  target 299  (never checked)
```

Other lines read `(last checked 2026-12-02)`. With nothing due, it prints `2026-12-03: nothing is due.`

### `check`

```
npx price-watch check
```

Checks every due watch on its shop's product page, updates the watch states, drafts claims, and
writes `watchlist.json` once at the end. It never sends anything. It prints one line per watch with
the new state and the price, or the reason it could not read one. Each drafted claim gets an extra
line, `claim drafted for order <n>`. See the [worked example](#worked-example) for the output.

From each page, price-watch reads only three things: the price element, whether the in-stock
element exists, and whether the page names the watched product. It makes one request per page URL,
so every shop A watch shares one request.

**Watch states:**

| State | Meaning |
|---|---|
| `watching` | Normal. |
| `dropped` | Below target and in stock, and no alert has gone out yet. The next `send alerts` includes it. |
| `alerted` | A confirmed alert has gone out. It stays `alerted` while the price stays below target, so you get no second email. Once the price is at or above target again, it goes back to `watching` and can alert again. |
| `stale` | The last check could not read a price. The last price and last good check date are kept. |
| `gone` | The product's own page returned 404. It is never checked again. |

**What a check does:**

- **In stock, below target:** the watch becomes `dropped`. If it is already `alerted`, it stays
  `alerted`.
- **In stock, at or above target:** the watch becomes `watching`.
- **Out of stock, with a readable price:** the price is recorded and nothing fires. The watch
  becomes `watching`, except an `alerted` watch still below target stays `alerted`. No claim is
  drafted.
- **No readable price:** the watch becomes `stale` and nothing is recorded. A 404 can make it `gone`
  instead: see **404s and shared pages** below.

An `alerted` watch that goes `stale` and then reads a price below target again becomes `dropped`,
so it alerts again. That is the decided behaviour, and it is under review.

A claim is drafted when every one of these holds for a purchase of the same shop and product:

- the reading is in stock
- today is inside the purchase's window
- the purchase has no claim in any state
- the price is strictly below the price paid

**Reasons a watch goes `stale`.** The output shows one of these fixed reasons, and never quotes
text from the page:

| Reason | Cause |
|---|---|
| `HTTP <status>` | Any status outside 200 to 299, such as `HTTP 503`. |
| `the request failed` | A network error, or no answer within 30 seconds. |
| `page is not for <product>` | The page does not match the shop file's `product_when` for this product. |
| `no element matches <selector>` | The price element is missing, such as `no element matches #amount`. |
| `price text is not a price` | The price text has a thousands separator, a decimal comma, extra words such as `from`, a range, or two prices. |
| `price is not in <currency>` | Another currency, such as `price is not in EUR`. |
| `product cannot contain " or \` | The product name in the watchlist contains `"` or `\`. |

A price reads when it is the currency code or symbol plus an amount, in either order, with or
without a space. For example `€ 289.00`, `€289`, `EUR 289.00` and `289.00 €` all read. The amount
may have one or two decimals.

**404s and shared pages.** A 404 makes a watch `gone` only when the shop's `price.url` contains
`{{ product }}`, which means each product has its own page. Shop A has one fixed URL shared by every
product. On a shop like that, a 404 makes every watch `stale` instead, so a single outage cannot
retire all of them. A product that has left shop A's page shows `stale` with
`page is not for <product>` on every run, until you retire it by hand (see
[Editing the watchlist by hand](#editing-the-watchlist-by-hand)).

### `bought`

```
npx price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]
```

Records a purchase and writes `watchlist.json`.

| Argument | Meaning |
|---|---|
| `<shop>` | The shop file's `name`, such as `shop-a`. |
| `<product>` | The product as the shop names it, such as `A-MON27`. It may not contain `"` or `\`. |
| `--paid <price>` | Required. The price paid: digits with up to two decimals, such as `329` or `329.00`. |
| `--order <n>` | Required. The shop's order number. It must be unique for the shop. |
| `--date YYYY-MM-DD` | The purchase date. If you leave it out, today is used. |
| `--target <price>` | The target for a watch that `bought` creates. If you leave it out, the target is the price paid. |

It prints the last claimable date. If no watch exists for the shop and product, it creates one:

```
purchase A-1000001 recorded; claimable until 2026-12-09
watch created with target 329.00 (the price paid; no --target given)
```

With `--target 279.00`, the second line is `watch created with target 279.00`.

`bought` never creates a second watch and never changes an existing watch's target. The purchase is
recorded in each of these cases:

- If you pass a `--target` that differs from the existing watch's target, it prints
  `watch for A-MON27 exists with target 299.00; --target 279.00 not applied`. To change the target,
  edit `watchlist.json`.
- If the existing watch is `gone`, it prints
  `watch for A-MON27 is gone; this purchase will not be checked for price protection`. The watch
  stays `gone`.

Refusals start with `bought: ` and end with `; nothing was recorded.` They exit 1:

- `no shop file for "<shop>" in shops/`
- `refusing product "<product>": a product cannot contain " or \`
- `a purchase with <shop> order number <n> already exists`
- `--paid must be a price, such as 329.00, got "<text>"`. The same message appears for `--target`.
- `--date must be a calendar date, YYYY-MM-DD, got "<text>"`

Malformed arguments are refused the same way. They also print
`usage: price-watch bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]`
and exit 2. The reasons are `unknown flag <flag>`, `<flag> is given twice`, `<flag> needs a value`,
`needs <shop> <product>, got <n> of them`, `<shop> is empty`, `<product> is empty`,
`--order is required` and `--paid is required`.

### `report`

```
npx price-watch report [--json]
```

Shows what needs your attention. It only reads files, and never writes or sends anything. With
`--json` it prints the same report as JSON, for a script or another tool to read (see
[The report as JSON](#the-report-as-json)).

| Section | Lists |
|---|---|
| `Claims closing within 3 days:` | Drafted claims whose last claimable date is today, tomorrow or the day after. |
| `Window closed, not sent:` | Drafted claims whose window has closed. A claim stays here on every run until you set its state by hand. |
| `Stale watches:` | Each stale watch with `last good check <date>`, or `never checked`. |
| `Purchases in their window without a claim: <n>` | A count of purchases whose window is open today and that have no claim in any state. |

An empty section prints `none`. Here is a claim whose window closed on 2026-12-04, as the report
shows it on 2026-12-05:

```
2026-12-05 report
Claims closing within 3 days:
  none
Window closed, not sent:
  shop-a  A-MON27  order A-1000002  drafted 2026-12-02  claimable until 2026-12-04
Stale watches:
  none
Purchases in their window without a claim: 0
```

#### The report as JSON

`report --json` prints one JSON array on a single line. It holds one entry per line of the text
report, in the same order:

| Field | Value |
|---|---|
| `line` | The text of that report line, exactly as the text report prints it, leading spaces included. |
| `shop` | The shop's `name`, such as `"shop-a"`, on a claim line or a stale watch line. `null` on the date line, a section heading, a `none` line and the count line. |

Joining every `line` with a newline gives the text report. The same report on 2026-12-05 as above:

```
$ npx price-watch report --json
[{"shop":null,"line":"2026-12-05 report"},{"shop":null,"line":"Claims closing within 3 days:"},{"shop":null,"line":"  none"},{"shop":null,"line":"Window closed, not sent:"},{"shop":"shop-a","line":"  shop-a  A-MON27  order A-1000002  drafted 2026-12-02  claimable until 2026-12-04"},{"shop":null,"line":"Stale watches:"},{"shop":null,"line":"  none"},{"shop":null,"line":"Purchases in their window without a claim: 0"}]
```

The exit codes are the same as without `--json`. An error, such as a broken watchlist or a purchase
whose shop has no shop file, is printed as the usual plain-text message, not as JSON, and exits 1.

#### Argument errors for `report`

`report` takes no option other than `--json`. Anything else, such as a mistyped `--jsno`, `json`
without the dashes, or an extra option next to `--json`, prints no report. It prints the reason and
the usage, then exits 2:

```
$ npx price-watch report --jsno
report takes only --json; refusing --jsno.
usage: price-watch report [--json]
```

### `send alerts`

```
npx price-watch send alerts [--confirm]
```

Builds one email that lists every `dropped` watch. Each line shows the shop's display name, the
product, the price from the last check, and the target:

```
Shop A  A-MON27  289.00 (target 299.00)
```

- **Nothing dropped:** prints `no alerts pending` and exits 0, with or without `--confirm`.
- **Dry run (no `--confirm`):** prints the email and
  `Dry run: nothing was sent. A real send needs --confirm.`, and changes nothing. The recipient is
  always shown as `$PRICE_WATCH_ALERT_TO`, never as the address.
- **Confirmed:** sends one message over SMTP, leaving out the watches of every shop whose kill switch
  is on. Only after the SMTP server accepts the message do the sent watches become `alerted`. It
  then prints the email and `Sent: 1 watch alerted.` or `Sent: 2 watches alerted.`, and so on.
- **Confirmed, with some or all shops held by the kill switch:** for each held shop it prints
  `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.`, then
  `Not sent (dry run), still dropped:` and the held lines. Those watches stay `dropped`.

Any send, dry run or confirmed, refuses with exit 1 and keeps your approval file when a `dropped`
watch names a shop with no shop file, or has no `last_price`:

- `watchlist.json: a watch names shop "<shop>", which has no shop file in shops/; nothing was sent.`
- `watchlist.json: the dropped watch <shop> <product> has no last_price; nothing was sent.` This
  happens when a hand edit left out the price.

A confirmed send also refuses with these messages, and keeps your approval file:

- `no confirmation marker: create .price-watch/confirmed to approve this one send`
- A missing or invalid SMTP setting, followed by `; nothing was sent.`:
  - `PRICE_WATCH_SMTP_HOST is not set`
  - `PRICE_WATCH_ALERT_TO is not set`
  - `PRICE_WATCH_SMTP_HOST and PRICE_WATCH_ALERT_TO are not set`
  - `PRICE_WATCH_SMTP_PORT must be a port number from 1 to 65535`
  - `PRICE_WATCH_SMTP_USER and PRICE_WATCH_SMTP_PASS must be set together`
  - `PRICE_WATCH_ALERT_TO must be one bare address, ...`. The same message appears for
    `PRICE_WATCH_ALERT_FROM`.

The SMTP settings are checked before the approval file. If both are missing, you see the settings
message first.

If the server fails or rejects the message, it prints `alert email not sent: <reason>` and
`No watch changed. A retry needs a new marker, .price-watch/confirmed.` It then exits 1. Your SMTP
login, password and both addresses are replaced by their variable names in that reason.

### `send claim`

```
npx price-watch send claim <shop> <order-number> [--confirm]
```

Works on exactly one claim. Before it does anything else, it checks:

1. The claim exists and is `drafted`. Otherwise it refuses with `no claim to send`, or with the
   claim's state, such as `already sent on 2026-12-05` or `already refunded, sent on 2026-12-05`.
2. The window is still open. Otherwise it refuses with `window closed on <date>`.
3. The price, read again on the product page with the same rules as `check`. It refuses when the
   page cannot be read, with the reasons in the [`check` table](#check). It also refuses with
   `<product> is out of stock`, or with `price 329.00 is not below paid 329.00` when the price is no
   longer below what you paid. This re-check fills `current_price` in the form and does not change
   the watch.
4. The shop file's form templates. It refuses an unknown or malformed `{{ ... }}`.

Each refusal reads `<shop> order <n>: <reason>; nothing was sent.` and exits 1. The claim stays
`drafted`. A shop with no shop file is refused before any of these, with
`shop "<shop>" has no shop file in shops/; nothing was sent.`

- **Dry run (no `--confirm`):** prints the form as it would be filled, with
  `{{ buyer.full_name }}` and `{{ buyer.email }}` as placeholders. It then prints
  `Dry run: nothing was sent. A real send needs --confirm.` A dry run still reads the shop's page.
- **Confirmed, on a shop whose kill switch is on:** prints the same form, then
  `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.` It exits 0.
- **Confirmed:** reads `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`. If either is unset,
  it refuses with, for example,
  `shop-a order A-1000001: PRICE_WATCH_BUYER_NAME is not set, so the claim cannot name the buyer; nothing was sent.`
  Otherwise it opens the product page in a headless browser, fills in the form and clicks submit. It
  waits up to 30 seconds for the shop's receipt to become visible, then reads the reference from it:

  ```
  shop-a order A-1000001: submitted; the claim is marked sent on 2026-12-05. Waiting for the shop's receipt at #thanks.
  shop-a order A-1000001: the shop's reference is SA-123456.
  ```

  The claim is written as `sent` as soon as submit is clicked, so stopping price-watch while it waits
  can never lead to the claim being sent twice. The reference is added once the receipt shows it.

What can go wrong on a confirmed send:

- **No reference after the click.** The claim stays `sent`, with no reference, and the command exits
  1 with:

  ```
  WARNING: shop-a order A-1000001 was submitted, but no reference matching SA-[0-9]{6} could be read at #thanks.
  WARNING: the claim is marked sent on 2026-12-05 without a reference, so it is not sent twice.
  WARNING: check with the shop by hand that it has the claim.
  ```

- **A failure before the click.** The claim stays `drafted`, and it prints, for example,
  `shop-a order A-1000001: could not open http://localhost:8080/: <error>; the claim was not submitted and stays drafted.`
  followed by `The confirmation is used up: create .price-watch/confirmed again to retry.`

Your name and email are never written to `watchlist.json` or printed. If a browser error quotes
them, the output shows the placeholders instead.

### Argument errors for `send`

A bare `send`, an unknown sub-command, an extra argument or an unknown flag sends nothing. A
mistyped `--confirm` is refused, not treated as a dry run. Each prints a reason ending in
`Nothing was sent.` and the usage, then exits 2:

```
send alerts takes only --confirm; refusing --confrim. Nothing was sent.
usage: price-watch send alerts [--confirm]
       price-watch send claim <shop> <order-number> [--confirm]
```

The other reasons are `send needs alerts or claim.`, `send has no sub-command "<name>".`,
`send alerts takes no arguments; refusing <args>.` and
`send claim needs a shop and an order number.`

## Sending

### Who runs a send

You do, from your own terminal. That includes dry runs.

This repository ships a Claude Code hook (`.claude/hooks/deny-outward-send.sh`). It blocks any agent
command line that contains `price-watch send` unless it has both `--confirm` and the approval file,
so an agent is blocked from running even a dry run. It matches command lines, so it is a tripwire,
not a wall; price-watch's own check of the approval file is the gate. It also blocks an agent from creating or removing the
approval file. An agent that wants you to see a dry run asks you to run it.

### What a confirmed send needs

A confirmed send needs two things:

1. `--confirm` on the command.
2. The approval file `.price-watch/confirmed` in the directory you run price-watch from. You create
   it yourself, before each confirmed send:

   ```
   mkdir -p .price-watch && touch .price-watch/confirmed
   ```

price-watch itself checks for the file, however it is started. Without the file, a confirmed send
refuses with `no confirmation marker: create .price-watch/confirmed to approve this one send`, and
exits 1. This happens even for a shop whose kill switch is on.

**The file approves one send.** price-watch deletes it at the moment it actually sends: just before
the email goes to the SMTP server, or just before the browser opens the claim form. After that you
need a new file, even if the send failed.

The file stays in place when price-watch does not get that far:

- a dry run
- a refusal, such as a closed window, a price no longer below what you paid, or a missing variable
- a confirmed send that the kill switch holds back completely

A file that stays in place still approves your next confirmed send. Delete it if you decide not to
send.

Because each confirmed send uses up the file, a confirmed send is not meant to run unattended, for
example from cron.

### The kill switch

`dry_run` in a shop file is that shop's kill switch:

- `dry_run: true`: every send for the shop is a dry run, even with `--confirm` and the approval file.
  The output says why: `shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.` When every
  shop in the send is held, the approval file is kept, no SMTP or buyer variables are read, and the
  command exits 0. A `send alerts` that also includes a shop whose kill switch is off sends for that
  shop and uses up the file.
- `dry_run: false`, or no `dry_run` line at all: the kill switch is off.

One setting covers both alerts and claims for the shop. In `send alerts`, the kill switch acts per
shop: held shops are listed as not sent, and the other shops' watches are emailed.

Shop A's file has `dry_run: true`. Switching it to `false` is a separate step that you take yourself
once you have tried the sends against the demo shop. That step turns on both alerts and claims for
shop A.

The kill switch is checked after the approval file. A `--confirm` without the file is refused, even
on a `dry_run: true` shop.

## Environment variables

Only a confirmed send reads these, and only when the kill switch lets the send through. Dry runs
never need them. An empty value counts as unset.

**Alert email** (`send alerts --confirm`):

| Variable | Required | Meaning |
|---|---|---|
| `PRICE_WATCH_SMTP_HOST` | yes | The SMTP server. |
| `PRICE_WATCH_SMTP_PORT` | no | The SMTP port. When unset, 587 with STARTTLS. 465 means TLS from the start. |
| `PRICE_WATCH_SMTP_USER` | with `_PASS` | The SMTP login. When set, the login is only sent over TLS. |
| `PRICE_WATCH_SMTP_PASS` | with `_USER` | The SMTP password. |
| `PRICE_WATCH_ALERT_TO` | yes | The recipient: one bare address, with no display name and no list. |
| `PRICE_WATCH_ALERT_FROM` | no | The sender: one bare address. When unset, the recipient is used. |

**Buyer** (`send claim --confirm`):

| Variable | Meaning |
|---|---|
| `PRICE_WATCH_BUYER_NAME` | Your name as the claim form should show it. |
| `PRICE_WATCH_BUYER_EMAIL` | Your email address for the claim form. |

The buyer variables are read only at send time. They are never written to disk.

## Editing the watchlist by hand

`watchlist.json` is yours to edit. Some changes are only possible by hand:

- **Claim outcomes.** When the shop answers a claim, set the claim's `state` to `refunded`, `refused`
  or `expired`. `expired` also takes a claim off the report's `Window closed, not sent:` list. No
  command sets these states.
- **Retiring a product that left a shared page.** On shop A, a product that is no longer on the page
  stays `stale` forever. Set its watch's `state` to `gone` to stop checking it.
- **Changing a target.** Edit the watch's `target_price`. `bought` never changes an existing target.

The file has three lists:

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

| Entry | Fields |
|---|---|
| watch | `shop`, `product`, `target_price`, `state` (`watching`, `dropped`, `alerted`, `stale`, `gone`), `added`, and optionally `last_checked` and `last_price` |
| purchase | `shop`, `product`, `date`, `paid_price`, `order_number` |
| claim | `shop`, `order_number`, `state` (`drafted`, `sent`, `refunded`, `refused`, `expired`), and optionally `drafted`, `sent` and `reference` |

Rules the loader enforces. A file that breaks one stops every command with a message naming the
entry:

- Dates are `YYYY-MM-DD`. Prices are numbers, 0 or more.
- There are no other fields. The loader refuses an unknown field, and it never stores your name or
  email.
- A shop and order number pair appears at most once among purchases.
- Every claim names an existing purchase by `shop` and `order_number`, and a purchase has at most
  one claim. A claim that carries the old embedded `purchase`, or a `product`, `paid_price` or
  `date`, is refused with a message explaining the new shape.

If you add a purchase by hand, add a watch for the same shop and product too. `check` only looks for
price-protection drops on watches that are due, so a purchase without a watch is never checked.

price-watch rewrites the whole file when `check`, `bought` or a confirmed send saves it, so your own
formatting is not kept.

## Shop files

Each `shops/<name>.yaml` describes one shop. [shops/shop-a.yaml](shops/shop-a.yaml) is the example.

| Key | Meaning |
|---|---|
| `name` | The shop's name in commands and in the watchlist, such as `shop-a`. |
| `display_name` | The name used in the alert email, such as `Shop A`. |
| `currency` | The currency the price must be in, such as `EUR`. |
| `price.source` | `product-page`, the only source. |
| `price.url` | The product page. `{{ product }}` in it is replaced with the product. |
| `price.selector` | The element that holds the price. |
| `price.in_stock_when` | Optional. An element that exists only when the product is in stock. Without it, the product always counts as in stock. |
| `price.product_when` | A selector that must match for the page to count as this product's page, with `{{ product }}` inside double quotes. It is required when `price.url` has no `{{ product }}`. |
| `check_every` | How often a watch is due, such as `1-day` or `7-days`. |
| `claim.window_days` | The price-protection window in days, a positive whole number. |
| `claim.channel` | `web-form`, the only channel. |
| `claim.form.selector`, `claim.form.fields`, `claim.form.submit` | The claim form, its fields by `name`, and its submit button. A field value of `true` ticks a checkbox and `false` clears it. |
| `claim.receipt.selector`, `claim.receipt.reference_pattern` | Where the shop shows its reference after submit, and a regular expression that matches it. |
| `dry_run` | The kill switch (see [The kill switch](#the-kill-switch)). |

Form field values may use these templates:

- `{{ purchase.order_number }}`
- `{{ purchase.paid_price }}`
- `{{ price.today }}`, the price from the re-check
- `{{ buyer.full_name }}`
- `{{ buyer.email }}`

Prices are filled in with two decimals, such as `329.00`.

## Not supported

- A shop without a shop file in `shops/`. Price sources other than a product page. Claim channels
  other than a web form. Alert channels other than email.
- Setting claim outcomes, or retiring a watch, by command. Both are hand edits.
- Changing an existing watch's target through `bought`.
- Confirmed sends without your approval file, or more than one confirmed send per approval file.

## More

- [GLOSSARY.md](GLOSSARY.md): the domain vocabulary.
- [docs/prds/completed/watch-shop-a.md](docs/prds/completed/watch-shop-a.md): the design and
  the reasons behind each decision.
- [LICENSE](LICENSE)
