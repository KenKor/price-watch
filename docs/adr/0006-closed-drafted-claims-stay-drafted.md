# price-watch never sets a claim outcome; a drafted claim past its window stays drafted and is reported

Claim outcomes (`refunded`, `refused`, `expired`) are set only by the person, by editing
`watchlist.json`. No code writes them, not even `expired` when a window closes. A `drafted` claim whose
last claimable day has passed stays `drafted`. `report` lists it under `Window closed, not sent:` on
every run until the person sets a state (`src/report.ts`). `send claim` already refuses a closed
window, so only visibility is at stake. We did this because a missed claim is money lost, so it has
to stay visible until the person deals with it. Expiring it automatically would hide the loss.

From `docs/prds/completed/watch-shop-a.md`, D-1 and decision 22.

## Considered options

- **Expire it quietly** (`check` sets `expired`). Rejected: a claim the person meant to send lapses
  with no notice, and code would write a state that belongs to the person.
- **Expire it and report it once.** Rejected: "once" needs a new field or a time limit. A person who
  does not run `report` within that limit never sees it, so the claim is lost without a word, just
  later.

## Consequences

A `drafted` claim does not mean the claim can still be sent. Any code that counts `drafted` claims
as actionable (a "pending claims" count, a scheduler) must leave out those past their last claimable
day, and needs a test that proves it.
