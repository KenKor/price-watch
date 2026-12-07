# Watch shop A: the business case

What this release lets a person do, and why it matters. The design is in
[the PRD](../docs/prds/implemented/watch-shop-a.md), and the commands are in the
[README](../README.md). The terms are those of [GLOSSARY.md](../GLOSSARY.md).

## Pitch

Some shops refund the difference when something you bought gets cheaper within a set number of days.
That money is only yours if you notice the drop in time, and if you file the claim before the window
closes. price-watch now does the noticing for you, for the whole loop at shop A. You record a
purchase with one command. Each `check` reads the price on the shop's product page, drafts a claim
when the price falls below what you paid inside the price-protection window, and marks a watch when
the price falls below your target. `report` tells you which claims are about to close and which
closed unsent. When you approve it, `send claim` checks the price once more, fills in the shop's
claim form, submits it, and keeps the shop's reference. `send alerts` sends one email listing every
product below its target. Nothing goes out unless you confirm that one send.

## Who it is for

One person who buys things online and wants the price protection a shop already promises them.
They are comfortable at a terminal: they run commands, can set a few environment variables, and may
schedule `check` from their own cron. They want the tedious part automated, and they want to keep
the final say on anything that leaves their machine.

## Before and after

| Today you... | With this you... |
|---|---|
| reopen the shop's product page now and then, and hope you look on the day the price falls | run `check` by hand or from cron, and it reads the price for every watch that is due |
| keep the purchase date, price paid and order number in your head or your inbox | record them once with `bought`, which also prints the last claimable date |
| work out the last day of the window yourself, weekends included | get the last claimable date computed from the shop file, moved to Monday when it falls on a Saturday or Sunday |
| notice a drop below what you paid, then remember to file a claim | get a drafted claim the moment a check finds a price-protection drop |
| let a claim lapse because nobody reminded you | see it in `report` under `Claims closing within 3 days:`, and, if it lapsed, under `Window closed, not sent:` until you record an outcome |
| retype the order number, prices, name and email into the shop's claim form | approve one send, and price-watch fills the form from the purchase and a fresh check, submits it, and records the shop's reference |
| get one message per product, or none | get one email that lists every product below its target, and no second email while a product stays there, unless a check fails in between (see Honest limits) |

## Business cases

### 1. Price-protection money is not left on the table

A claim the person does not see before the window closes is lost money: that is why this release
exists. `check` drafts a claim whenever an in-stock reading inside a purchase's window is strictly
below the price paid, whatever the target price. `report` lists drafted claims whose window closes
today, tomorrow or the day after, and keeps every drafted claim whose window closed on the list,
run after run, until the person records what happened.

**Benefit:** risk removed. A missed window is visible on every report instead of silent, and a last
day that falls on a weekend moves to the following Monday instead of closing early.

### 2. Filing a claim takes one approved command

`send claim shop-a <order-number>` works on exactly one claim. It refuses a closed window, a claim
that is not drafted, a product that is out of stock, or a price that is no longer below what was
paid, and says why. Otherwise it fills the shop's claim form with the order number, the price paid
and today's price from a fresh check, submits it in a headless browser, and stores the shop's
reference. A dry run shows the filled form first, with the buyer's name and email as placeholders.

**Benefit:** time saved on every claim, and the claim always carries today's price, not a price that
may be days old. Each purchase gets at most one claim, and a claim is marked sent as soon as submit
is clicked, so the same claim is never filed twice.

### 3. Buy when the price is right, with one email

A watch carries a target price. A check that finds the product in stock and strictly below target
marks the watch `dropped`, and `send alerts` puts every dropped watch in one email over SMTP. An
alerted watch stays quiet while the price stays below target, and can alert again once the price
has risen back, or after a check that could not read the page (see Honest limits). A product that is out of stock is noted, but nothing fires: there is
nothing to buy at that price.

**Benefit:** time saved watching pages by hand, and less noise: one message per run, not one per
product, and no alert for a price you cannot buy at.

### 4. A wrong price is never trusted

A wrong price would draft wrong claims and send wrong alerts, so `check` refuses to guess. The price
text must be the shop's currency and a plain amount; a decimal comma, a "from", a range or another
currency leaves the watch `stale` with a fixed reason. The page must name the watched product, or the
watch goes `stale` with `page is not for <product>`. A 404 on shop A's shared page makes every watch
`stale`, not retired, so one outage cannot end all the watching. The page is treated as untrusted:
price-watch reads three things from it and never quotes or follows anything else.

