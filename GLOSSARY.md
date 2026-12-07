# price-watch

Watches product prices at shops, alerts the buyer when a product drops below its target price, and
claims price protection when a product bought within a shop's window gets cheaper.

## Language

### Shops and products

**Shop**:
A seller whose prices price-watch reads and to which it sends claims. Every shop is described by its
shop file.
_Avoid_: store, site, merchant

**Shop file**:
The data that says how to read one shop: where its price is, how to tell the page shows the right
product, how often to check, and how to claim price protection.
_Avoid_: shop config, adapter

**Product**:
One item as the shop names it, such as its SKU.
_Avoid_: item, article

**Product check**:
The test, defined in the shop file, that a page really shows the product being read. A page that fails
it gives a failed reading.

**Reading**:
What one check of a product page found: the price in the shop's currency, and whether the product is
in stock. A **failed reading** found no trustworthy price.
_Avoid_: scrape, sample

**Out of stock**:
A reading whose page shows the product cannot be bought now. Its price is recorded but triggers
nothing.

### Watching

**Watch**:
The buyer's standing interest in one product at one shop, with a target price. Every purchased product
has a watch; when a purchase creates one, its target price is the price paid.

**Target price**:
The price a watch waits for. Only a price strictly below it counts.
_Avoid_: threshold, limit

**Target drop**:
An in-stock reading strictly below a watch's target price.
_Avoid_: price drop (ambiguous with price-protection drop)

**Alert**:
The message that tells the buyer about a target drop. One alert per crossing below the target.
_Avoid_: notification

**Watch states**:
- **watching**: no target drop pending.
- **dropped**: a target drop was found; its alert is not sent yet.
- **alerted**: the alert for the current crossing was sent.
- **stale**: the latest reading failed. The next good reading is judged as from watching.
- **gone**: the buyer says the shop no longer sells the product. Never set by price-watch itself.

### Buying and claiming

**Buyer**:
The person who bought the product and gets the alerts; the name and email on the order.
_Avoid_: customer, user

**Purchase**:
One product bought at one shop: its purchase date, the price paid and the shop's order number.
A purchase exists before, and independently of, any claim. At one shop, an order number names exactly
one purchase.
_Avoid_: order, transaction

**Price paid**:
What the buyer paid for a purchase, in the shop's currency.

**Claim window**:
The calendar days, counted from the purchase date, during which the shop refunds a price drop. Its last
day is the purchase date plus the shop's window days, and that day counts. A last day on a Saturday or
Sunday moves to the following Monday; a public holiday does not move.
_Avoid_: protection period, 14 days

**Price-protection drop**:
An in-stock reading strictly below a purchase's price paid, while its claim window is open.
_Avoid_: price drop (ambiguous with target drop)

**Claim**:
A request to a shop to refund the difference for one purchase. A purchase has at most one claim, and a
claim is known by its shop and the purchase's order number.
_Avoid_: refund request, ticket

**Claim states**:
- **drafted**: filled in and waiting for a confirmed send. A drafted claim past its window stays
  drafted until the buyer sets an outcome, and can no longer be sent.
- **sent**: submitted to the shop. Normally it carries the shop's reference; a sent claim **without a
  reference** is one whose receipt could not be read, and the buyer checks with the shop by hand.
- **refunded**, **refused**, **expired**: outcomes. The buyer sets them by hand.

**Closing soon**:
A drafted claim whose last claimable day is today or one of the next two days.

**Reference**:
The shop's identifier for a sent claim, read from the shop's receipt.
_Avoid_: claim number, ticket id

### Sending

**Send**:
Anything price-watch delivers outside the buyer's machine: an alert or a claim.

**Dry run**:
A send that shows exactly what would go out and delivers nothing. Every send is a dry run unless it is
a confirmed send.
_Avoid_: preview, test mode

**Confirmed send**:
A send the buyer approved for this one command. Approval does not carry over to the next send.

**Held shop**:
A shop whose shop file keeps it in dry run: every send for it, alert or claim, is a dry run even when
confirmed. Only the buyer releases a held shop.
_Avoid_: kill switch
