# Spec Delta

## MODIFIED Requirements

### Requirement: Commands that do not work yet
`check` SHALL print that it is not implemented yet and exit with code 1, without reading the watchlist
or any shop. A missing or unknown command SHALL print the usage line
`usage: price-watch <due | check | report | send [--confirm]>` and exit with code 2.

#### Scenario: check
- **WHEN** `check` runs
- **THEN** it prints "check is not implemented yet." and exits with code 1
- Covered by: `test/cli.test.ts` › check and unknown commands › says check is not implemented yet

#### Scenario: Unknown command
- **WHEN** `frobnicate` runs
- **THEN** it prints the usage line and exits with code 2
- Covered by: `test/cli.test.ts` › check and unknown commands › prints usage for an unknown command

#### Scenario: No command
- **WHEN** price-watch runs with no arguments
- **THEN** it prints the usage line and exits with code 2
- Covered by: none

#### Scenario: Usage names report
- **WHEN** `frobnicate` runs
- **THEN** it prints exactly `usage: price-watch <due | check | report | send [--confirm]>`
- Covered by: `test/cli.test.ts` › check and unknown commands › names report in the usage line
