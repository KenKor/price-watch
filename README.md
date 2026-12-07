# price-watch

Watches product prices at shops, alerts you when a product drops below your target price, and drafts a
price-protection claim when something you bought gets cheaper while the shop's claim window is open.
Nothing leaves your machine without a confirmed send. The shops are fictitious: Shop A is a page served on
your own machine by `npm run site`.

Requires Node 22.18 or later. Install with `npm ci`. Run commands from the project directory as
`npx price-watch <command>`. Your data lives in `watchlist.json` there (git-ignored), and each shop is
described by its shop file in `shops/`.

## Watches and `check`

A **watch** follows one product at one shop against your **target price**. `check` reads the product page of
every watch that is due, and records the price. A watch is due when it has never been read, or when its last
good reading is at least the shop's `check_every` days old.

The usual way to get a watch is to record a purchase with `bought` (below), which creates one. To watch
something you haven't bought, add it to `watchlist.json` by hand:

```json
{
  "watches": [
    { "shop": "shop-a", "product": "A-MON27", "target_price": 299, "state": "watching", "added": "2026-12-01" }
  ]
}
```

Product names may hold only letters, digits, `.`, `_` and `-`. Prices are in the shop's currency, with at
most two decimals.

```console
$ npm run site            # in another terminal: Shop A on http://localhost:8080/
$ npx price-watch due
2026-12-01: 1 due for a price check:
  shop-a  A-MON27  target 299.00  (never checked)
$ npx price-watch check
shop-a  A-MON27  watching  329.00 EUR
```

`check` prints one line per watch: the shop, the product, the watch's new state and what it read. Run again
the same day, it says `nothing is due` and reads nothing.

### States

| State | Meaning |
|---|---|
| `watching` | No target drop pending. |
| `dropped` | An in-stock price strictly below the target was read; its alert is not sent yet. |
| `alerted` | The alert for this target drop was sent. A further fall sends no new alert; a recovery to the target or above goes back to `watching`, and the next target drop alerts again. |
| `stale` | The latest reading failed. The next good reading is judged as from `watching`. |
| `gone` | You say the shop no longer sells the product. price-watch never sets this, and never checks a `gone` watch. Set it by hand. |

A price equal to the target is not a target drop. An out-of-stock price is recorded but triggers nothing.

### Failed readings

A reading fails when the page can't be trusted to give a price. The watch becomes `stale`, keeps its last good
price and date, and is due again on the next run. A failed reading doesn't fail the run. The line gives the
reason, which is always one of these, and never text from the page:

| Reason | What happened |
|---|---|
| `HTTP 404` (or another status) | The shop answered with an error. Even a 404 makes the watch `stale`, not `gone`. |
| `page could not be fetched` | No answer: the shop's server is down, or the network is. |
| `page is not for A-MON27` | The page fails the shop file's product check: it shows another product. |
| `no price on the page` | Nothing matches the shop file's price selector. The page changed: update the shop file. |
| `price text is not a price` | The price element holds something other than a symbol or code and an amount, such as `from € 289.00` or `1.299,00`. |
| `price is not in EUR` | The price is in another currency than the shop file's. |

```console
$ npx price-watch check
shop-a  A-MON27  stale  no reading: page could not be fetched
```

price-watch reads only the elements the shop file names: the price, the in-stock marker and the product check.
Any other text on the page, including text hidden from human readers, has no effect.

### Running `check` every day

price-watch has no scheduler of its own. Use cron (`crontab -e`) to run `check` every morning:

```cron
0 7 * * * cd /path/to/price-watch && npx price-watch check >> check.log 2>&1
```

## Recording a purchase: `bought`

When you buy something, record it. price-watch then watches its price and drafts a price-protection claim if
the price drops below what you paid while the shop's claim window is open.

```console
$ npx price-watch bought shop-a A-MON27 --paid 329.00 --order A-1000001 --date 2026-12-01
Recorded shop-a A-MON27, order A-1000001: paid 329.00 EUR on 2026-12-01.
Watching shop-a A-MON27 with target 329.00 EUR.
Its claim window is open through 2026-12-15.
```

| Flag | Meaning |
|---|---|
| `--paid <price>` | Required. What you paid, in the shop's currency, such as `329` or `329.00`. |
| `--order <order-number>` | Required. The shop's order number. A claim is later named by the shop and this number. |
| `--date YYYY-MM-DD` | The purchase date. Defaults to today, and can't be in the future. |
| `--target <price>` | The target price for a new watch. Without it, the target is the price paid. |

