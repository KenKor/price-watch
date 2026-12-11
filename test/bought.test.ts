import { chmodSync, copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { type Purchase, type Watch, type Watchlist, loadWatchlist } from "../src/watchlist.ts";
import { noDriver, noFetch, noSmtp, tempDir } from "./helpers.ts";

/** A shops directory with shop A and a copy of it named shop-b. */
function shopsAandB(): string {
  const shopsDir = tempDir("pw-shops-");
  copyFileSync("shops/shop-a.yaml", join(shopsDir, "shop-a.yaml"));
  writeFileSync(join(shopsDir, "shop-b.yaml"), readFileSync("shops/shop-a.yaml", "utf8").replace("name: shop-a", "name: shop-b"));
  return shopsDir;
}

// Order numbers here are made up.
async function bought(args: string[], start?: Partial<Watchlist>, env: Partial<CliEnv> = {}) {
  const dir = tempDir("pw-bought-");
  const watchlistPath = join(dir, "watchlist.json");
  const written = start === undefined ? undefined : JSON.stringify({ watches: [], purchases: [], claims: [], ...start });
  if (written !== undefined) writeFileSync(watchlistPath, written);
  const lines: string[] = [];
  const print = (line: string) => lines.push(line);
  const code = await main(["bought", ...args], {
    watchlistPath,
    shopsDir: "shops",
    projectDir: dir,
    today: "2026-11-25",
    print,
    fetch: noFetch,
    vars: {},
    smtp: noSmtp,
    formDriver: noDriver,
    ...env,
  });
  return { code, out: lines.join("\n"), list: () => loadWatchlist(watchlistPath), watchlistPath, written };
}

const purchase: Purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const watch: Watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-20" };

describe("bought", () => {
  it("records the purchase and prints its last claimable date", async () => {
    const { code, out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--date", "2026-11-25"]);
    expect(code).toBe(0);
    expect(out).toContain("purchase A-1000001 recorded; claimable until 2026-12-09");
    expect(list().purchases).toEqual([purchase]);
  });

  it("leaves a watchlist the buyer restricted to 0600 at 0600", async () => {
    const dir = tempDir("pw-bought-");
    const watchlistPath = join(dir, "watchlist.json");
    writeFileSync(watchlistPath, JSON.stringify({ watches: [watch], purchases: [], claims: [] }));
    chmodSync(watchlistPath, 0o600);
    const { code } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"], undefined, {
      watchlistPath,
    });
    expect(code).toBe(0);
    expect(loadWatchlist(watchlistPath).purchases).toEqual([purchase]);
    expect(statSync(watchlistPath).mode & 0o777).toBe(0o600);
  });

  it("records the purchase on its --date and counts the window from it", async () => {
    const { out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--date", "2026-11-20"]);
    expect(out).toContain("purchase A-1000001 recorded; claimable until 2026-12-04");
    expect(list().purchases).toEqual([{ ...purchase, date: "2026-11-20" }]);
  });

  it("records the purchase on today's date when --date is left out", async () => {
    const { out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"], undefined, {
      today: "2026-12-01",
    });
    expect(out).toContain("purchase A-1000001 recorded; claimable until 2026-12-15");
    expect(list().purchases).toEqual([{ ...purchase, date: "2026-12-01" }]);
  });

  it("records the same order number at another shop", async () => {
    const args = ["shop-b", "B-MON27", "--paid", "329.00", "--order", "A-1000001"];
    const { code, list } = await bought(args, { purchases: [purchase] }, { shopsDir: shopsAandB() });
    expect(code).toBe(0);
    expect(list().purchases.map((p) => [p.shop, p.order_number])).toEqual([
      ["shop-a", "A-1000001"],
      ["shop-b", "A-1000001"],
    ]);
  });

  it("creates a watch at its own shop when only another shop watches the same product", async () => {
    const args = ["shop-b", "A-MON27", "--paid", "329.00", "--order", "B-2000001"];
    const { code, out, list } = await bought(args, { watches: [watch] }, { shopsDir: shopsAandB() });
    expect(code).toBe(0);
    expect(out).toContain("watch created with target 329.00 (the price paid; no --target given)");
    expect(list().watches).toEqual([
      watch,
      { shop: "shop-b", product: "A-MON27", target_price: 329, state: "watching", added: "2026-11-25" },
    ]);
  });

  it("creates a watch for its own product when the shop only watches another product", async () => {
    const args = ["shop-a", "A-KBD01", "--paid", "49.00", "--order", "A-1000002"];
    const { out, list } = await bought(args, { watches: [watch] });
    expect(out).toContain("watch created with target 49.00 (the price paid; no --target given)");
    expect(list().watches.map((w) => [w.shop, w.product])).toEqual([
      ["shop-a", "A-MON27"],
      ["shop-a", "A-KBD01"],
    ]);
  });

  it("is in the usage line", async () => {
    const lines: string[] = [];
    const code = await main([], {
      watchlistPath: "unused.json",
      shopsDir: "shops",
      projectDir: tempDir(),
      today: "2026-11-25",
      print: (l) => lines.push(l),
      fetch: noFetch,
      vars: {},
      smtp: noSmtp,
      formDriver: noDriver,
    });
    expect(code).toBe(2);
    expect(lines.join("\n")).toMatch(/usage: price-watch <.*\bbought <shop> <product> --paid <price> --order <n>/);
  });

  it("creates a watch with the price paid as its target when there is none and no --target", async () => {
    const { out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"]);
    expect(out).toContain("watch created with target 329.00 (the price paid; no --target given)");
    expect(list().watches).toEqual([
      { shop: "shop-a", product: "A-MON27", target_price: 329, state: "watching", added: "2026-11-25" },
    ]);
  });

  it("creates a watch with --target as its target and says so", async () => {
    const { out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--target", "279.00"]);
    expect(out).toContain("watch created with target 279.00");
    expect(out).not.toContain("the price paid");
    expect(list().watches.map((w) => w.target_price)).toEqual([279]);
    expect(list().purchases).toEqual([purchase]);
  });

  it("keeps an existing watch as it is and records the purchase", async () => {
    const { code, out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"], { watches: [watch] });
    expect(code).toBe(0);
    expect(out).not.toContain("watch created");
    expect(list().watches).toEqual([watch]);
    expect(list().purchases).toEqual([purchase]);
  });

  it("reports a differing --target as not applied, keeps the target and records the purchase", async () => {
    const args = ["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--target", "279.00"];
    const { code, out, list } = await bought(args, { watches: [watch] });
    expect(code).toBe(0);
    expect(out).toContain("watch for A-MON27 exists with target 299.00; --target 279.00 not applied");
    expect(list().watches).toEqual([watch]);
    expect(list().purchases).toEqual([purchase]);
  });

  it("says nothing about a --target equal to the existing watch's target", async () => {
    const args = ["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--target", "299"];
    const { out } = await bought(args, { watches: [watch] });
    expect(out).not.toContain("not applied");
  });

  it("records the purchase for a gone watch, keeps it gone and warns that it will not be checked", async () => {
    const gone: Watch = { ...watch, state: "gone" };
    const { code, out, list } = await bought(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"], { watches: [gone] });
    expect(code).toBe(0);
    expect(out).toContain("watch for A-MON27 is gone; this purchase will not be checked for price protection");
    expect(list().watches).toEqual([gone]);
    expect(list().purchases).toEqual([purchase]);
  });

  it("refuses a duplicate order number for the same shop and leaves the watchlist unchanged", async () => {
    const args = ["shop-a", "A-KBD01", "--paid", "49.00", "--order", "A-1000001"];
    const { code, out, watchlistPath, written } = await bought(args, { watches: [watch], purchases: [purchase] });
    expect(code).toBe(1);
    expect(out).toContain("a purchase with shop-a order number A-1000001 already exists");
    expect(out).not.toContain("claimable until");
    expect(readFileSync(watchlistPath, "utf8")).toBe(written);
  });

  describe("refuses, writing nothing", () => {
    /** Malformed arguments exit 2 with usage, like `send`; refused values exit 1. */
    async function refused(args: string[], code = 1) {
      const result = await bought(args);
      expect(result.code).toBe(code);
      expect(result.out).not.toContain("claimable until");
      expect(existsSync(result.watchlistPath)).toBe(false);
      return result.out;
    }

    it.each(['A"MON27', "A\\MON27"])("a product %j, which the shop's product page cannot be matched to", async (product) => {
      const out = await refused(["shop-a", product, "--paid", "329.00", "--order", "A-1000001"]);
      expect(out).toContain(`refusing product ${JSON.stringify(product)}: a product cannot contain " or \\`);
      expect(out).toContain("nothing was recorded");
    });

    it("a shop with no shop file", async () => {
      const out = await refused(["shop-z", "A-MON27", "--paid", "329.00", "--order", "A-1000001"]);
      expect(out).toContain(`no shop file for "shop-z" in shops/`);
    });

    it.each(["abc", "-5", "329.001", "1e3", "329,00", " 329"])("a --paid of %j, which is not a price", async (paid) => {
      const out = await refused(["shop-a", "A-MON27", "--paid", paid, "--order", "A-1000001"]);
      expect(out).toContain(`--paid must be a price, such as 329.00, got ${JSON.stringify(paid)}`);
    });

    it("a --target that is not a price", async () => {
      const out = await refused(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--target", "cheap"]);
      expect(out).toContain(`--target must be a price, such as 329.00, got "cheap"`);
    });

    it.each(["2026-02-30", "25-11-2026", "yesterday"])("a --date of %j, which is not a calendar date", async (date) => {
      const out = await refused(["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--date", date]);
      expect(out).toContain(`--date must be a calendar date, YYYY-MM-DD, got ${JSON.stringify(date)}`);
    });

    it.each([
      [["shop-a", "A-MON27", "--order", "A-1000001"], "--paid is required"],
      [["shop-a", "A-MON27", "--paid", "329.00"], "--order is required"],
      [["shop-a", "--paid", "329.00", "--order", "A-1000001"], "needs <shop> <product>"],
      [["shop-a", "A-MON27", "extra", "--paid", "329.00", "--order", "A-1000001"], "needs <shop> <product>"],
      [["shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--targt", "279.00"], "unknown flag --targt"],
      [["shop-a", "A-MON27", "--paid", "329.00", "--order"], "--order needs a value"],
      [["shop-a", "A-MON27", "--paid", "329.00", "--order", "--date", "2026-11-25"], "--order needs a value"],
      [["shop-a", "A-MON27", "--paid", "329.00", "--paid", "319.00", "--order", "A-1000001"], "--paid is given twice"],
      [["shop-a", "A-MON27", "--paid", "329.00", "--order", ""], "--order needs a value"],
      [["shop-a", "A-MON27", "--paid", "", "--order", "A-1000001"], "--paid needs a value"],
      [["shop-a", "", "--paid", "329.00", "--order", "A-1000001"], "<product> is empty"],
    ])("malformed arguments %j", async (args, reason) => {
      const out = await refused(args, 2);
      expect(out).toContain(reason);
      expect(out).toContain("usage: price-watch bought <shop> <product> --paid <price> --order <n>");
    });
  });
});
