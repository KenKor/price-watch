# purchases Specification

## Purpose

Records what the buyer bought, at which shop and for how much, so that price-watch can claim price
protection while the purchase's claim window is open.

## Requirements

### Requirement: bought records a purchase
`price-watch bought <shop> <product> --paid <price> --order <order-number> [--date YYYY-MM-DD]
[--target <price>]` SHALL add a purchase with the shop, product, purchase date, price paid and order number to
the watchlist. The date SHALL default to today.

#### Scenario: Purchase today
- **WHEN** on 2026-12-01 the buyer runs `bought shop-a A-MON27 --paid 329.00 --order A-1000001`
- **THEN** the watchlist holds a purchase dated 2026-12-01 with price paid 329.00 and order number A-1000001

### Requirement: bought validates its input
`bought` SHALL refuse, and change nothing, when: the shop has no shop file; the product is empty; `--paid` or
`--target` is not a price above zero; `--order` is missing or empty; the date is not a calendar date or is
after today; or an unknown flag is given.

#### Scenario: Future date
- **WHEN** on 2026-12-01 the buyer runs `bought` with `--date 2026-12-02`
- **THEN** the command fails, names the date, and the watchlist is unchanged

#### Scenario: Mistyped flag
- **WHEN** the buyer runs `bought shop-a A-MON27 --paid 329 --order A-1 --taget 299`
- **THEN** the command fails and names `--taget`

### Requirement: An order number names one purchase per shop
`bought` SHALL refuse an order number that the watchlist already holds for that shop.

#### Scenario: Second product on the same order
- **WHEN** a purchase with order A-1000001 at shop-a exists and the buyer records another product with
  order A-1000001 at shop-a
- **THEN** the command fails and the watchlist is unchanged

### Requirement: Every purchased product has a watch
When the product has no watch at that shop, `bought` SHALL create one in state `watching`, with the target
price from `--target`, or the price paid when `--target` is not given.

#### Scenario: No watch yet
- **WHEN** the buyer records a purchase at 329.00 without `--target` and no watch exists
- **THEN** a `watching` watch with target 329.00 is created

#### Scenario: Target given
- **WHEN** the buyer records a purchase at 329.00 with `--target 299` and no watch exists
- **THEN** the watch's target is 299.00

### Requirement: bought leaves an existing watch alone
When the product already has a watch, `bought` SHALL refuse `--target`, and SHALL otherwise record only the
purchase, except that a `gone` watch SHALL become `watching`.

#### Scenario: Target given with an existing watch
- **WHEN** a watch with target 299.00 exists and the buyer passes `--target 279`
- **THEN** the command fails, says the watch's target is 299.00 and is changed in the watchlist, and records
  nothing

#### Scenario: Gone watch
- **WHEN** the watch is `gone` and the buyer records a purchase of that product
- **THEN** the purchase is recorded and the watch becomes `watching`

### Requirement: A purchase past its window is recorded with a warning
When the claim window has already closed, `bought` SHALL record the purchase and warn that no claim can
follow.

#### Scenario: Old purchase
- **WHEN** on 2026-12-20 the buyer records a shop-a purchase dated 2026-12-01
- **THEN** the purchase is recorded and the output warns that its claim window closed on 2026-12-15
