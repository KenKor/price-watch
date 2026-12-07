import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";

interface Setup {
  today?: string;
  watches?: unknown[];
  purchases?: unknown[];
  claims?: unknown[];
  shopsDir?: string;
  argv?: string[];
  /** Leaves the watchlist file out instead of writing one. */
  noFile?: boolean;
  /** The watchlist file's exact text, written instead of `watches`, `purchases` and `claims`. */
  text?: string;
}

/** Runs `report` on a hand-written watchlist in a temporary directory, against shops/ by default. */
async function report(setup: Setup = {}) {
  const { today = "2026-12-07", watches = [], purchases = [], claims = [], shopsDir = "shops", argv = ["report"] } = setup;
  const dir = mkdtempSync(join(tmpdir(), "pw-report-"));
  const watchlistPath = join(dir, "watchlist.json");
  if (!setup.noFile) writeFileSync(watchlistPath, setup.text ?? JSON.stringify({ watches, purchases, claims }));
  const lines: string[] = [];
  const env: CliEnv = { watchlistPath, shopsDir, today, print: (line) => lines.push(line) };
  const code = await main(argv, env);
  return { code, lines, watchlistPath };
}

// The PRD's worked example: shop A (14-day window), target 299, bought 2026-11-25 at 329.00.
const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-25" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

/** A purchase at shop A on `date` with order number `order`, and its claim in `claimState` when given. */
function bought(date: string, order: string, claimState?: string) {
  const p = { ...purchase, date, order_number: order };
  const c = claimState === undefined ? [] : [{ ...claim, order_number: order, state: claimState }];
  return { purchase: p, claims: c };
}

/** The purchases and claims of several `bought` results, as `report` takes them. */
function lists(all: ReturnType<typeof bought>[]) {
  return { purchases: all.map((b) => b.purchase), claims: all.flatMap((b) => b.claims) };
}

/** The lines of one section: those after `heading` up to the next line that does not start with two spaces. */
function section(lines: string[], heading: string): string[] {
  const start = lines.indexOf(heading);
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => !l.startsWith("  "));
  return end === -1 ? rest : rest.slice(0, end);
}

/** A shops directory holding shop A's file with another window length. */
function shopsWithWindow(days: number): string {
  const dir = mkdtempSync(join(tmpdir(), "pw-shops-"));
  const text = readFileSync("shops/shop-a.yaml", "utf8");
  const changed = text.replace(/window_days: 14\b/, `window_days: ${days}`);
  expect(changed).not.toBe(text);
  writeFileSync(join(dir, "shop-a.yaml"), changed);
  return dir;
}

