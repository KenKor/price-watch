# A shop file's `dry_run: true` is a kill switch that overrides `--confirm`

When a shop file says `dry_run: true`, every send for that shop is a dry run, even a confirmed send
with `--confirm` and the marker. The kill switch is checked in `guardedSend` (`src/send.ts`). We did
this so a shop can stay dry while its claim form or receipt is unproven, whatever flags someone
types. Turning a shop live means editing its shop file to `dry_run: false`, a separate step the human
approves and does.

From `docs/prds/completed/watch-shop-a.md`, decision 21.

## Consequences

- One flag covers both alerts and claims for a shop, so setting it to `false` turns both on at once.
  To make alerts live while claims stay dry, a second flag would have to be added.
- This answers a different question from ADR-0001. The marker is the human approving one send. The
  kill switch says whether a shop may be sent to at all. Either one can be revisited without the
  other.
