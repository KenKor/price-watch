# Tasks

## 1. Move a weekend last day to Monday

- [x] 1.1 In `test/check.test.ts`, "the claim window": change "does not move a last day that falls on a
  weekend" so that a purchase dated 2026-12-05 (14 days later is Saturday 2026-12-19) has last claimable
  day 2026-12-21, open on 2026-12-21 and closed on 2026-12-22. Add tests for a purchase dated 2026-12-06
  (Sunday 2026-12-20 → 2026-12-21), for a purchase dated 2026-12-11 whose last day stays Friday 2026-12-25,
  and for a purchase dated Saturday 2026-12-05 whose window is open on 2026-12-05. Verify `npm test` fails
  on the weekend cases only
- [x] 1.2 In `src/claim.ts`, make `lastClaimableDay` move a Saturday by two days and a Sunday by one, using
  the UTC weekday of the date `addDays` returns, and update its doc comment ("No weekend shift"). Verify the
  1.1 tests pass and `npm run lint` is clean
- [x] 1.3 Add a test in `test/check.test.ts`, "drafting claims", that a drop on Monday 2026-12-21 drafts a
  claim for a purchase dated 2026-12-05, and one in `test/report.test.ts` that on 2026-12-19 a drafted claim
  for that purchase is listed as closing soon with last claimable day 2026-12-21. Verify both pass
- [x] 1.4 Update the rule in the docs: `README.md` ("A weekend doesn't move it.") says a last day on a
  Saturday or Sunday moves to the following Monday and public holidays don't move it; the `GLOSSARY.md`
  entry **Claim window** says the same. Verify `npm test` passes, including `test/readme.test.ts`

## 2. Integration check

- [x] 2.1 Run `npm test` and `npm run lint` on the whole branch and verify both pass; check with
  `grep -rn -i weekend src test README.md GLOSSARY.md` that no text still says a weekend doesn't move
  the last day

## Workflow follow-up

- Review with `/code-review`, then `/pr`.
- Archive with `/opsx:archive`, which merges the `claims` delta into `openspec/specs/claims/spec.md`.
