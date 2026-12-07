# Proposal

## Why

The buyer wants the 27-inch monitor at Shop A for less, and Shop A refunds the difference when its price
drops within 14 days of a purchase. Today price-watch can only list what is due: `check` is not
implemented and `send` has no channel. This change makes price-watch read Shop A's price, alert the buyer
on a target drop, and draft a price-protection claim that is only sent on a confirmed send.

Source: intake `docs/prds/triaged/watch-shop-a.md`, issue #2. This change is designed fresh on the
`openspec` branch, from the intake and this branch's code. It opens no issues; `tasks.md` is the task list.

## What Changes

- **`check`** reads each due product's page and records a reading. It reads only the elements the shop file
  names, reads the price strictly, and applies the shop file's product check. It moves watches through their
  states, looks for target drops (one alert per crossing below the target), and drafts a claim on a
  price-protection drop.
- **`bought`** records a purchase, and creates a watch, with the price paid as target, when the product has
  none.
- **`send`** splits into `send alerts`, one email over SMTP for every dropped watch at a shop that is not
  held, and `send claim <shop> <order-number>`. `send claim` takes a fresh reading, then submits the shop's
  claim form in a headless browser and records the shop's reference.
- **Held shops**: the shop file's `dry_run` holds every send for that shop, alerts and claims, even when
  confirmed. Shop A stays held; releasing it is the buyer's step after this change.
- **`report`** lists drafted claims closing soon, drafted claims past their window, stale watches, and counts
  purchases still in their window without a claim.
- **BREAKING (watchlist format)**: purchases become their own list. A claim no longer embeds its purchase; it
  names it by shop and order number. No watchlist exists in use yet, so there is nothing to migrate.
- **BREAKING (CLI)**: plain `send` no longer exists; it is `send alerts` or `send claim`.
- **Shop file**: gains a required product check. Form-field templates are validated when the file loads.

Not in this change: a command to set claim outcomes (the buyer edits `watchlist.json`); setting `expired`
automatically; moving a window's last day off a weekend; a scheduler (the docs show a cron line); releasing
Shop A; more than one purchase per order number at a shop.

## Capabilities

### New Capabilities
- `price-reading`: reading a product page into a reading: fetching it, the product check, stock, the strict
  price, failed readings, and treating the page as untrusted.
- `watches`: watches, their states and transitions, target drops, and which watches are due.
- `purchases`: recording a purchase with `bought`, and the watch it ensures.
- `claims`: claim windows, price-protection drops, drafting claims, and sending one claim through the shop's
  claim form.
- `alerts`: sending the alert email for target drops.
- `send-guard`: dry runs, confirmed sends and held shops, for every send.
- `report`: the buyer's to-do report.

### Modified Capabilities
None: `openspec/specs/` is empty on this branch.

## Impact

- **Code**: `src/cli.ts` (new commands), `src/watchlist.ts` (purchases, the claim shape, writing the file),
  `src/shop.ts` (product check, template validation), `src/send.ts` (held shops, subcommands), and new
  modules for reading, checking, claims, alerts, submitting and the report.
- **Dependencies**: `node-html-parser` moves to dependencies. New: an SMTP client and a headless browser
  (Playwright, with Chromium).
- **Configuration**: the buyer's name and email and the SMTP settings come from environment variables and are
  read only at send time.
- **Tests**: two existing CLI assertions change: "check is not implemented yet", and the plain `send` cases.
- **Data**: `shops/shop-a.yaml` gains its product check; `watchlist.json` (git-ignored) takes the new shape.
- **Docs**: user docs for watching Shop A, with a cron example. `GLOSSARY.md` already holds the vocabulary.
