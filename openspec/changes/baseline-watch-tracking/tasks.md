# Tasks

No code changes. Every task is a check; a check that fails is fixed in the spec, not in the code.

## 1. Check watch-tracking against the code

- [x] 1.1 Check the watchlist requirements (location, shape, watch fields, claim fields, calendar dates, broken watchlist, taken as written, nothing writes) against `src/watchlist.ts` and the `due` path in `src/cli.ts`; verify by reading each requirement beside the lines it describes and correcting any requirement that disagrees
- [x] 1.2 Check the `due` requirements (due rule, local today, known shop, what it prints) and the commands-not-yet requirement against `src/cli.ts`, `dueWatches` and `addDays` in `src/watchlist.ts`, and `checkEveryDays` in `src/shop.ts`; verify the same way
- [x] 1.3 Check every `Covered by:` test in `specs/watch-tracking/spec.md` exists under that name and asserts what the scenario says; verify with `npx vitest run test/watchlist.test.ts test/cli.test.ts --reporter=verbose` and a search for each cited test name
- [x] 1.4 Check every `Covered by: none` in `specs/watch-tracking/spec.md` is true; verify by searching `test/` for an assertion on that behaviour and finding none

## 2. Check send-guard against the code

- [x] 2.1 Check the send-guard requirements against `src/send.ts` and the `send` case in `src/cli.ts`, including that `send` reads neither the watchlist nor shop files and ignores `dry_run`; verify by reading each requirement beside the lines it describes
- [x] 2.2 Check every `Covered by:` line in `specs/send-guard/spec.md`, named tests and `none` alike; verify with `npx vitest run test/cli.test.ts --reporter=verbose` and a search of `test/`

## 3. Whole-change checks

- [x] 3.1 Verify the suite is green and the types check: `npm test` and `npm run lint` both pass
- [x] 3.2 Verify the change is valid: `openspec validate baseline-watch-tracking --strict` reports it valid
- [x] 3.3 Verify no code changed: `git status --porcelain` and `git diff ccb9c52 --stat` (the commit this change was proposed on) show changes only under `openspec/changes/baseline-watch-tracking/`

## Workflow follow-up

- Review with `/code-review` and open the PR with `/pr`.
- After the PR merges, archive with `/opsx:archive` before archiving or applying any ticket's change,
  then verify `openspec/specs/watch-tracking/spec.md` and `openspec/specs/send-guard/spec.md` exist
  with their Purpose sections.
