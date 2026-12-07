# send-guard Specification

## Purpose

Makes every outward send, an alert or a claim, a dry run unless the human confirms it on that one
command, so nothing leaves price-watch by mistake.

## Requirements

### Requirement: A send is a dry run unless confirmed
`send` without `--confirm` SHALL be a dry run: it SHALL send nothing, print
"Dry run: nothing was sent. A real send needs --confirm." and exit with code 0.

#### Scenario: send without --confirm
- **WHEN** `send` runs with no arguments
- **THEN** it prints that this is a dry run and nothing was sent, and exits with code 0
- Covered by: `test/cli.test.ts` › send › sends nothing without --confirm and says so

### Requirement: No channel sends yet
`send --confirm` SHALL send nothing, because no channel can send yet. It SHALL print
"No channel can send yet: nothing was sent." and exit with code 1. Repeating `--confirm` SHALL make no
difference.

#### Scenario: send --confirm
- **WHEN** `send --confirm` runs
- **THEN** it prints that nothing was sent and exits with code 1
- Covered by: `test/cli.test.ts` › send › sends nothing with --confirm either, because no channel sends yet

#### Scenario: --confirm given twice
- **WHEN** `send --confirm --confirm` runs
- **THEN** it behaves as `send --confirm`
- Covered by: none

### Requirement: Unknown send flags are refused
`send` SHALL accept only `--confirm`. Any other argument SHALL be refused, not read as a dry run: it
SHALL print "send takes only --confirm; refusing: <the other arguments>. Nothing was sent." and exit
with code 1, even when `--confirm` is also given.

#### Scenario: Mistyped flag
- **WHEN** `send --confrim` runs
- **THEN** it prints a refusal naming `--confrim` and saying nothing was sent, and exits with code 1
- Covered by: `test/cli.test.ts` › send › refuses a mistyped flag rather than reading it as a dry run

#### Scenario: Unknown flag beside --confirm
- **WHEN** `send --confirm --x` runs
- **THEN** it refuses, naming `--x`, and exits with code 1
- Covered by: none

### Requirement: send does not read the watchlist or shop files
`send` SHALL NOT read the watchlist or any shop file. A shop file's `dry_run` setting (the kill switch)
is read and validated as part of the shop file but SHALL NOT change what `send` does: there are no
alerts or claims to send yet.

#### Scenario: Shop file with dry_run false
- **WHEN** a shop file sets `dry_run: false` and `send --confirm` runs
- **THEN** `send` behaves exactly as without that shop file: nothing is sent, exit code 1
- Covered by: none

#### Scenario: Broken watchlist
- **WHEN** the watchlist is not valid JSON and `send` runs
- **THEN** `send` behaves as it does with a valid watchlist
- Covered by: none