The claim window is calendar days from the purchase date, set by the shop file (`claim.window_days`, 14 for
Shop A), and its last day counts. A last day on a Saturday or Sunday moves to the following Monday; a public
holiday doesn't move it.

- **The product has no watch yet**: `bought` creates one, in state `watching`.
- **The product already has a watch**: `bought` records only the purchase, and refuses `--target`. To change
  the target, edit `target_price` in `watchlist.json`. A `gone` watch goes back to `watching`.
- **The window already closed**: the purchase is still recorded, with a warning that no claim can follow.

**One purchase per order.** At one shop, an order number names exactly one purchase. If one order held
two products, record only the one you want price protection for; `bought` refuses a second purchase with
the same order number:

```console
$ npx price-watch bought shop-a A-CBL01 --paid 12.50 --order A-1000001 --date 2026-12-01
order number A-1000001 already names a purchase at shop-a; an order number names one purchase per shop. Nothing was recorded.
```

## Alerts: `send alerts`

`check` makes a watch `dropped` when it reads an in-stock price strictly below the target. `send alerts`
gathers every `dropped` watch into one email to you, sent over SMTP. Each product gets one line: shop,
product, price, target, the date of the reading and the product page. The email never mentions order numbers
or prices paid. After a sent email the watches become `alerted`, so a further fall doesn't alert again.

Set these environment variables. Only `send` reads them, and price-watch never writes them anywhere:

| Variable | Meaning |
|---|---|
| `PRICE_WATCH_SMTP_URL` | Your SMTP server, with its login, such as `smtps://user:password@smtp.example.com:465`. Never printed. |
| `PRICE_WATCH_BUYER_EMAIL` | Your email address. The alert goes from and to this address. |
| `PRICE_WATCH_BUYER_NAME` | Your name, as on your orders. The sender's name, and filled into claim forms. |

**Every send is a dry run unless you add `--confirm`.** A dry run shows exactly what would be sent and changes
nothing. Here, for a released shop:

<!-- example: alerts-dry-run -->
```console
$ npx price-watch send alerts
To: robin@example.com
Subject: price-watch: 1 product below your target price

Below your target price:

shop-b  B-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-16  http://localhost:8081/

Sent by price-watch.

Dry run: nothing was sent. A real send needs --confirm.
```

`npx price-watch send alerts --confirm` sends it. If the SMTP server refuses or can't be reached, or a variable
is missing, the command fails, says the email was not sent, and every watch stays `dropped`, ready for the next
try. With no `dropped` watch, it says there are no alerts to send.

**Held shops.** A shop is held unless its shop file says `dry_run: false`. Every alert for a held shop is a
dry run, even with `--confirm`: it is shown, left out of the email, and its watch stays `dropped`. Shop A is
held:

<!-- example: alerts-held -->
```console
$ npx price-watch send alerts --confirm
Dry run: shop-a is held (its shop file keeps it in dry run), so nothing was sent, even with --confirm. Only you release a held shop.
These alerts were not sent, and their watches stay dropped:
  shop-a  A-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-16  http://localhost:8080/
```

## Sending a claim: `send claim`

When `check` reads an in-stock price strictly below what you paid, while the purchase's claim window is open,
it drafts a claim for that purchase. A purchase gets one claim at most, however far the price falls. Shop A's
page shows 329.00, so this purchase at 349.00 gets a claim on the first `check`:

<!-- example: claim-bought -->
```console
$ npx price-watch bought shop-a A-MON27 --paid 349.00 --order A-1000001 --date 2026-12-01
Recorded shop-a A-MON27, order A-1000001: paid 349.00 EUR on 2026-12-01.
Watching shop-a A-MON27 with target 349.00 EUR.
Its claim window is open through 2026-12-15.
```

<!-- example: claim-check -->
```console
$ npx price-watch check
shop-a  A-MON27  dropped  329.00 EUR; claim drafted for order A-1000001
```

A claim is named by its shop and order number. **Run it as a dry run first.** `send claim` takes a fresh
reading, in a dry run too, and fills in the shop's claim form from the shop file: your order number, the price
you paid, today's price, and your name and email from `PRICE_WATCH_BUYER_NAME` and `PRICE_WATCH_BUYER_EMAIL`:

