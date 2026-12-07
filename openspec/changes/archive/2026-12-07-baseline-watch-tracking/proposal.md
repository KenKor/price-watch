Ticket: none (baseline change: records existing behaviour before any ticket's change)
PRD: none. The ticket changes that follow come from `docs/prds/reviewed/watch-shop-a.md` (#7 to #18).

# Proposal

## Why

Watch tracking has code and tests on this branch but no living spec. The ticket changes from the
watch-shop-a PRD will change this behaviour, and each needs a spec to write its delta against. This
change records what the code does today, checked against the code and its tests, so that those deltas
show what they actually change.

## What Changes

- No code changes. The change only adds specs that describe current behaviour.
- Records the watchlist file: where it is read from, what a watch and a claim hold, which states and
  dates are allowed, and how a broken watchlist is reported.
- Records the `due` command: which watches are due for a check on a given day, and what it prints.
- Records the send guard on `send`: a dry run unless `--confirm`, refusing unknown flags, and nothing
  sent in either mode.
- Records what the code does not do yet, as behaviour: nothing writes the watchlist, states and dates
  are taken as written with no transitions or cross-checks, `check` is not implemented, and the shop
  file's `dry_run` (kill switch) is not consulted by `send`.
- Each scenario cites the test that covers it, or says no test does.

## Capabilities

### New Capabilities

- `watch-tracking`: the watchlist (watches and claims, their states and dates, how it is loaded and
  validated) and the `due` command that picks the watches due for a price check.
- `send-guard`: the rule that every outward send is a dry run unless the command carries `--confirm`,
  as the `send` command applies it today.

### Modified Capabilities

None. There are no living specs yet.

## Impact

- New files under `openspec/changes/baseline-watch-tracking/` only; archiving creates
  `openspec/specs/watch-tracking/spec.md` and `openspec/specs/send-guard/spec.md`.
- Code described, not changed: `src/watchlist.ts`, `src/cli.ts` (`due`, `check`, `send`, usage),
  `src/send.ts`, and the `check_every` reading in `src/shop.ts`.
- Tests cited, not changed: `test/watchlist.test.ts`, `test/cli.test.ts`.
- Must be archived before any ticket's change (CLAUDE.md, Spec layer).
