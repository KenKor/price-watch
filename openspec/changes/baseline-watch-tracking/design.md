# Design

## Context

See proposal.md for why. This change writes no code; the "design" is how the baseline was taken and
what it chose to record. The specs were written from `src/watchlist.ts`, `src/cli.ts`, `src/send.ts`
and the `check_every` reading in `src/shop.ts` on branch `openspec-brownfield` at `ccb9c52`, checked
against `test/watchlist.test.ts` and `test/cli.test.ts` (all 35 tests in the suite pass). Behaviour no
test covers was confirmed by a throwaway script outside the repo that called `loadWatchlist` and
`main` with temporary watchlists and shop directories; that script is not part of the change.

## Goals / Non-Goals

**Goals:**
- Every requirement matches what the code does today, including what it does not do yet.
- Every scenario names the test that covers it, or says `Covered by: none`, so the uncovered
  behaviour is visible to the ticket that next changes it.

**Non-Goals:**
- Adding the missing tests. A scenario marked `Covered by: none` is a fact about today, not a task.
- Describing shop files in general (`src/shop.ts`, `test/shop.test.ts`, `test/shop-a-page.test.ts`).
  They appear only where `due` or `send` depends on them. A shop-file baseline is a separate change.
- Describing what the PRD plans (`check`, alerts, claims, `bought`, report). Those arrive as ticket
  changes with their own deltas.

## Decisions

**Two capabilities: `watch-tracking` and `send-guard`.** The watchlist and `due` share one subject,
the watches and when to check them. The send guard is a rule over every outward send, alerts and
claims alike, and its later tickets (channels, the kill switch, D-4's confirmed send) change it
without touching the watchlist. Alternative: one `watch-tracking` capability holding all four parts,
as the request groups them. Rejected because the guard would then be owned by a capability whose name
says nothing about sending, and ticket deltas for sending would land in it.

**`check` and the usage line live in `watch-tracking`.** `check` is the command that will move watch
states; recording that it does nothing yet belongs next to the states it will change. The usage line
rides along rather than getting a capability of its own.

**"Not yet" is written as behaviour.** "Nothing writes the watchlist", "states and dates are taken as
written", "no channel sends yet" and "`dry_run` does not change `send`" are requirements, not notes.
A ticket that adds writing, transitions or a channel then has to MODIFY or REMOVE them, which makes
the change in behaviour visible in its delta.

**Coverage as a line in each scenario.** `- Covered by: <file> › <describe> › <test>` uses vitest's
own names so a reader can find the test with a search. Validation accepts the extra bullet.

**Shop files are matched by their `name` field.** The code keys shops by the `name` inside the file,
not the file's name, though the watch's field comment says "the shop file's name". The spec records
what the code does.

## Risks / Trade-offs

- [A requirement describes the code wrongly] → tasks 1 and 2 re-check every requirement and its cited
  test against the code before the change is archived.
- [Behaviour left out of the spec is later read as undefined] → the gaps below are recorded here
  instead, so a ticket can decide what they should be:
  - A watchlist read error other than a missing file (a directory, no permission) and a missing
    shops directory are not handled: the command ends with an uncaught Node error rather than a
    message and exit code 1. A shop file that is not valid YAML ends the same way; that case is in
    the spec ("due loads every shop file first"), since review on #37 held that a baseline records
    what the code does, crashes included. These two are not in the spec yet.
  - A shop's `check_every` may be any positive whole number of days. When a watch's `last_checked`
    plus that interval passes 275760-09-13, the latest date JavaScript can hold (from 2026-12-02,
    99,979,212 days or more), `due` ends with an uncaught `RangeError: Invalid time value`. Up to
    that point the spec holds; past 9999-12-31 the watch is listed as due (see "Watches due for a
    price check"). Found by the pr-reviewer gate on #37; kept out of the spec beside the two above.
  - The watchlist comment says the buyer's name and email are not stored there, but nothing rejects
    them: unknown fields are accepted (see "States and dates are taken as written").
  - GLOSSARY.md says a dry run "shows what would go out"; today's dry run only says nothing was sent,
    because there is nothing to show.
  - GLOSSARY.md says a purchase has at most one claim; the watchlist does not enforce it.

## Migration Plan

None: no code or data changes. Archive this change before any ticket's change, so the ticket deltas
apply to `openspec/specs/watch-tracking/` and `openspec/specs/send-guard/`.
