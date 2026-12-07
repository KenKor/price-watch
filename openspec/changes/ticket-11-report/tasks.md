# Tasks

Work each group test-first with `/tdd`. Test names are the `Covered by:` names in the specs.

## 1. Gate on #7

- [ ] 1.1 Confirm #7's watchlist model is on the branch: `Watchlist` has `purchases`, a claim names its purchase by `(shop, order_number)`, and `src/watchlist.ts` exports the last-claimable-date helper; verify by reading `src/watchlist.ts` and running `npm test` green. If any is missing, stop and tell the user: this change does not build the model

## 2. Report core

- [ ] 2.1 Create `src/report.ts` with `REPORT_DAYS = 3` and `reportLines(watchlist, shops, today)` printing the header, the claims section, the stale section and the count; verify with `test/report.test.ts` › report › prints the PRD's 2026-12-07 sample, asserting the exact lines from the spec
- [ ] 2.2 Claims section: drafted only, `today <= lastClaimable <= addDays(today, REPORT_DAYS - 1)`, window from the shop file, drafted date left out when absent; verify with the tests "lists claims closing today and in two days, not in three", "does not list a claim whose window has closed", "lists only drafted claims", "takes the window from the shop file" and "leaves out a drafted date the claim does not have"
- [ ] 2.3 Stale section: `stale` watches only, `last good check <date>` or `never checked`; verify with "shows a stale watch with its last good check" (the PRD's 12-04 example), "shows a stale watch that was never checked" and "lists only stale watches"
- [ ] 2.4 Count line: purchases with `date <= today <= lastClaimable` and no claim in any state; verify with "counts purchases in their window that have no claim" (the five-purchase scenario, expecting 2)

## 3. Command line

- [ ] 3.1 Add the `report` case to `main` in `src/cli.ts`: load the watchlist and every shop file, fail with exit 1 on a purchase whose shop has no shop file, print `reportLines`, exit 0; verify with "fails clearly on a purchase for a shop without a shop file", "reports a broken watchlist and prints no report", "ignores extra arguments" and "reports nothing on an empty watchlist and creates no file"
- [ ] 3.2 Verify `report` writes nothing: "leaves the watchlist file as it was" compares the file's bytes before and after
- [ ] 3.3 Add `report` to `USAGE` in `src/cli.ts`; verify with `test/cli.test.ts` › check and unknown commands › names report in the usage line, and that "prints usage for an unknown command" still passes unchanged

## 4. Whole-change checks

- [ ] 4.1 Verify every `Covered by:` test named in `specs/report/spec.md` and `specs/watch-tracking/spec.md` exists under that name: `npx vitest run --reporter=verbose` and a search for each name
- [ ] 4.2 Verify the suite is green and the types check: `npm test` and `npm run lint`
- [ ] 4.3 Verify the change is valid: `openspec validate ticket-11-report --strict`

## Workflow follow-up

- Finish with `/code-review` and `/pr`; the PR body says `Closes #11` and goes through `--body-file`.
- After the PR merges, and after #7's change is archived, archive with `/opsx:archive` in merge order.
- #17 then adds `Window closed, not sent:` and makes the 2026-12-07 sample exact (design.md, decision 1).
