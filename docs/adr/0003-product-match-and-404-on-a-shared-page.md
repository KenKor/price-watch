# A shop page must prove it is the watched product's page, and a 404 on a shared page is not `gone`

A shop file must either put `{{ product }}` in `price.url` or set `price.product_when`, a selector
template that must match on the page (shop A: `#product[data-sku="{{ product }}"]`). `parseShop`
rejects a shop file that does neither. When the page does not match, the watch goes `stale` with
`page is not for <product>`, and `send claim` refuses for the same reason. A 404 makes a watch `gone`
only when `price.url` names the product. On a fixed URL, a 404 makes the watch `stale` with `HTTP 404`.
We did this because shop A serves one page for every URL, whatever the query string. Without the
match, a watch on any other shop A product would read A-MON27's price and could draft a claim against
it without anyone noticing. A wrong product has to show up as `stale`, not as a price the person
trusts.

From `docs/prds/completed/watch-shop-a.md`, D-3 (and the `gone` rule in decision 7).

## Considered options

- **No check.** Rejected: every product reads the shared page's price, and one 404 makes every shop A
  watch `gone` for good.
- **Require `{{ product }}` in `price.url`.** Rejected: shop A ignores the query string, so this hides
  the same problem behind a URL that looks per-product, and the shop file would name an address shop
  A does not use.
- **Allow one product per fixed-URL shop.** Rejected: nothing says which product the page shows, so
  the first watch could already be the wrong one.

## Consequences

- On a fixed-URL shop, a watch never becomes `gone` by itself. A product that has left the page
  stays `stale` on every run, and shows under `Stale watches:` in the report, until the person sets
  it `gone` by hand in `watchlist.json`.
- A product containing `"` or `\` is refused, so it cannot break out of the selector.
