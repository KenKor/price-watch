# alerts Specification

## Purpose

Tells the buyer, by email, which watched products have dropped below their target price, with one alert per
crossing below the target and only on a confirmed send.

## Requirements

### Requirement: send alerts sends one email for all pending alerts
`price-watch send alerts` SHALL gather every `dropped` watch at a shop that is not held into one email to the
buyer's address, sent over SMTP. Each watch SHALL appear as: shop, product, last price, target price, date of
the reading and the product page's URL.

#### Scenario: Two dropped watches
- **WHEN** two watches at released shops are `dropped` and the buyer runs `send alerts --confirm`
- **THEN** one email listing both is sent, and both watches become `alerted`

#### Scenario: Nothing pending
- **WHEN** no watch is `dropped`
- **THEN** the command says there are no alerts to send, sends nothing and exits 0

### Requirement: Watches at held shops stay dropped
A `dropped` watch at a held shop SHALL be listed in the output as a dry run, SHALL be left out of the email,
and SHALL stay `dropped`.

#### Scenario: Only held shops
- **WHEN** every `dropped` watch is at shop-a and shop-a is held
- **THEN** the output shows what the alert would say, marked as a dry run, no email is sent, and the watches
  stay `dropped`

#### Scenario: Held and released shops
- **WHEN** one `dropped` watch is at a held shop and one at a released shop, and the send is confirmed
- **THEN** the email lists only the released shop's watch, which becomes `alerted`; the other stays `dropped`

### Requirement: An alert carries no purchase or buyer data
The alert email and its dry-run output SHALL NOT contain order numbers or prices paid. The buyer's address
SHALL appear only as the recipient.

#### Scenario: Watch with a purchase
- **WHEN** a dropped watch's product has a purchase recorded
- **THEN** the alert does not mention the purchase's order number or price paid

### Requirement: A failed email changes nothing
When the SMTP server refuses or cannot be reached, or the SMTP settings or buyer's address are missing,
`send alerts` SHALL leave every watch `dropped` and exit non-zero.

#### Scenario: SMTP unreachable
- **WHEN** a confirmed `send alerts` cannot connect to the SMTP server
- **THEN** the command fails, says the email was not sent, and every watch stays `dropped`
