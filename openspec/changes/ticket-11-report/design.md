# Design

## Context

See proposal.md for the why. On this branch, `src/cli.ts` has `due`, a stub `check` and `send`. It
gets today from `localDate` and injects `today`, `print`, `watchlistPath` and `shopsDir` through
`CliEnv`. `due` loads every shop file with `loadShops` and matches watches to shops by `name`.
`src/watchlist.ts` has `loadWatchlist`, `addDays` and `isCalendarDate`.

The report needs the watchlist model from ticket #7: a `purchases` list, claims that name their
purchase by `(shop, order_number)`, and the last-claimable-date helper (`lastClaimable` in the PRD).
None of that is on this branch yet (see proposal.md, Requires). Apply this change after #7's.

## Goals / Non-Goals

**Goals:**
- Build the report as a pure function of watchlist, shops and today, so tests need no CLI plumbing
  beyond `main()` and a temporary watchlist.
- Reuse #7's date and window helpers; add no second definition of "last claimable" or "in window".

**Non-Goals:**
- The `Window closed, not sent:` section (#17).
- Prices in the report, sorting other than watchlist order, or any output format other than text.
- Any change to how the watchlist is loaded or validated.

## Decisions

### 1. The PRD's sample is reproduced without the `Window closed, not sent:` lines

The ticket asks for the PRD's 2026-12-07 sample "exactly", and also says the `Window closed, not
sent:` section is a separate ticket (#17). The sample contains that section (`Window closed, not
sent:` and `  none`). This change prints the sample without those two lines. #17 inserts the section
between the claims and the stale watches, and its test then asserts the full sample.

Alternative considered: always print `Window closed, not sent:` with `  none`. Rejected: until #17
lands, a drafted claim past its window would be reported as `none`, which is false, and the claim
would be lost money (decision 1).

**This decision needs the reviewer's agreement**, because it reads one acceptance criterion of the
ticket differently from its words.

### 2. `src/report.ts` holds a pure `reportLines(watchlist, shops, today): string[]`

`cli.ts` loads the watchlist and the shops, checks that every purchase names a known shop, calls
`reportLines`, and prints each line. `REPORT_DAYS = 3` is exported from `src/report.ts`; the
upper bound of the claims section is `addDays(today, REPORT_DAYS - 1)`.

Alternative considered: build the report inside `cli.ts` beside `due`. Rejected: `cli.ts` grows with
each command, and #17 adds a section here; a module of its own keeps the report's rules in one place.

### 3. Shop lookup: every purchase must name a known shop

A purchase's window comes from its shop file, so the report cannot judge a purchase without one.
`report` fails the way `due` does for a watch with no shop file, with
`<watchlist path>: a purchase names shop "<shop>", which has no shop file in <shops dir>/`. It checks
every purchase, not only those whose window might be open, because "might be open" needs the window.
Claims are covered through their purchase (#7 makes every claim name an existing purchase). Watches
need no shop for the report: the stale section prints only fields of the watch itself.

Alternative considered: skip a purchase with no shop file. Rejected: a silently skipped purchase is a
claim the person never hears about.

### 4. Small output choices the PRD leaves open

- A `stale` watch with no `last_checked` prints `never checked`, the words `due` uses.
- A drafted claim with no `drafted` date leaves out that field rather than printing a placeholder.
- Arguments after `report` are ignored, as `due` ignores them. `report` cannot send, so there is no
  mistyped-flag risk of the kind `send` refuses.
- A purchase dated after today is not in its window (`purchase.date <= today`), matching the check
  rule the PRD gives for drafting (Check, step 7).

## Risks / Trade-offs

- [#7 not built on this branch] → The tasks start with a gate that fails fast if `purchases` and the
  last-claimable helper are missing, rather than building a second model here.
- [Spec conflict at archive] → #9 (`check`) also modifies "Commands that do not work yet". Archive in
  merge order, and rebase this delta on whatever the living spec says by then.
- [Sample drifts from the PRD] → The sample test is written as a literal block of lines copied from
  the PRD minus the two #17 lines, so a later PRD edit shows up as a diff, not a silent pass.
