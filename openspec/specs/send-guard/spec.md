# send-guard Specification

## Purpose

Makes every send, alert or claim, a dry run unless the buyer confirms that one command, and lets a shop file
hold all sends for its shop until the buyer releases it.

## Requirements

### Requirement: send has two subcommands
`price-watch send` SHALL accept only `send alerts [--confirm]` and `send claim <shop> <order-number>
[--confirm]`. Any other subcommand, a missing argument, or any other flag SHALL be refused with nothing sent.

#### Scenario: Plain send
- **WHEN** the buyer runs `send` with no subcommand
- **THEN** the command prints its usage, sends nothing and exits non-zero

#### Scenario: Mistyped flag
- **WHEN** the buyer runs `send alerts --confrim`
- **THEN** the command names `--confrim`, says nothing was sent, and exits non-zero

### Requirement: Every send is a dry run unless confirmed
A send SHALL be a dry run unless the command carries `--confirm`. A dry run SHALL show exactly what would be
sent, say that nothing was sent, and change no state.

#### Scenario: Claim without confirm
- **WHEN** the buyer runs `send claim shop-a A-1000001`
- **THEN** the filled form is shown, nothing is submitted, the claim stays `drafted`, and the command exits 0

### Requirement: A held shop sends nothing
A shop SHALL be held unless its shop file sets `dry_run: false`. Every send for a held shop, alert or claim,
SHALL be a dry run even with `--confirm`, and the output SHALL say the shop is held.

#### Scenario: Confirmed claim at a held shop
- **WHEN** shop-a has `dry_run: true` and the buyer runs `send claim shop-a A-1000001 --confirm`
- **THEN** the filled form is shown, the output says shop-a is held, nothing is submitted and the claim stays
  `drafted`

#### Scenario: dry_run left out
- **WHEN** a shop file has no `dry_run` field
- **THEN** that shop is held

### Requirement: Buyer details and SMTP settings stay out of stored data
The buyer's name and email and the SMTP settings SHALL be read from the environment, only by a send that needs
them. They SHALL NOT be written to the watchlist, and SHALL appear only in a send's own output and message.

#### Scenario: check needs no buyer details
- **WHEN** the buyer's details are not configured and the buyer runs `check`, `bought`, `due` or `report`
- **THEN** the command works normally

#### Scenario: Watchlist after a claim send
- **WHEN** a claim has been sent
- **THEN** the watchlist holds no name or email address
