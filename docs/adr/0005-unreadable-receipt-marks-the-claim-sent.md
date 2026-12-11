# A claim is marked sent once submit is clicked, even when no receipt can be read

`send claim` marks the claim `sent` and saves the watchlist right after it clicks submit, before it
reads the receipt (`src/cli.ts`). If no reference matching `reference_pattern` can be read, the claim
stays `sent` with no reference, and the command prints a loud warning to check with the shop by hand.
It exits non-zero. A failure before the click leaves the claim `drafted`. We did this because after
the click the shop may already have the claim. We would rather miss a reference than risk sending
the same claim twice: a duplicate is a second request about money that cannot be taken back. A
missing reference is visible and can be fixed by hand.

From `docs/prds/completed/watch-shop-a.md`, decision 20.

## Consequences

A `sent` claim without a `reference` is expected, not a bug. Do not "repair" it by setting it back
to `drafted` or sending it again.
