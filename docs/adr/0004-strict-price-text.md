# Price text is read strictly; anything unusual makes the watch stale

The trimmed text of the price element must be the shop's currency (its code or its symbol) and an
amount: digits, with an optional `.` and one or two decimals, in either order, with optional
whitespace between them (`readPrice`, `src/check.ts`). Anything else makes the watch `stale` with
`price text is not a price`. That includes thousands separators, a decimal comma, words such as
"from", ranges and two prices. A different currency gives `price is not in <currency>`. We did this
because a strict reading cannot turn untrusted page text into a wrong price, and a guessed format
can. A wrong price drafts wrong claims and sends wrong alerts. A stale watch only costs the person
a look.

From `docs/prds/completed/watch-shop-a.md`, decision 14.

## Considered options

- **A lenient reading** that strips everything but digits and separators and guesses the locale.
  Rejected: it reads `from € 289.00` as 289.00 and `1.299,00` as 1.299, and both are wrong prices.
- **Read the currency from the page's `data-currency` attribute.** Rejected: the shop file names no
  such attribute, so `src/` would hard-code shop A's markup.

## Consequences

A shop that formats prices another way (`1.299,00`, `€1,299`) goes `stale` until the reading is
extended. That should be a deliberate change that keeps shop specifics out of `src/`, never a
loosening of the pattern.
