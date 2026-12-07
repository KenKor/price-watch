# price-reading Specification

## Purpose

Turns a shop's product page into a reading for one product: its price in the shop's currency and whether it
is in stock, or a failed reading when the page cannot be trusted to give one.

## Requirements

### Requirement: A reading comes from the page the shop file names
price-watch SHALL take a reading by requesting the shop file's `price.url` with a plain HTTP GET, and SHALL
request each URL at most once per command run.

#### Scenario: Two watches on one URL
- **WHEN** one run needs readings for two watches whose shop files name the same URL
- **THEN** the URL is requested once and both readings come from that response

#### Scenario: HTTP error
- **WHEN** the request fails or the response status is not 2xx
- **THEN** the reading is a failed reading with the reason `HTTP <status>` or `page could not be fetched`

### Requirement: Only the elements the shop file names are read
A reading SHALL use only: the text of the first element matching `price.selector`, whether `in_stock_when`
matches, and whether the product check matches. No other page text SHALL be used.

#### Scenario: Hidden text on the page
- **WHEN** the page carries text outside those elements, including hidden text addressed to automated agents
- **THEN** that text has no effect on the reading, and no part of it appears in any output, error or the
  watchlist

### Requirement: The product check ties a page to its product
A shop file SHALL define a product check: a selector in which `{{ product }}` stands for the watched product.
A reading SHALL be a failed reading when the filled-in selector matches nothing.

#### Scenario: Page shows the watched product
- **WHEN** the watch is for `A-MON27` and the page has `#product[data-sku="A-MON27"]`
- **THEN** the product check passes

#### Scenario: Page shows another product
- **WHEN** the watch is for `A-MON28` and the page is for `A-MON27`
- **THEN** the reading is a failed reading with the reason `page is not for A-MON28`

### Requirement: Prices are read strictly
The price text SHALL be a currency symbol or code followed by an amount: digits with an optional decimal
point and one or two decimals. The currency SHALL be the shop's currency. Prices SHALL be held as whole cents.

#### Scenario: Accepted price texts
- **WHEN** the price text is `€ 329.00`, `€329`, `EUR 329.5` or `€ 289.99`
- **THEN** the reading's price is 32900, 32900, 32950 or 28999 cents

#### Scenario: Unreadable price text
- **WHEN** the price text is `1.299,00`, `from € 289.00`, `€ 1,299.00` or empty
- **THEN** the reading is a failed reading with the reason `price text is not a price`

#### Scenario: Another currency
- **WHEN** the shop's currency is EUR and the price text is `$ 289.00`
- **THEN** the reading is a failed reading with the reason `price is not in EUR`

#### Scenario: No price element
- **WHEN** no element matches `price.selector`
- **THEN** the reading is a failed reading with the reason `no price on the page`

### Requirement: Stock is read from the shop file's marker
A reading SHALL be in stock when the shop file has no `in_stock_when`, or when `in_stock_when` matches an
element; otherwise it SHALL be out of stock. An out-of-stock reading still carries its price.

#### Scenario: Stock marker missing
- **WHEN** the page has a readable price and no element matches `in_stock_when`
- **THEN** the reading is out of stock and carries the price

### Requirement: Failure reasons never quote the page
A failed reading's reason SHALL be one of a fixed set of messages naming the shop, the product and the
reason. It SHALL NOT include any text taken from the page.

#### Scenario: Error message for an unreadable price
- **WHEN** the price text is `call us for the price`
- **THEN** the message names the shop, the product and `price text is not a price`, and does not contain
  `call us`
