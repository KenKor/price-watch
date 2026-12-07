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

**Product page**:
The shop's own web page for a product, where the shop shows its price and whether it is in stock.
_Avoid_: listing, price API

**Out of stock**:
A product the shop's product page shows it cannot sell right now; its price is noted but nothing
follows from it.
_Avoid_: unavailable, sold out

### Watching

**Watchlist**:
The person's own record of their watches, purchases and claims.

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

**Dropped watch**:
A watch whose latest price is below its target and that no alert has covered yet.

**Alerted watch**:
A watch below its target that an alert has already covered; it is alerted again only after its
price rises to the target or above, or after a check that could not read a price.

**Stale watch**:
A watch whose last check could not read a price.

**Gone watch**:
A watch whose own product page no longer exists (a 404 on a URL that names the product); it is never checked again. On a shop with one shared page a 404 or a missing product only makes a watch stale.
_Avoid_: deleted, discontinued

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
found. A purchase has at most one claim.
_Avoid_: refund request, complaint

**Drafted claim**:
A claim prepared by price-watch and not yet sent to the shop.

**Sent claim**:
A claim submitted to the shop, with the shop's reference when its receipt could be read.

**Claim outcome**:
What the shop did with a sent claim, or that its window closed unsent: refunded, refused or expired.
The person records it.

**Report**:
The person's overview of what needs attention: drafted claims whose price-protection window closes
soon, stale watches, and how many purchases are still in their window without a claim. It changes
nothing and sends nothing.

### Sending

**Dry run**:
A send that shows what would go out and sends nothing; every send is one unless confirmed.

**Confirmed send**:
A send the human explicitly approved for this one command.
_Avoid_: approved send, live send

**Kill switch**:
A shop file's setting that makes every send for that shop a dry run, even a confirmed send.
_Avoid_: dry-run mode, test mode
