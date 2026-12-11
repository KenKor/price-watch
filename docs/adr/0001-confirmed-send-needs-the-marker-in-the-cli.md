# A confirmed send needs the human's marker, checked and used up by the CLI

A confirmed send needs both `--confirm` and the marker `.price-watch/confirmed`. The CLI itself
checks the marker and deletes it just before it sends (`guardedSend`, `src/send.ts`): one marker, one
send. The human creates the marker even in their own terminal. We did this because a claim nobody
approved cannot be unsent. The hook `.claude/hooks/deny-outward-send.sh` sees only an agent's tool
calls, and its pattern catches `npx price-watch send …` but misses `node bin/price-watch.js send …`. A
gate in the hook alone would leave a way for an agent to send with `--confirm` and nothing else. Each
send command sends one batch of alerts or exactly one claim, so one approval means one claim.

From `docs/prds/completed/watch-shop-a.md`, D-4 and decision 19.

## Considered options

- **`--confirm` alone is the human's approval; the marker gates agents only.** Rejected: an agent
  that starts the CLI a way the hook does not match sends without anyone approving it.
- **Typed confirmation** ("type the order number"). Rejected: an agent can pipe the answer in, so it
  stops no agent and only gets in the way of scripted sends.
- **Refuse unless stdin is a terminal.** Rejected: an agent can use a pseudo-terminal, and it breaks
  the human's scripted sends.

## Consequences

- A dry run, a refusal, and a confirmed send that the kill switch turns into a dry run (ADR-0002)
  all leave the marker in place. A send that fails after the marker is deleted does not get it back:
  the human creates a new one to retry. Run every check that can refuse before `guardedSend`, so a
  refusal never uses up the approval.
- The hook still requires the marker for an agent's command. It still deletes the marker when it
  allows curl, wget, mail or a raw-socket write, because nothing else uses the marker up for those.
