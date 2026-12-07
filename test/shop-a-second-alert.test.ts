import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { loadWatchlist } from "../src/watchlist.ts";
import { type Answer, WATCH, answering, noDriver, noSmtp, pageAt } from "./helpers.ts";

// Reported by the owner: one price drop at shop A sent two alerts. The alert for 289.00 went out on
// 2026-12-03 and the watch became `alerted`. On 12-04 shop A's page answered HTTP 503, so the watch
// went `stale`. On 12-05 the price was still 289.00, the watch went `dropped` again, and the next
// confirmed `send alerts` emailed the same drop a second time. The expected outcome below is the
// owner's report as a test; what `check` should do instead is not decided yet.
describe("price-watch check, shop A's page fails between two readings of the same drop", () => {
  // Skipped, parked in hospital: https://github.com/KenKor/price-watch/issues/33
  // This expectation contradicts decision 7 in docs/prds/implemented/watch-shop-a.md (a stale spell
  // between two prices below target causes a second alert). The owner has not decided yet whether to
  // amend decision 7. Un-skip once #33 is resolved.
  it.skip("does not make an alerted watch dropped again when the price has not changed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "second-alert-"));
    const watchlistPath = join(dir, "watchlist.json");
    const alerted = { ...WATCH, state: "alerted", last_checked: "2026-12-03", last_price: 289 };
    writeFileSync(watchlistPath, JSON.stringify({ watches: [alerted], purchases: [], claims: [] }));
    const check = (today: string, answer: Answer) => {
      const env: CliEnv = {
        watchlistPath,
        shopsDir: "shops",
        projectDir: dir,
        today,
        print: () => {},
        fetch: answering(answer),
        vars: {},
        smtp: noSmtp,
        formDriver: noDriver,
      };
      return main(["check"], env);
    };

    await check("2026-12-04", { status: 503 });
    expect(loadWatchlist(watchlistPath).watches[0].state).toBe("stale");
    await check("2026-12-05", pageAt("€ 289.00"));

    expect(loadWatchlist(watchlistPath).watches[0].state).toBe("alerted");
  });
});