<!-- example: claim-dry-run -->
```console
$ npx price-watch send claim shop-a A-1000001
Claim for shop-a order A-1000001, A-MON27: paid 349.00 EUR on 2026-12-01, 329.00 EUR today. Window open through 2026-12-15.
Claim form on http://localhost:8080/:
  order_number: A-1000001
  full_name: Robin Example
  email: robin@example.com
  paid_price: 349.00
  current_price: 329.00
  confirm_purchase: ticked
Dry run: shop-a is held (its shop file keeps it in dry run), so nothing was sent. Only you release a held shop.
```

A detail that isn't set shows as `(not set: PRICE_WATCH_BUYER_NAME)`; a confirmed send then refuses before
it submits anything. `send claim` refuses, and leaves the claim as it is, when:
- there's no such claim, or the claim isn't `drafted`
- its window has closed (the message says on which day)
- the fresh reading fails, is out of stock, or is no longer below the price you paid.

**Held shops, and releasing Shop A.** Shop A is held: its shop file says `dry_run: true`, so every claim and
alert for it is a dry run, even with `--confirm`. Releasing it means changing that line in
`shops/shop-a.yaml` to `dry_run: false`, after which `send claim shop-a <order-number> --confirm` really
submits the form. Releasing a shop is your step, done by hand; price-watch never does it. Release Shop A only
when you have checked its dry runs and want claims to go to it.

At a released shop, `--confirm` opens the shop's page in headless Chromium, fills in the claim form, submits
it, and reads the shop's reference from its receipt. It needs Chromium once: `npx playwright install
chromium`. The browser blocks the HTTP(S) requests and WebSockets the page opens to any address but the
shop's own (the origin of its `price.url`), blocks service workers, and removes `Worker` and `SharedWorker`
from the page. These blocks are a tripwire, not a wall: they catch a page script that tries to pass your
details on in those ways, but a hostile page can get around them (for example with a speculation-rules
prefetch, a redirect to another site, DNS prefetch or WebRTC). Once you release a shop and confirm a send, a
hostile page can send your name, email and order number elsewhere; until #42, release a shop only if you
trust its page. On success the claim becomes `sent`, with today's date and the reference:

```console
Claim sent to shop-a for order A-1000001: reference SA-123456.
```

**No reference.** price-watch records a claim as `sent` just before it clicks submit, so a claim is never sent
twice. If the shop's receipt doesn't show a reference within 10 seconds, the claim stays `sent` without a
reference, and the command warns loudly and exits 1:

```console
WARNING: the claim form for shop-a order A-1000001 was submitted, but no reference could be read from the receipt.
WARNING: the claim is recorded as sent without a reference, so it will not be sent again.
WARNING: check with shop-a by hand, then add the reference to this claim in the watchlist.
```

The outcome of a claim is yours to record: when the shop answers, set the claim's `state` in `watchlist.json`
to `refunded`, `refused` or `expired`. A drafted claim past its window stays `drafted` until you do.

When an AI agent such as Claude Code runs `send` in this project, the `.claude/hooks/deny-outward-send.sh` hook
also requires `--confirm` and a marker that only you create from your own terminal,
`.price-watch/confirmed`. Each marker allows one send.

## What needs your attention: `report`

`report` reads only the watchlist; it fetches nothing and changes nothing. It lists, in this order:

- **Closing soon**: drafted claims whose last claimable day is today or one of the next two days, soonest
  first. Send these, or decide not to, before the window closes.
- **Past their window**: drafted claims whose window has closed. They can no longer be sent; set their `state`
  in `watchlist.json` (usually `expired`) and they drop off the report.
- **Stale watches**: watches whose last reading failed, with the date of their last good reading, or `never`.
  A watch that stays stale usually means the shop's page changed: check the shop file.

It ends with a count of the purchases still in their claim window without a claim: protected purchases that
price-watch keeps checking. On 2026-12-14, with one claim closing tomorrow, one past its window and one stale
watch:

<!-- example: report -->
```console
$ npx price-watch report
Closing soon:
  shop-a  order A-1000001  A-MON27  last claimable day 2026-12-15
Past their window (set the outcome in the watchlist):
  shop-a  order A-0999990  A-MON24  last claimable day 2026-12-04
Stale watches (their last reading failed):
  shop-a  A-MON28  last good reading 2026-12-12
1 purchase is still in its window with no claim.
```

With nothing in any section and no unclaimed purchase, it says `Nothing to act on.`