**Benefit:** risk removed. A failure shows up as a `stale` watch in `check` and in `report`, with
its last good check date, never as a price the person trusts.

### 5. Automation that keeps the human in charge

Every send is a dry run by default. A confirmed send needs `--confirm` and an approval file
the person creates themselves, and that file approves one send only. price-watch checks for it
itself, however it is started. A per-shop kill switch in the shop file holds back every send for
that shop, confirmed or not. The repository's Claude Code hook blocks an agent's command line that
runs a send, dry runs included, and blocks an agent from creating the approval file. Because
price-watch checks the approval file itself, the gate holds even for a command the hook does not
recognise.

**Benefit:** risk reduced. A claim nobody approved cannot be unsent, so these gates are layered to
make an unapproved send hard to do by accident, by a person or by an AI coding agent working on the
code. The hook is a tripwire, not a wall: it matches command lines, and an agent set on evading it
could get past it. The approval file that price-watch checks itself is the gate that holds.

### 6. Your data and your tools

The watchlist is one plain JSON file that the person owns and may edit. It holds order numbers and
prices, never the buyer's name or email: those are read from environment variables only at the
moment of a confirmed claim, and never written to disk or printed. Alerts go through an SMTP server
the person configures with environment variables, and the login, password and addresses are
replaced by their variable names in any error. `check` runs from the person's own cron, and
everything about a shop lives in its shop file, not in the code.

**Benefit:** tool reuse and integration. No new account, no hosted service and no scheduler to run,
and no personal data in files or logs.

## User stories

1. As a buyer, I want to record a purchase with one command, so that its price-protection window is
   watched from the day I bought.
2. As a buyer, I want to be told the last claimable date when I record a purchase, so that I know how
   long the shop owes me protection.
3. As a buyer, I want a claim drafted when the price falls below what I paid inside the window, so
   that I do not have to spot the drop myself.
4. As a buyer, I want a report of claims closing within 3 days and of claims whose window closed
   unsent, so that no claim lapses without my knowing.
5. As a buyer, I want the claim form filled from my purchase and a fresh price check, and submitted
   only when I approve it, so that filing takes one command and always uses today's price.
6. As a buyer, I want the shop's claim reference stored with the claim, so that I can follow it up
   with the shop.
7. As a shopper, I want one email listing every product below its target, so that I can buy at the
   price I set without checking each page.
8. As a shopper, I want no alert for a product that is out of stock, and no second alert while a
   price stays below target and every check reads the page, so that every alert is worth reading.
9. As a person running price-watch, I want an unreadable or wrong-product page to show as a stale
   watch with a reason, so that I never act on a price that was not measured.
10. As a person running price-watch, I want every send to be a dry run until I confirm it with a
    one-time approval, and a per-shop kill switch, so that nothing leaves my machine without my
    say.
11. As a person whose name and email go on claim forms, I want them read only at send time and never
    stored or printed, so that my watchlist and logs hold no personal data.

## Honest limits

- **One shop.** Shop A is an invented demo shop that runs on your own machine (`npm run site`).
  Nothing in the code is specific to shop A, but other shops, other price sources than a product
  page, other claim channels than a web form, and other alert channels than email are out of scope
  for this release.
- **Shop A's sends are held today.** Shop A's file has its kill switch on, `dry_run: true`, so every
  send for shop A is a dry run, even a confirmed one with the approval file. Turning it off is a
  separate step the person takes after trying the sends against the demo, and it turns on alerts
  and claims together. That step is still open.
- **You run every send.** Dry runs included. Each confirmed send needs a new approval file, so
  confirmed sends are not meant to run unattended from cron. Only `check` can.
- **No built-in scheduler.** You run `check` by hand or from your own cron.
- **Some things are hand edits in `watchlist.json`.** Recording a claim outcome (refunded, refused or
  expired), retiring a product that has left shop A's page (it stays `stale` until you do), and
  changing an existing watch's target.
- **One claim per purchase.** A further drop after a claim exists does not create a second claim.
- **An unreadable receipt.** If the shop's reference cannot be read after submit, the claim is marked
  sent without a reference, with a warning to check with the shop by hand.
- **The weekend rule follows shop A's terms.** A last claimable day on a Saturday or Sunday moves to
  Monday. There is no per-shop setting for it yet.
- **An open question on repeat alerts.** An alerted watch that goes stale and then reads below target
  again alerts a second time. That is the decided behaviour today, and it is under review.
