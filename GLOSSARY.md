# price-watch

Watches product prices at shops for one person, alerts them when a product gets cheap enough, and
drafts price-protection claims for things they already bought.

## Language

### Shops and products

**Shop**:
A web shop price-watch knows how to read and claim at, described by its shop file.
_Avoid_: store, site, vendor

**Shop file**:
The data that says how to watch one shop: where its price is, how often to check it, and its
price-protection policy.
_Avoid_: shop config, adapter

**Product**:
One thing a shop sells, named the way the shop names it (such as its SKU).
_Avoid_: item, article

### Watching

**Watchlist**:
The person's own list of watches and claims.

**Watch**:
The person's standing interest in one product at one shop, with a target price.
_Avoid_: subscription, tracker

**Target price**:
The price below which the person wants to hear about a product.
_Avoid_: threshold, limit, alert price

**Check**:
One look at a shop's current price for a watched product.
_Avoid_: scrape, poll, fetch

**Drop below target**:
A check finding a price strictly below the watch's target price.
_Avoid_: price drop (ambiguous: see price-protection drop)

**Alert**:
A message telling the person that a watched product dropped below its target.
_Avoid_: notification

**Stale watch**:
A watch whose last check could not read a price.

### Price protection

**Price protection**:
A shop's promise to refund the difference when a product the person bought gets cheaper within the
shop's window.
_Avoid_: price guarantee, price match

**Price-protection window**:
The calendar days after a purchase during which a shop honours price protection, up to and including
the purchase date plus the shop's number of days; each shop sets its own number.
_Avoid_: claim period, 14 days

**Purchase**:
The person buying a product at a shop: its date, the price paid and the shop's order number. A
purchase exists on its own, whether or not a claim ever follows.
_Avoid_: order (the shop's word for its own record)

**Price-protection drop**:
A check, inside a purchase's price-protection window, finding a price strictly below the price paid.
Independent of any target price.
_Avoid_: price drop (ambiguous: see drop below target)

**Claim**:
A request to a shop for price protection on one purchase, drafted when a price-protection drop is
found.
_Avoid_: refund request, complaint

**Report**:
The person's overview of what needs attention: claims whose price-protection window closes soon and
stale watches.

### Sending

**Dry run**:
A send that shows what would go out and sends nothing; every send is one unless confirmed.

**Confirmed send**:
A send the human explicitly approved for this one command.
_Avoid_: approved send, live send
