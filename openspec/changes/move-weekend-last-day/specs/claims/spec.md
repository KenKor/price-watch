# Spec Delta

## MODIFIED Requirements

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
