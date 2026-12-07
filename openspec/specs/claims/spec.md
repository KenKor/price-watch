# claims Specification

## Purpose

Claims price protection for a purchase whose price dropped within the shop's claim window: drafting the claim
when `check` finds the drop, and sending it through the shop's claim form only on a confirmed send.

## Requirements

### Requirement: The claim window includes its last day
A purchase's claim window SHALL be open from its purchase date through its last claimable day, both included.
The last claimable day SHALL be the purchase date plus the shop's `claim.window_days` calendar days, except
that a Saturday or Sunday SHALL move to the following Monday. No other day, including a public holiday, SHALL
be moved, and the purchase date SHALL never move.

#### Scenario: Last day
- **WHEN** a shop-a purchase (window 14 days) is dated 2026-12-01
- **THEN** its last claimable day is Tuesday 2026-12-15, and on 2026-12-16 its window is closed

#### Scenario: Last day on a Saturday
- **WHEN** a shop-a purchase is dated 2026-12-05, so that 14 days later is Saturday 2026-12-19
- **THEN** its last claimable day is Monday 2026-12-21, and on 2026-12-22 its window is closed

#### Scenario: Last day on a Sunday
- **WHEN** a shop-a purchase is dated 2026-12-06, so that 14 days later is Sunday 2026-12-20
- **THEN** its last claimable day is Monday 2026-12-21

#### Scenario: Drop on the moved last day
- **WHEN** on Monday 2026-12-21 an in-stock reading of 309.00 comes in for a shop-a purchase at 329.00 dated
  2026-12-05
- **THEN** a claim in state `drafted`, drafted 2026-12-21, is added for that purchase

#### Scenario: Purchase dated on a weekend
- **WHEN** a shop-a purchase is dated Saturday 2026-12-05
- **THEN** its window opens on 2026-12-05, not on the following Monday

#### Scenario: A holiday is not moved
- **WHEN** a shop-a purchase is dated 2026-12-11, so that 14 days later is Friday 2026-12-25
- **THEN** its last claimable day is 2026-12-25

### Requirement: check drafts a claim on a price-protection drop
On a good in-stock reading, `check` SHALL draft a claim, dated today, for each purchase of that shop and
product whose window is open, which has no claim in any state, and whose price paid is strictly above the
reading's price in cents.

#### Scenario: Drop on the last day
- **WHEN** on 2026-12-15 an in-stock reading of 309.00 comes in for a purchase at 329.00 dated 2026-12-01
- **THEN** a claim in state `drafted`, drafted 2026-12-15, is added for that purchase

#### Scenario: Drop the day after the window
- **WHEN** the same reading comes in on 2026-12-16
- **THEN** no claim is drafted

#### Scenario: Price equal to the price paid
- **WHEN** an in-stock reading equals the price paid
- **THEN** no claim is drafted

#### Scenario: Second drop
- **WHEN** a purchase already has a claim in any state and the price falls further
- **THEN** no second claim is drafted

#### Scenario: Out of stock or failed
- **WHEN** the reading is out of stock or failed
- **THEN** no claim is drafted

#### Scenario: Independent of the target
- **WHEN** the target is 299.00, the price paid 329.00, and an in-stock reading is 310.00
- **THEN** a claim is drafted and the watch has no target drop

### Requirement: A claim is named by its shop and order number
A claim SHALL refer to exactly one purchase by shop and order number, and a purchase SHALL have at most one
claim. The watchlist SHALL be refused when a claim names no recorded purchase or two claims name the same one.

#### Scenario: Claim without a purchase
- **WHEN** the watchlist holds a claim for shop-a order A-9 and no such purchase
- **THEN** every command that loads it fails and names the claim

### Requirement: Outcomes are set by hand
price-watch SHALL never set `refunded`, `refused` or `expired` itself. A drafted claim past its window SHALL
stay `drafted` until the buyer edits its state in the watchlist.

#### Scenario: Window closes on a drafted claim
- **WHEN** `check` runs after a drafted claim's last claimable day
- **THEN** the claim stays `drafted`

### Requirement: send claim refuses a claim it cannot send
`price-watch send claim <shop> <order-number>` SHALL refuse, leaving the claim unchanged, when the claim does
not exist, is not `drafted`, or its window has closed.

#### Scenario: Window closed
- **WHEN** the buyer sends a drafted claim on the day after its last claimable day
- **THEN** the command fails, says the window closed on that day, and nothing is submitted

#### Scenario: Already sent
- **WHEN** the claim is `sent`, with or without a reference
- **THEN** the command fails and nothing is submitted

### Requirement: send claim takes a fresh reading
Before filling the form, in a dry run as well, `send claim` SHALL take a fresh reading and SHALL refuse, leaving
the claim `drafted`, when it fails, is out of stock, or its price is not strictly below the price paid.

