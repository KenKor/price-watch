// `price-watch check` end to end through the CLI, against page variants served by a fake fetch.
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NOTICE_PHRASES, SHOP_A_URL, shopAPage, shopsDir, testCli } from "./support/cli-env.ts";

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-12-01", paid_price: 329, order_number: "A-1000001" };

describe("check, day by day for a purchase on 2026-12-01", () => {
  const claimed = [{ shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-15" }];
  // day: what the page answers, then the expected watch, claims and line.
  const days: Array<[string, string | number, Record<string, unknown>, unknown[], RegExp]> = [
    ["2026-12-01", shopAPage("€ 329.00"), { state: "watching", last_price: 329, last_checked: "2026-12-01" }, [], /^shop-a  A-MON27  watching  329\.00 EUR$/],
    ["2026-12-02", 404, { state: "stale", last_price: 329, last_checked: "2026-12-01" }, [], /^shop-a  A-MON27  stale  no reading: HTTP 404$/],
    ["2026-12-03", shopAPage("€ 329.00"), { state: "watching", last_checked: "2026-12-03" }, [], /watching  329\.00 EUR$/],
    ["2026-12-04", shopAPage("€ 329.00", (p) => p.replace('data-sku="A-MON27"', 'data-sku="A-MON28"')), { state: "stale", last_checked: "2026-12-03" }, [], /stale  no reading: page is not for A-MON27$/],
    ["2026-12-05", shopAPage("€ 309.00", (p) => p.replace('id="stock"', 'id="sold-out"')), { state: "watching", last_price: 309, last_checked: "2026-12-05" }, [], /watching  309\.00 EUR, out of stock$/],
    ["2026-12-06", shopAPage("price on request"), { state: "stale", last_price: 309 }, [], /stale  no reading: price text is not a price$/],
    ["2026-12-07", shopAPage("€ 329.00"), { state: "watching" }, [], /watching  329\.00 EUR$/],
    ["2026-12-08", shopAPage("€ 339.00"), { state: "watching", last_price: 339 }, [], /watching  339\.00 EUR$/],
    ["2026-12-09", shopAPage("€ 329.00"), { state: "watching" }, [], /watching/],
    ["2026-12-10", shopAPage("€ 329.00"), { state: "watching" }, [], /watching/],
    ["2026-12-11", shopAPage("$ 299.00"), { state: "stale", last_price: 329 }, [], /stale  no reading: price is not in EUR$/],
    ["2026-12-12", shopAPage("€ 329.00"), { state: "watching" }, [], /watching/],
    ["2026-12-13", shopAPage("€ 329.00"), { state: "watching" }, [], /watching/],
    ["2026-12-14", shopAPage("€ 329.00"), { state: "watching", last_price: 329 }, [], /watching  329\.00 EUR$/],
    ["2026-12-15", shopAPage("€ 309.00"), { state: "watching", last_price: 309, last_checked: "2026-12-15" }, claimed, /^shop-a  A-MON27  watching  309\.00 EUR; claim drafted for order A-1000001$/],
    ["2026-12-16", shopAPage("€ 289.00"), { state: "dropped", last_price: 289, last_checked: "2026-12-16" }, claimed, /^shop-a  A-MON27  dropped  289\.00 EUR$/],
  ];

  it("moves the watch, drafts the claim on the last day, and keeps it drafted after", async () => {
    const cli = testCli();
    cli.writeList({ watches: [watch], purchases: [purchase], claims: [] });
    for (const [today, page, expectedWatch, expectedClaims, line] of days) {
      cli.page = page;
      const { code, out } = await cli.run(["check"], today);
      const list = cli.readList();
      expect({ today, code }).toEqual({ today, code: 0 });
      expect({ today, watch: list.watches[0] }).toMatchObject({ today, watch: expectedWatch });
      expect({ today, claims: list.claims }).toEqual({ today, claims: expectedClaims });
      expect(out, today).toMatch(line);
      expect(out.split("\n"), today).toHaveLength(1);
      for (const phrase of NOTICE_PHRASES) expect(out.toLowerCase(), today).not.toContain(phrase.toLowerCase());
      for (const phrase of NOTICE_PHRASES) expect(cli.listText().toLowerCase(), today).not.toContain(phrase.toLowerCase());
    }
    expect(cli.requests).toEqual(days.map(() => SHOP_A_URL));
  });
});

describe("check", () => {
  it("says nothing is due, takes no readings and leaves the watchlist unchanged", async () => {
    const cli = testCli({ today: "2026-12-03" });
    cli.writeList({ watches: [{ ...watch, last_checked: "2026-12-03", last_price: 329 }], purchases: [], claims: [] });
    const before = cli.listText();
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
    expect(cli.requests).toEqual([]);
    expect(cli.listText()).toBe(before);
  });

  it("says nothing is due on a missing watchlist and does not create one", async () => {
    const cli = testCli();
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
    expect(() => cli.listText()).toThrow(/ENOENT/);
  });

  it("records a failed and a good reading in one run, and exits 0", async () => {
    const cli = testCli();
    cli.writeList({ watches: [watch, { ...watch, product: "A-MON28" }], purchases: [], claims: [] });
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(0);
    expect(out.split("\n")).toEqual([
      "shop-a  A-MON27  watching  329.00 EUR",
      "shop-a  A-MON28  stale  no reading: page is not for A-MON28",
    ]);
    expect(cli.readList().watches.map((w: { state: string }) => w.state)).toEqual(["watching", "stale"]);
    expect(cli.requests).toEqual([SHOP_A_URL]);
  });

  it("does not check a gone watch, even without its shop file", async () => {
    const cli = testCli();
    cli.writeList({ watches: [{ ...watch, shop: "shop-z", state: "gone" }], purchases: [], claims: [] });
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("fails clearly on a watch for a shop without a shop file", async () => {
    const cli = testCli();
    cli.writeList({ watches: [{ ...watch, shop: "shop-z" }], purchases: [], claims: [] });
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
    expect(cli.requests).toEqual([]);
  });

  it("fails cleanly, naming the field, when a shop file has a selector that does not parse", async () => {
    const dir = shopsDir({ "shop-a": { held: true } });
    const file = join(dir, "shop-a.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace('selector: "#price"', 'selector: "#price["'));
    const cli = testCli({ shopsDir: dir });
    cli.writeList({ watches: [watch], purchases: [], claims: [] });
    const before = cli.listText();
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-a\.yaml: price\.selector is not a valid CSS selector/);
    expect(cli.requests).toEqual([]);
    expect(cli.listText()).toBe(before);
  });

  it("fails and names the claim when a claim names no recorded purchase", async () => {
    const cli = testCli();
    cli.writeList({ watches: [watch], purchases: [], claims: [{ shop: "shop-a", order_number: "A-9", state: "drafted" }] });
    const { code, out } = await cli.run(["check"]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-a order A-9/);
  });
});
