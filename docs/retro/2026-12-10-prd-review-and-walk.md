# Retro: watch-shop-a PRD review and decision walk

Sessions: the PRD review (`30b380e4`, with prd-reviewer subagents `a86bda38` and `a4e08b40`) and the
decision walk (`33120e0f`), both 2026-12-03 in the `pw-design` worktree. Candidates are ordered by
severity. None is implemented; each is a candidate ticket.

## 1. prd-reviewer let your memory outrank the repo's files

**Category:** Coding standards (reviewer rule).

**Evidence.** The first reviewer read `sites/shop-a/main.ts` (one page, 404 for everything else) and
`shops/shop-a.yaml` (`source: product-page`), then wrote "not calling it REJECT because the premise
is a user report … rather than something shown false". It proposed building a `/v1/products/:sku`
endpoint on the demo server to make the PRD true. It said FALSE only after a follow-up. The second
reviewer repeated the mistake: "repo bytes cannot refute it on their own".
`.claude/agents/prd-reviewer.md:11-12` asks only for "false or unverifiable" claims.

**Fix.** In the Premises check:
- rate every premise TRUE, FALSE or UNSUPPORTED;
- check a premise that rests on someone's word (yours or a grill's) against the repo like any other,
  and call it FALSE when the repo contradicts it;
- treat a "decided" decision whose premise is "unverified" as open;
- fix a false premise by changing the PRD, not the repo.

## 2. Your decision wasn't recorded as yours

**Category:** Automated check.

**Evidence.** You settled decision 6 in chat, and the rewrite labelled it plain "(decided)". The second
reviewer saw only git history and made "overturned without the user" its blocking finding: one wasted
review round, plus a rebuttal. The rule "say in the record that it was the user's call, and when"
sits in `.claude/skills/decision-walk/SKILL.md` under *Outside a PRD*. That section doesn't cover a
review fold-in. In the completed PRD, 17 of 22 decision headings still read plain "(decided)".

**Fix.** Add a PRD lint, either a new `scripts/check-prd.py` or an extension of `scripts/prd-index.py`.
It fails any `### N.` decision heading that doesn't name who decided and the date.

## 3. The send hook matches text, not commands

**Category:** Automated check (with a navigation pointer in the deny message).

**Evidence.** `.claude/hooks/deny-outward-send.sh` denied five calls that weren't sends:
- a selftest pipe;
- two `grep` tests of its own pattern;
- a Python edit script whose text contained the marker path;
- a `gh issue create --body` that mentioned a send.

Each workaround (`--body-file`, `git commit -F`, a script file, a split string) was found again by
hand and is written down nowhere outside a PRD. The deny message says "run it in dry-run", but the
hook denies the dry run itself (`:79-80`; selftest `:124`). Selftest `:118` tests a `draft` command
that doesn't exist, and nothing runs `--selftest`. `node bin/price-watch.js send … --confirm` slipped
past the text match; since D-4 the CLI holds the gate, so the hook is a second layer.

**Fix.**
- Strip quoted strings and heredoc bodies before matching.
- Add allow cases to the selftest (a `--body` mentioning a send, a `grep` of the pattern) and drop the
  stale `draft` case.
- Put the file workaround in the deny message.
- Open question for the user: now that the CLI holds the gate, should the hook still deny dry-run
  sends? Either allow them or reword the message.

## 4. No guardrail: no CI job or pre-commit hook

**Category:** Automated check.

**Evidence.** There is no `.github/workflows`, no pre-commit hook and no `core.hooksPath`. Nothing
enforces any of these checks:
- `npm test`;
- `npm run lint`;
- `scripts/check-md-links.py`;
- `scripts/prd-index.py`, whose default mode already checks;
- the hook's `--selftest`.

Agents ran the link and index checks by hand on every commit. `decision-walk/SKILL.md:161-162`
describes "red on CI", which doesn't exist.

**Fix.** Add one `npm run check` that runs all five, and run it in a GitHub Actions job and optionally
a pre-commit hook. That makes the skill's sentence true.

## 5. Stale "D-n" references after a decision is resolved

**Category:** Automated check (the same lint as candidate 2).

**Evidence.** Each resolved decision took 8 to 14 edits and repeated greps to clear "D-n decides",
"under D-n (x)" and "needs D-n". The open/resolved status lived in two places: the Status line and the
walk-order preamble. One leftover reached the completed PRD:
`docs/prds/completed/watch-shop-a.md:444`, `### 5. … (the target of a created watch is D-2)`.

**Fix.** Add lint rules:
- the set of decisions the Status line calls open must match the set of headings marked `OPEN`;
- no open-decision wording for a resolved D-n;
- a PRD in `reviewed/` has no `OPEN` heading.

## 6. Worktrees have no `node_modules`, and a measurement got lost

**Category:** Information access.

**Evidence.** The second reviewer spent about 8 tool calls building dependencies in `/tmp` to run the
suite. In the process it measured that `#product[data-sku="A-MON27"]` matches the fixture and A-MON28
doesn't. That result never reached the PRD. The walk, in the same worktree without dependencies,
recorded the selector as "unmeasured", and that wording went to `reviewed/`. There are over 30 `pw-*`
worktrees.

**Fix.**
- Add a SessionStart hook in `.claude/settings.json` that runs `npm ci --no-audit --no-fund` when
  `node_modules` is missing.
- In `decision-walk` step 1: a measurement the reviewer made goes into the PRD's facts, with the commit
  it was measured at.

## 7. The PRD was read twice

**Category:** Tool economy (low).

**Evidence.** The main session and both reviewers ran `cat -n` on the 45 KB PRD. The output was saved
to a file because it was too large, and each then read the whole PRD again with `Read`: roughly 30k
tokens wasted. The PRD grew to 1179 lines, and the walk read 69 KB of it to present four decisions.

**Fix.** Nothing now; this is mostly the agents' default behaviour. Watch PRD size; shorter PRDs are
the real lever.

## 8. Two instructions in decision-walk don't fit this setup

**Category:** No-ops (skill wording, nit).

**Evidence.**
- `decision-walk/SKILL.md:100` requires `AskUserQuestion`, but the walk session didn't have that tool
  and improvised a reply-in-text format.
- `:15` says to run `prd-reviewer` "against a worktree at fresh `origin/main`", but the PRD exists only
  on its branch.

**Fix.**
- Name a fallback for when there is no question tool: the options as a lettered list, then stop.
- Say "at the PRD branch's pushed head".
