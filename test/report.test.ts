import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { noDriver, noFetch, noSmtp, tempDir } from "./helpers.ts";

/** Runs `report` on `today` against a hand-written watchlist and shop A's real shop file. */
async function report(today: string, watchlist: object) {
  const projectDir = tempDir();
  const watchlistPath = join(projectDir, "watchlist.json");
  writeFileSync(watchlistPath, JSON.stringify(watchlist));
  const lines: string[] = [];
  const env: CliEnv = { watchlistPath, shopsDir: "shops", projectDir, today, print: (line) => lines.push(line), fetch: noFetch, vars: {}, smtp: noSmtp, formDriver: noDriver };
  const code = await main(["report"], env);
  return { code, lines, watchlistPath };
}

// The PRD's worked example: shop A (window_days 14), target 299, bought 2026-11-25 at 329.00, so the
// purchase is claimable until 2026-12-09.
const watch = {
  shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-25",
  last_checked: "2026-12-06", last_price: 279,
};
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

describe("report", () => {
  it("reproduces the PRD's 2026-12-07 sample", async () => {
    const { code, lines } = await report("2026-12-07", { watches: [watch], purchases: [purchase], claims: [claim] });
    expect(code).toBe(0);
    expect(lines.join("\n")).toBe(
      [
        "2026-12-07 report",
        "Claims closing within 3 days:",
        "  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09",
        "Window closed, not sent:",
        "  none",
        "Stale watches:",
        "  none",
        "Purchases in their window without a claim: 0",
      ].join("\n"),
    );
  });

  // Purchases of 2026-11-23, 11-25 and 11-26 at shop A are claimable until 12-07, 12-09 and 12-10.
  // One of 2026-11-22 would end on Sunday 12-06, which moves to Monday 12-07 (D-5), so it closes today too.
  it.each([
    ["today", "2026-11-23", "2026-12-07", true],
    ["today + 2", "2026-11-25", "2026-12-09", true],
    ["today + 3", "2026-11-26", "2026-12-10", false],
    // Changed under docs/prds/implemented/watch-shop-a.md, plan item 12 (D-5: a Sunday last claimable day moves to Monday); was ["yesterday", "2026-11-22", "2026-12-06", false].
    ["today", "2026-11-22", "2026-12-07", true],
  ])("on 2026-12-07, a drafted claim claimable until %s is listed: %s", async (_when, date, until, listed) => {
    const bought = { ...purchase, date };
    const { lines } = await report("2026-12-07", { watches: [watch], purchases: [bought], claims: [claim] });
    const line = `  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until ${until}`;
    if (listed) expect(lines).toContain(line);
    else expect(lines.slice(1, 3)).toEqual(["Claims closing within 3 days:", "  none"]);
  });

  it("shows a stale watch with its last good check, as on 2026-12-04 after the HTTP 503", async () => {
    // The worked example's 12-04: the 503 left the watch stale and `last_checked` at 12-03.
    const stale = { ...watch, state: "stale", last_checked: "2026-12-03", last_price: 289 };
    const { lines } = await report("2026-12-04", { watches: [stale], purchases: [purchase], claims: [claim] });
    expect(lines.join("\n")).toBe(
      [
        "2026-12-04 report",
        "Claims closing within 3 days:",
        "  none",
        "Window closed, not sent:",
        "  none",
        "Stale watches:",
        "  shop-a  A-MON27  last good check 2026-12-03",
        "Purchases in their window without a claim: 0",
      ].join("\n"),
    );
  });

  it("says a stale watch that never had a good check was never checked", async () => {
    const stale = { ...watch, state: "stale", last_checked: undefined, last_price: undefined };
    const { lines } = await report("2026-12-04", { watches: [stale] });
    expect(lines).toContain("  shop-a  A-MON27  never checked");
  });

  it("lists only stale watches", async () => {
    const others = ["watching", "dropped", "alerted", "gone"].map((state) => ({ ...watch, state }));
    const { lines } = await report("2026-12-04", { watches: others });
    expect(lines.slice(5, 7)).toEqual(["Stale watches:", "  none"]);
  });

  it("counts purchases in their window with no claim, not closed windows or claimed purchases", async () => {
    // On 2026-12-07 at shop A (window_days 14):
    const purchases = [
      { ...purchase, order_number: "A-1000001" }, // claimed (drafted): not counted
      { ...purchase, order_number: "A-1000002", date: "2026-11-23" }, // until 12-07, today: counted
      { ...purchase, order_number: "A-1000003", date: "2026-12-07" }, // bought today: counted
      // Changed under docs/prds/implemented/watch-shop-a.md, plan item 12 (D-5); was "until 12-06, closed: not counted".
      { ...purchase, order_number: "A-1000004", date: "2026-11-22" }, // until 12-07 (Sunday 12-06 moves to Monday, D-5), today: counted
      { ...purchase, order_number: "A-1000005", date: "2026-11-30" }, // claimed (refused): not counted
      { ...purchase, order_number: "A-1000006", date: "2026-12-08" }, // dated tomorrow, not open yet: not counted
    ];
    const claims = [claim, { ...claim, order_number: "A-1000005", state: "refused" }];
    const { lines } = await report("2026-12-07", { watches: [watch], purchases, claims });
    // Changed under docs/prds/implemented/watch-shop-a.md, plan item 12 (D-5: A-1000004 is now open until 12-07); was 2.
    expect(lines.at(-1)).toBe("Purchases in their window without a claim: 3");
  });

  it("lists only drafted claims, not a claim already sent", async () => {
    const sent = { ...claim, state: "sent", sent: "2026-12-05" };
    const { lines } = await report("2026-12-07", { watches: [watch], purchases: [purchase], claims: [sent] });
    expect(lines.slice(1, 3)).toEqual(["Claims closing within 3 days:", "  none"]);
  });

  // The ticket's example: bought 2026-11-20 at shop A (window_days 14), so claimable until 2026-12-04;
  // the claim was drafted 2026-12-02 and never sent.
  const closedPurchase = { ...purchase, order_number: "A-1000002", date: "2026-11-20" };
  const closedClaim = { ...claim, order_number: "A-1000002" };
  const closedLine = "  shop-a  A-MON27  order A-1000002  drafted 2026-12-02  claimable until 2026-12-04";

  it("lists a drafted claim whose window closed the day before under `Window closed, not sent:`", async () => {
    const { lines } = await report("2026-12-05", { watches: [watch], purchases: [closedPurchase], claims: [closedClaim] });
    expect(lines.join("\n")).toBe(
      [
        "2026-12-05 report",
        "Claims closing within 3 days:",
        "  none",
        "Window closed, not sent:",
        closedLine,
        "Stale watches:",
        "  none",
        "Purchases in their window without a claim: 0",
      ].join("\n"),
    );
  });

  it("still lists a drafted claim past its window the next day, until its state is set by hand", async () => {
    const { lines } = await report("2026-12-06", { watches: [watch], purchases: [closedPurchase], claims: [closedClaim] });
    expect(lines.slice(3, 5)).toEqual(["Window closed, not sent:", closedLine]);
  });

  it("lists every drafted claim past its window, not just the first", async () => {
    // Bought 2026-11-19 at shop A: claimable until 2026-12-03.
    const earlier = { ...closedPurchase, order_number: "A-1000003", date: "2026-11-19" };
    const earlierClaim = { ...closedClaim, order_number: "A-1000003" };
    const { lines } = await report("2026-12-05", {
      watches: [watch], purchases: [closedPurchase, earlier], claims: [closedClaim, earlierClaim],
    });
    expect(lines.slice(3, 6)).toEqual([
      "Window closed, not sent:",
      closedLine,
      "  shop-a  A-MON27  order A-1000003  drafted 2026-12-02  claimable until 2026-12-03",
    ]);
  });

  it.each(["expired", "sent", "refunded", "refused"])("no longer lists a claim past its window once its state is %s", async (state) => {
    const handled = { ...closedClaim, state };
    const { lines } = await report("2026-12-06", { watches: [watch], purchases: [closedPurchase], claims: [handled] });
    expect(lines.slice(3, 5)).toEqual(["Window closed, not sent:", "  none"]);
  });

  it("keeps a claim on its last claimable day in the 3-day list, not under `Window closed, not sent:`", async () => {
    const { lines } = await report("2026-12-04", { watches: [watch], purchases: [closedPurchase], claims: [closedClaim] });
    expect(lines.slice(1, 5)).toEqual(["Claims closing within 3 days:", closedLine, "Window closed, not sent:", "  none"]);
  });

  it("leaves the watchlist file byte for byte as it was", async () => {
    const stale = { ...watch, state: "stale", last_checked: "2026-12-03" };
    // On 12-07, A-1000001 is closing soon and A-1000002's window has closed: both sections have a line.
    const watchlist = { watches: [stale], purchases: [purchase, closedPurchase], claims: [claim, closedClaim] };
    const { lines, watchlistPath } = await report("2026-12-07", watchlist);
    expect(lines).toContain(closedLine);
    // Written by hand as compact JSON; a save would rewrite it indented.
    expect(readFileSync(watchlistPath, "utf8")).toBe(JSON.stringify(watchlist));
  });

  it("fails clearly on a purchase at a shop without a shop file", async () => {
    const { code, lines } = await report("2026-12-07", { purchases: [{ ...purchase, shop: "shop-z" }] });
    expect(code).toBe(1);
    expect(lines.join("\n")).toMatch(/purchase names shop "shop-z", which has no shop file/);
  });

  it("is in the usage line", async () => {
    const lines: string[] = [];
    const env: CliEnv = {
      watchlistPath: "unused.json", shopsDir: "shops", projectDir: tempDir(), today: "2026-12-07",
      print: (line) => lines.push(line), fetch: noFetch, vars: {}, smtp: noSmtp, formDriver: noDriver,
    };
    expect(await main(["frobnicate"], env)).toBe(2);
    expect(lines.join("\n")).toMatch(/usage: price-watch <.*\breport\b.*>/);
  });
});