#### Scenario: Price went back up
- **WHEN** the claim was drafted at 309.00 and the fresh reading is 329.00 on a price paid of 329.00
- **THEN** the command fails, says the price is no longer below the price paid, and nothing is submitted

### Requirement: The claim form is filled from the shop file
`send claim` SHALL fill each field the shop file lists from its template: the purchase's order number and
price paid, the fresh reading's price, and the buyer's name and email. Prices SHALL be written with two
decimals. A `true` field SHALL be ticked.

#### Scenario: Dry run shows the filled form
- **WHEN** the buyer runs `send claim shop-a A-1000001` without `--confirm`
- **THEN** the output lists every field with its value, `current_price` from the fresh reading, says this
  is a dry run, and nothing is submitted

#### Scenario: Buyer details missing
- **WHEN** the buyer's name or email is not configured
- **THEN** a dry run shows the field as not set, and a confirmed send fails before anything is submitted

### Requirement: A confirmed send submits the form and records the reference
On a confirmed send, `send claim` SHALL submit the shop's claim form in a browser and read the receipt. When
the receipt's text contains a match for `reference_pattern`, the claim SHALL become `sent`, with today as
`sent` and that match as its reference.

#### Scenario: Receipt read
- **WHEN** the shop shows the receipt with `SA-123456`
- **THEN** the claim is `sent`, its reference is `SA-123456`, and the command exits 0

### Requirement: A submitted claim without a receipt is never sent twice
When the form was submitted but no reference can be read, the claim SHALL become `sent` without a reference,
and the command SHALL warn loudly that the buyer must check with the shop by hand, and exit non-zero. A failure
before submitting SHALL leave the claim `drafted`.

#### Scenario: Receipt missing after submit
- **WHEN** the submit button was clicked and no element matches the receipt pattern
- **THEN** the claim is `sent` with no reference, the output warns to check with the shop, and the exit code
  is non-zero

#### Scenario: Form not found
- **WHEN** the claim form or a field is missing from the page
- **THEN** the claim stays `drafted` and the command fails

### Requirement: Only the reference is taken from the receipt
`send claim` SHALL store and print only the text that matches `reference_pattern`. No other receipt or page
text SHALL appear in output, errors or the watchlist.

#### Scenario: Receipt with extra text
- **WHEN** the receipt reads a sentence around `SA-123456`
- **THEN** only `SA-123456` is stored and printed

### Requirement: The claim browser blocks the page's usual ways out
While `send claim` fills in and submits the claim form, the browser SHALL abort the HTTP(S) requests that go
through its route handler to an origin other than that of the shop file's `price.url`, SHALL close each
WebSocket to such an origin that the page opens with `new WebSocket(url)` and uses normally, SHALL block
service workers, and SHALL remove `Worker` and `SharedWorker` from every page and frame before any page
script runs.

#### Scenario: A page script sends the form to another origin
- **WHEN** the claim page's script sends the filled-in email to another origin, by a `fetch` or image
  request or over a WebSocket it opens with `new WebSocket(url)` and uses normally
- **THEN** that request or WebSocket is blocked, nothing reaches the other origin, and the claim is submitted
  as usual

#### Scenario: A page script starts a worker
- **WHEN** the claim page's script, or a script in a frame it creates, starts a `Worker` or `SharedWorker`
  that would open a WebSocket to another origin
- **THEN** no worker starts, nothing reaches the other origin, and the claim is submitted as usual

#### Scenario: A WebSocket to the shop's own origin
- **WHEN** the claim page opens a WebSocket to the origin of `price.url`
- **THEN** it connects

#### Scenario: A service worker
- **WHEN** the claim page registers a service worker
- **THEN** the registration is blocked and its script is not fetched

#### Scenario: A page that goes around the blocks
- **WHEN** the claim page sends the filled-in email to another origin by a way the blocks do not cover: a
  WebSocket connected with `_apiConnect()`, a speculation-rules prefetch or prerender, a same-origin request
  that redirects to another origin, DNS prefetch, or WebRTC
- **THEN** the blocks do not stop it; the blocks are a tripwire, not a wall

### Requirement: The claim browser starts only on a confirmed send to a released shop
`send claim` SHALL start the claim browser only on a confirmed send for one claim at a released shop (see the
send-guard capability). Because a hostile page can get around the claim browser's blocks, once the buyer
releases a shop and confirms a send, that page can send the buyer's name, email and order number elsewhere;
the buyer releases a shop only if they trust its page.

#### Scenario: A held shop never opens the browser
- **WHEN** the shop is held, or the send is not confirmed
- **THEN** no browser is started and nothing is submitted, whatever the page would do
