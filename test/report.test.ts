// `price-watch report`: the report-spec scenarios through the CLI.
import { describe, expect, it } from "vitest";
import { testCli } from "./support/cli-env.ts";

// Shop A's window is 14 days: a purchase dated 2026-12-01 has its last claimable day on 2026-12-15.
const purchase = (order: string, date: string, product = "A-MON27") => ({
  shop: "shop-a",
  product,
  date,
  paid_price: 329,
  order_number: order,
});
const drafted = (order: string) => ({ shop: "shop-a", order_number: order, state: "drafted", drafted: "2026-12-05" });
const watch = (product: string, more: Record<string, unknown> = {}) => ({
  shop: "shop-a",
  product,
  target_price: 299,
  state: "watching",
  added: "2026-12-01",
  ...more,
});

async function report(today: string, list: Record<string, unknown>) {
  const cli = testCli({ today });
  cli.writeList({ watches: [], purchases: [], claims: [], ...list });
  const before = cli.listText();
  const result = await cli.run(["report"]);
  expect(cli.listText()).toBe(before);
  expect(cli.requests).toEqual([]);
  return { ...result, lines: result.out.split("\n") };
}

describe("report: drafted claims closing soon", () => {
  it("lists a claim whose last claimable day is today", async () => {
    const { code, lines } = await report("2026-12-15", { purchases: [purchase("A-1", "2026-12-01")], claims: [drafted("A-1")] });
    expect(code).toBe(0);
    expect(lines).toEqual([
      "Closing soon:",
      "  shop-a  order A-1  A-MON27  last claimable day 2026-12-15",
      "0 purchases are still in their window with no claim.",
    ]);
  });

  it("lists a claim by its last claimable day moved off a weekend", async () => {
    // 14 days after 2026-12-05 is Saturday 2026-12-19, which moves to Monday 2026-12-21.
    const { lines } = await report("2026-12-19", { purchases: [purchase("A-1", "2026-12-05")], claims: [drafted("A-1")] });
    expect(lines).toEqual([
      "Closing soon:",
      "  shop-a  order A-1  A-MON27  last claimable day 2026-12-21",
      "0 purchases are still in their window with no claim.",
    ]);
  });

  it("lists a claim whose last claimable day is two days away", async () => {
    const { lines } = await report("2026-12-13", { purchases: [purchase("A-1", "2026-12-01")], claims: [drafted("A-1")] });
    expect(lines[0]).toBe("Closing soon:");
  });

  it("does not list a claim whose last claimable day is three days away", async () => {
    const { lines } = await report("2026-12-12", { purchases: [purchase("A-1", "2026-12-01")], claims: [drafted("A-1")] });
    expect(lines).toEqual(["Nothing to act on."]);
  });

  it("lists the soonest first", async () => {
    const { lines } = await report("2026-12-14", {
      purchases: [purchase("A-2", "2026-12-02"), purchase("A-1", "2026-12-01"), purchase("A-3", "2026-12-02", "A-MON28")],
      claims: [drafted("A-2"), drafted("A-1"), { ...drafted("A-3"), state: "sent" }],
    });
    expect(lines.slice(0, 3)).toEqual([
      "Closing soon:",
      "  shop-a  order A-1  A-MON27  last claimable day 2026-12-15",
      "  shop-a  order A-2  A-MON27  last claimable day 2026-12-16",
    ]);
  });
});

describe("report: drafted claims past their window", () => {
  it("lists a claim whose last claimable day was yesterday", async () => {
    const { lines } = await report("2026-12-16", { purchases: [purchase("A-1", "2026-12-01")], claims: [drafted("A-1")] });
    expect(lines).toEqual([
      "Past their window (set the outcome in the watchlist):",
      "  shop-a  order A-1  A-MON27  last claimable day 2026-12-15",
      "0 purchases are still in their window with no claim.",
    ]);
  });

  it("does not list a claim whose outcome is set", async () => {
    const { lines } = await report("2026-12-20", {
      purchases: [purchase("A-1", "2026-12-01")],
      claims: [{ ...drafted("A-1"), state: "expired" }],
    });
    expect(lines).toEqual(["Nothing to act on."]);
  });
});

describe("report: stale watches", () => {
  it("lists each stale watch with the date of its last good reading, or never", async () => {
    const { lines } = await report("2026-12-10", {
      watches: [watch("A-MON27", { state: "stale", last_checked: "2026-12-08", last_price: 329 }), watch("A-MON28", { state: "stale" }), watch("A-MON29")],
    });
    expect(lines).toEqual([
      "Stale watches (their last reading failed):",
      "  shop-a  A-MON27  last good reading 2026-12-08",
      "  shop-a  A-MON28  last good reading never",
      "0 purchases are still in their window with no claim.",
    ]);
  });
});

describe("report: unclaimed purchases", () => {
  it("ends with a count of purchases in their window without a claim", async () => {
    const { lines } = await report("2026-12-10", {
      purchases: [purchase("A-1", "2026-12-01"), purchase("A-2", "2026-12-05"), purchase("A-3", "2026-11-01"), purchase("A-4", "2026-12-02")],
      claims: [{ ...drafted("A-4"), state: "sent" }],
    });
    expect(lines).toEqual(["2 purchases are still in their window with no claim."]);
  });

  it("says 1 purchase in the singular", async () => {
    const { lines } = await report("2026-12-10", { purchases: [purchase("A-1", "2026-12-01")] });
    expect(lines).toEqual(["1 purchase is still in its window with no claim."]);
  });

  it("says there is nothing to act on when every section is empty and the count is 0", async () => {
    const { code, out } = await report("2026-12-10", { watches: [watch("A-MON27")] });
    expect(code).toBe(0);
    expect(out).toBe("Nothing to act on.");
  });
});

describe("report: all sections", () => {
  it("prints the sections in order and the count last", async () => {
    const { lines } = await report("2026-12-16", {
      watches: [watch("A-MON27", { state: "stale" })],
      purchases: [purchase("A-1", "2026-12-01"), purchase("A-2", "2026-12-02"), purchase("A-3", "2026-12-10")],
      claims: [drafted("A-1"), drafted("A-2")],
    });
    expect(lines).toEqual([
      "Closing soon:",
      "  shop-a  order A-2  A-MON27  last claimable day 2026-12-16",
      "Past their window (set the outcome in the watchlist):",
      "  shop-a  order A-1  A-MON27  last claimable day 2026-12-15",
      "Stale watches (their last reading failed):",
      "  shop-a  A-MON27  last good reading never",
      "1 purchase is still in its window with no claim.",
    ]);
  });
});