describe("report", () => {
  it("prints the PRD's 2026-12-07 sample", async () => {
    // The PRD's sample without its `Window closed, not sent:` section, which ticket #17 adds.
    const { code, lines } = await report({
      watches: [{ ...watch, last_checked: "2026-12-06", last_price: 279 }],
      purchases: [purchase],
      claims: [claim],
    });
    expect(lines).toEqual([
      "2026-12-07 report",
      "Claims closing within 3 days:",
      "  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-09",
      "Stale watches:",
      "  none",
      "Purchases in their window without a claim: 0",
    ]);
    expect(code).toBe(0);
  });

  it("lists claims closing today and in two days, not in three", async () => {
    // Shop A's 14-day window: bought 11-23, 11-25, 11-26 are claimable until 12-07, 12-09, 12-10.
    const all = [bought("2026-11-23", "A-1", "drafted"), bought("2026-11-25", "A-2", "drafted"), bought("2026-11-26", "A-3", "drafted")];
    const { lines } = await report(lists(all));
    expect(section(lines, "Claims closing within 3 days:")).toEqual([
      "  shop-a  A-MON27  order A-1  drafted 2026-12-02  claimable until 2026-12-07",
      "  shop-a  A-MON27  order A-2  drafted 2026-12-02  claimable until 2026-12-09",
    ]);
  });

  it("does not list a claim whose window has closed", async () => {
    // Bought 11-22: claimable until 12-06, the day before today.
    const { purchase: p, claims } = bought("2026-11-22", "A-1", "drafted");
    const { lines } = await report({ purchases: [p], claims });
    expect(section(lines, "Claims closing within 3 days:")).toEqual(["  none"]);
  });

  it("lists only drafted claims", async () => {
    const states = ["sent", "refunded", "refused", "expired"];
    const all = states.map((state, i) => bought("2026-11-23", `A-${i}`, state));
    const { lines } = await report(lists(all));
    expect(section(lines, "Claims closing within 3 days:")).toEqual(["  none"]);
  });

  it("takes the window from the shop file", async () => {
    // A 7-day window: bought 12-02, claimable until 12-09. With shop A's 14 days it would be 12-16.
    const { purchase: p, claims } = bought("2026-12-02", "A-1", "drafted");
    const { lines } = await report({ purchases: [p], claims, shopsDir: shopsWithWindow(7) });
    expect(section(lines, "Claims closing within 3 days:")).toEqual([
      "  shop-a  A-MON27  order A-1  drafted 2026-12-02  claimable until 2026-12-09",
    ]);
  });

  it("leaves out a drafted date the claim does not have", async () => {
    // Bought 11-24: claimable until 12-08, tomorrow.
    const { purchase: p } = bought("2026-11-24", "A-1");
    const { lines } = await report({ purchases: [p], claims: [{ shop: "shop-a", order_number: "A-1", state: "drafted" }] });
    expect(section(lines, "Claims closing within 3 days:")).toEqual([
      "  shop-a  A-MON27  order A-1  claimable until 2026-12-08",
    ]);
  });

  it("shows a stale watch with its last good check", async () => {
    // The PRD's 12-04: the check failed with HTTP 503, so last_checked stays 12-03; 12-09 is not within 3 days.
    const { lines } = await report({
      today: "2026-12-04",
      watches: [{ ...watch, state: "stale", last_checked: "2026-12-03", last_price: 289 }],
      purchases: [purchase],
      claims: [claim],
    });
    expect(section(lines, "Claims closing within 3 days:")).toEqual(["  none"]);
    expect(section(lines, "Stale watches:")).toEqual(["  shop-a  A-MON27  last good check 2026-12-03"]);
  });

  it("shows a stale watch that was never checked", async () => {
    const { lines } = await report({ watches: [{ ...watch, state: "stale" }] });
    expect(section(lines, "Stale watches:")).toEqual(["  shop-a  A-MON27  never checked"]);
  });

  it("lists only stale watches", async () => {
    const states = ["watching", "dropped", "alerted", "gone"];
    const { lines } = await report({
      watches: states.map((state) => ({ ...watch, state, last_checked: "2026-12-06", last_price: 289 })),
    });
    expect(section(lines, "Stale watches:")).toEqual(["  none"]);
  });

  it("counts purchases in their window that have no claim", async () => {
    const all = [
      bought("2026-11-30", "A-1"), // in its window, no claim: counted
      bought("2026-11-23", "A-2"), // last claimable day is today: counted
      bought("2026-11-20", "A-3"), // window closed 2026-12-04
      bought("2026-12-01", "A-4", "sent"), // has a claim
      bought("2026-12-08", "A-5"), // bought after today
      bought("2026-12-07", "A-6"), // bought today: counted
    ];
    const { lines } = await report(lists(all));
    expect(lines.at(-1)).toBe("Purchases in their window without a claim: 3");
  });

  it("fails clearly on a purchase for a shop without a shop file", async () => {
    const { code, lines, watchlistPath } = await report({ purchases: [{ ...purchase, shop: "shop-z" }] });
    expect(lines).toEqual([`${watchlistPath}: a purchase names shop "shop-z", which has no shop file in shops/`]);
    expect(code).toBe(1);
  });

  it("reports a broken watchlist and prints no report", async () => {
    const { code, lines, watchlistPath } = await report({ watches: [{ ...watch, state: "drafted" }] });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(new RegExp(`^${watchlistPath}: watches\\[0\\]\\.state `));
    expect(code).toBe(1);
  });

  it("ignores extra arguments", async () => {
    const setup = { watches: [watch], purchases: [purchase], claims: [claim] };
    const plain = await report(setup);
    const extra = await report({ ...setup, argv: ["report", "--bogus", "x"] });
    expect(extra.lines).toEqual(plain.lines);
    expect(extra.code).toBe(0);
  });

  it("reports nothing on an empty watchlist and creates no file", async () => {
    const { code, lines, watchlistPath } = await report({ noFile: true });
    expect(lines).toEqual([
      "2026-12-07 report",
      "Claims closing within 3 days:",
      "  none",
      "Stale watches:",
      "  none",
      "Purchases in their window without a claim: 0",
    ]);
    expect(code).toBe(0);
    expect(existsSync(watchlistPath)).toBe(false);
  });

  it("leaves the watchlist file as it was", async () => {
    // Hand-written, with spacing and a field no saved watchlist would keep, so any rewrite shows.
    const text = `{"watches": [${JSON.stringify(watch)}],\n "purchases": [${JSON.stringify(purchase)}],\n "claims": [${JSON.stringify({ ...claim, note: "by hand" })}]}\n`;
    const shopsDir = shopsWithWindow(10);
    const shopText = readFileSync(join(shopsDir, "shop-a.yaml"), "utf8");
    const { code, watchlistPath } = await report({ text, shopsDir });
    expect(code).toBe(0);
    expect(readFileSync(watchlistPath, "utf8")).toBe(text);
    expect(readFileSync(join(shopsDir, "shop-a.yaml"), "utf8")).toBe(shopText);
  });

  it("keeps watchlist order within a section", async () => {
    // Claimable until 12-09, then 12-07: listed as written, not by date.
    const claims = [bought("2026-11-25", "A-2", "drafted"), bought("2026-11-23", "A-1", "drafted")];
    const watches = [
      { ...watch, product: "A-MON28", state: "stale", last_checked: "2026-12-05" },
      { ...watch, state: "stale", last_checked: "2026-12-01" },
    ];
    const { lines } = await report({ ...lists(claims), watches });
    expect(section(lines, "Claims closing within 3 days:")).toEqual([
      "  shop-a  A-MON27  order A-2  drafted 2026-12-02  claimable until 2026-12-09",
      "  shop-a  A-MON27  order A-1  drafted 2026-12-02  claimable until 2026-12-07",
    ]);
    expect(section(lines, "Stale watches:")).toEqual([
      "  shop-a  A-MON28  last good check 2026-12-05",
      "  shop-a  A-MON27  last good check 2026-12-01",
    ]);
  });
});
