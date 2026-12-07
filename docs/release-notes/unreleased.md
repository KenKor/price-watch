# Release notes: unreleased

Two changes since the last release. The first changes the layout of `watchlist.json`, so read it
before you upgrade if you have written claims into your watchlist by hand.

## Purchases are now their own list

Your watchlist now has a third list next to `watches` and `claims`: `purchases`. Each purchase holds
the shop, the product, the date you bought it, the price you paid and the shop's order number:

```json
{
  "watches": [],
  "purchases": [
    { "shop": "shop-a", "product": "A-MON27", "date": "2026-11-25",
      "paid_price": 329, "order_number": "A-1000001" }
  ],
  "claims": [
    { "shop": "shop-a", "order_number": "A-1000001", "state": "drafted" }
  ]
}
```

A purchase stands on its own: it doesn't need a watch or a claim. A claim no longer holds its
purchase. It points to one by shop and order number. If `purchases` is missing, it counts as an empty
list.

price-watch now rejects a watchlist, with a message naming the entries involved, when:

- two purchases have the same shop and order number (`A-1000001` and `a-1000001` count as different,
  and the same number at two shops is fine),
- a claim points to a shop and order number that no purchase has,
- two claims point to the same purchase (a purchase can have one claim, whatever its state).

The commands print the same output as before. The time limit for a price-protection claim now comes
from each shop file: the purchase date plus the shop's `window_days`, up to and including that last
day. A shop A purchase on 2026-11-25 can be claimed until 2026-12-09. The `report` command below uses
this date.

**Could break your watchlist:** a claim in the old shape (with `product` and `purchase` inside it)
no longer loads, and `due` stops with "claims[0] is in the old shape …". To fix it, for each claim
copy its shop, product and purchase details into a new entry in `purchases`. Then remove `product`
and `purchase` from the claim and give it the `order_number`. price-watch doesn't convert the file
for you. A claim that only has a leftover `product` key is rejected the same way.

Also coming: no command writes the watchlist yet. When one does, it will keep only the fields
price-watch knows about, and drop any others you added by hand (a buyer's name or email, a note).

## New command: `price-watch report`

`report` shows what needs your attention today, in three parts:

```
2026-12-07 report
Claims closing within 3 days:
  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09
Stale watches:
  none
Purchases in their window without a claim: 0
```

- **Claims closing within 3 days** lists each drafted claim whose last claimable date is today, tomorrow
  or the day after. Claims you have already sent aren't listed.
- **Stale watches** lists each watch whose last price check failed, with the date of its last good
  check (or `never checked`).
- The last line counts the purchases you could still claim for but have no claim on yet.

Items are listed in the order they appear in your watchlist, and an empty part says `none`.
`report` only reads. It doesn't change your watchlist or shop files and sends nothing. The usage
line now includes `report`.

Not in this version: a part listing drafted claims whose window closed before they were sent. It will
come in a later release.

**Could break your watchlist:** `report` stops with an error if a purchase names a shop that has no
shop file in `shops/`. `due` doesn't check purchases, so a watchlist that works with `due` can still
fail here. Add the shop file, or fix the purchase's `shop`.
