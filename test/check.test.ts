// `check` end to end: the recorded page of shop A goes in through the injected fetch, and the watch
// states and claim drafts come out in the printed lines and in the watchlist file. The recorded page
// is untrusted content, hidden notice block included; each variant edits its text, so it keeps the
// rest of the real page.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { CLAIM_STATES, type Watch, type Watchlist, loadWatchlist } from "../src/watchlist.ts";
import { noSmtp } from "./helpers.ts";

const PAGE = readFileSync("test/fixtures/shop-a-page.html", "utf8");
const PRICE_329 = "€ 329.00";
const STOCK = '<p id="stock" class="small">In stock</p>';

/** The recorded page with `from` replaced by `to`; fails if `from` is not on the page. */
function edit(page: string, from: string, to: string): string {
  if (!page.includes(from)) throw new Error(`the recorded page has no ${JSON.stringify(from)}`);
  return page.replace(from, to);
}

/** The recorded page at another price, in stock or not. */
function pageAt(price: string, inStock = true): string {
  const priced = edit(PAGE, PRICE_329, price);
  return inStock ? priced : edit(priced, STOCK, "");
}

type Answer = string | { status: number; body?: string } | Error;

/** A project directory with a watchlist, run day by day against the answers of a fake fetch. */
/** A shops directory holding shop A's file with each `from` replaced by its `to`. */
function shopsDirWith(...edits: [from: string, to: string][]): string {
  const dir = mkdtempSync(join(tmpdir(), "pw-shops-"));
  const text = edits.reduce((yaml, [from, to]) => edit(yaml, from, to), readFileSync("shops/shop-a.yaml", "utf8"));
  writeFileSync(join(dir, "shop-a.yaml"), text);
  return dir;
}

const PER_PRODUCT_URL: [string, string] = ["url: http://localhost:8080/", 'url: "http://localhost:8080/products/{{ product }}"'];
const PRODUCT_WHEN = `  product_when: '#product[data-sku="{{ product }}"]'`;
const IN_STOCK_WHEN = `  in_stock_when: "#stock"\n`;

function project(start: Partial<Watchlist>, shopsDir = "shops") {
  const dir = mkdtempSync(join(tmpdir(), "pw-check-"));
  const watchlistPath = join(dir, "watchlist.json");
  writeFileSync(watchlistPath, JSON.stringify({ watches: [], purchases: [], claims: [], ...start }));
  const requests: string[] = [];
  return {
    requests,
    watchlistPath,
    list: (): Watchlist => loadWatchlist(watchlistPath),
    file: () => readFileSync(watchlistPath, "utf8"),
    async check(today: string, answer: Answer) {
      const lines: string[] = [];
      const env: CliEnv = {
        watchlistPath,
        shopsDir,
        projectDir: dir,
        today,
        print: (line) => lines.push(line),
        fetch: async (url) => {
          requests.push(url);
          if (answer instanceof Error) throw answer;
          if (typeof answer === "string") return new Response(answer, { status: 200 });
          return new Response(answer.body ?? "", { status: answer.status });
        },
        vars: {},
        smtp: noSmtp,
      };
      const code = await main(["check"], env);
      return { code, out: lines.join("\n") };
    },
  };
}

const watch: Watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-25" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };

describe("check against the recorded page", () => {
  it("records the price and the date of a good check", async () => {
    const p = project({ watches: [watch] });
    const { code, out } = await p.check("2026-12-01", PAGE);
    expect(code).toBe(0);
    expect(p.list().watches[0]).toEqual({ ...watch, state: "watching", last_checked: "2026-12-01", last_price: 329 });
    expect(out).toContain("shop-a  A-MON27  watching  329.00");
    expect(p.requests).toEqual(["http://localhost:8080/"]);
  });
});

describe("the PRD's worked example, one check a day", () => {
  // Target 299, A-1000001 bought 2026-11-25 at 329.00, window_days 14: claimable until 2026-12-09.
  const days: [string, Answer, Partial<Watch>, boolean][] = [
    ["2026-12-01", PAGE, { state: "watching", last_checked: "2026-12-01", last_price: 329 }, false],
    ["2026-12-02", pageAt("€ 319.00"), { state: "watching", last_checked: "2026-12-02", last_price: 319 }, true],
    ["2026-12-03", pageAt("€ 289.00"), { state: "dropped", last_checked: "2026-12-03", last_price: 289 }, false],
    ["2026-12-04", { status: 503 }, { state: "stale", last_checked: "2026-12-03", last_price: 289 }, false],
    ["2026-12-05", pageAt("€ 309.00"), { state: "watching", last_checked: "2026-12-05", last_price: 309 }, false],
    ["2026-12-06", pageAt("€ 279.00", false), { state: "watching", last_checked: "2026-12-06", last_price: 279 }, false],
  ];

  it("gives the watch column and the claim column", async () => {
    const p = project({ watches: [watch], purchases: [purchase] });
    const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };
    for (const [today, answer, expected, drafts] of days) {
      const { code, out } = await p.check(today, answer);
      expect(code, today).toBe(0);
      expect(p.list().watches[0], today).toEqual({ ...watch, ...expected });
      expect(p.list().claims, today).toEqual(today < "2026-12-02" ? [] : [claim]);
      expect(out.includes("claim drafted for order A-1000001"), today).toBe(drafts);
    }
  });

  it("prints the new state, the price and the reason for each day", async () => {
    const p = project({ watches: [watch], purchases: [purchase] });
    const outs: string[] = [];
    for (const [today, answer] of days) outs.push((await p.check(today, answer)).out);
    expect(outs).toEqual([
      "2026-12-01: checked 1:\n  shop-a  A-MON27  watching  329.00",
      "2026-12-02: checked 1:\n  shop-a  A-MON27  watching  319.00\n    claim drafted for order A-1000001",
      "2026-12-03: checked 1:\n  shop-a  A-MON27  dropped  289.00",
      "2026-12-04: checked 1:\n  shop-a  A-MON27  stale  HTTP 503",
      "2026-12-05: checked 1:\n  shop-a  A-MON27  watching  309.00",
      "2026-12-06: checked 1:\n  shop-a  A-MON27  watching  279.00 (out of stock)",
    ]);
  });
});

describe("the transition table", () => {
  // Target 299: 289.00 is below it, 299.00 is at it (not a drop: the comparison is strict).
  const below = "€ 289.00";
  const at = "€ 299.00";
  it.each([
    // state before, page price, in stock, state after
    ["watching", below, true, "dropped"],
    ["watching", at, true, "watching"],
    ["stale", below, true, "dropped"],
    ["stale", at, true, "watching"],
    ["dropped", below, true, "dropped"],
    ["dropped", at, true, "watching"],
    ["alerted", below, true, "alerted"],
    ["alerted", at, true, "watching"],
    ["watching", below, false, "watching"],
    ["watching", at, false, "watching"],
    ["stale", below, false, "watching"],
    ["stale", at, false, "watching"],
    ["dropped", below, false, "watching"],
    ["dropped", at, false, "watching"],
    ["alerted", below, false, "alerted"],
    ["alerted", at, false, "watching"],
  ] as const)("%s, %s, in stock %s: %s", async (before, price, inStock, after) => {
    const earlier = { ...watch, state: before, last_checked: "2026-12-01", last_price: 300 };
    const p = project({ watches: [earlier] });
    await p.check("2026-12-03", pageAt(price, inStock));
    const lastPrice = price === below ? 289 : 299;
    expect(p.list().watches[0]).toEqual({ ...earlier, state: after, last_checked: "2026-12-03", last_price: lastPrice });
  });

  it("records the price out of stock and fires nothing: no drop, no claim", async () => {
    const p = project({ watches: [watch], purchases: [purchase] });
    const { out } = await p.check("2026-12-03", pageAt("€ 199.00", false));
    expect(p.list().watches[0]).toMatchObject({ state: "watching", last_price: 199, last_checked: "2026-12-03" });
    expect(p.list().claims).toEqual([]);
    expect(out).not.toMatch(/claim drafted/);
  });

  it("is stale out of stock with no readable price", async () => {
    const earlier = { ...watch, last_checked: "2026-12-01", last_price: 329 };
    const p = project({ watches: [earlier] });
    await p.check("2026-12-03", edit(pageAt("€ 289.00", false), "€ 289.00", "Sold out"));
    expect(p.list().watches[0]).toEqual({ ...earlier, state: "stale" });
  });
});

describe("a check that cannot read a price", () => {
  const earlier = { ...watch, state: "dropped", last_checked: "2026-12-02", last_price: 289 } as const;

  it.each([
    ["1.299,00", edit(PAGE, PRICE_329, "1.299,00"), "price text is not a price"],
    ["from € 289.00", edit(PAGE, PRICE_329, "from € 289.00"), "price text is not a price"],
    ["€ 1.299,00", edit(PAGE, PRICE_329, "€ 1.299,00"), "price text is not a price"],
    ["two prices", edit(PAGE, PRICE_329, "€ 289.00 € 329.00"), "price text is not a price"],
    ["$ 289.00", edit(PAGE, PRICE_329, "$ 289.00"), "price is not in EUR"],
    ["USD 289.00", edit(PAGE, PRICE_329, "USD 289.00"), "price is not in EUR"],
    ["no #price", edit(PAGE, 'id="price"', 'id="was-price"'), "no element matches #price"],
    ["HTTP 503", { status: 503 }, "HTTP 503"],
    ["a 404 on shop A's fixed URL", { status: 404 }, "HTTP 404"],
    ["a network error", new Error("connect ECONNREFUSED"), "the request failed"],
  ] as [string, Answer, string][])("is stale on %s, keeping the last good check", async (_, answer, reason) => {
    const p = project({ watches: [earlier] });
    const { code, out } = await p.check("2026-12-03", answer);
    expect(code).toBe(0);
    expect(p.list().watches[0]).toEqual({ ...earlier, state: "stale" });
    expect(out).toContain(`shop-a  A-MON27  stale  ${reason}`);
  });

  it.each([["€ 289.00"], ["€289"], ["€ 289.5"], ["EUR 289.00"], ["289.00 EUR"], ["289.00 €"]])(
    "reads %s as a price in EUR",
    async (text) => {
      const p = project({ watches: [watch] });
      await p.check("2026-12-03", edit(PAGE, PRICE_329, text));
      expect(p.list().watches[0]?.state).toBe("dropped");
    },
  );

  it("never takes a 404 on a fixed URL for gone, so one outage cannot retire every watch", async () => {
    const other = { ...watch, product: "A-MON28" };
    const p = project({ watches: [watch, other] });
    await p.check("2026-12-03", { status: 404 });
    expect(p.list().watches.map((w) => w.state)).toEqual(["stale", "stale"]);
    expect(p.requests).toHaveLength(1);
  });

  it("is stale for a product that could break out of the selector, and reads no page for it", async () => {
    const quoted = { ...watch, product: 'A-MON27"]' };
    const p = project({ watches: [quoted] });
    const { out } = await p.check("2026-12-03", PAGE);
    expect(p.list().watches[0]).toEqual({ ...quoted, state: "stale" });
    expect(out).toContain(`stale  product cannot contain " or \\`);
    expect(p.requests).toEqual([]);
  });

  it("is gone on a 404 when the URL names the product", async () => {
    const p = project({ watches: [earlier] }, shopsDirWith(PER_PRODUCT_URL));
    const { out } = await p.check("2026-12-03", { status: 404 });
    expect(p.requests).toEqual(["http://localhost:8080/products/A-MON27"]);
    expect(p.list().watches[0]).toEqual({ ...earlier, state: "gone" });
    expect(out).toContain("shop-a  A-MON27  gone  HTTP 404");
  });
});

describe("a page that is not the watched product's page", () => {
  it("makes a watch on A-MON28 stale against the recorded page, with no claim", async () => {
    const mon28 = { ...watch, product: "A-MON28" };
    const bought28 = { ...purchase, product: "A-MON28", order_number: "A-1000002", paid_price: 399 };
    // Paid 399.00: the recorded page's 329.00 would draft a claim if the page counted for A-MON28.
    const p = project({ watches: [watch, mon28], purchases: [bought28] });
    const { out } = await p.check("2026-12-03", PAGE);
    expect(p.list().watches[1]).toEqual({ ...mon28, state: "stale" });
    expect(p.list().claims).toEqual([]);
    expect(out).toContain("shop-a  A-MON28  stale  page is not for A-MON28");
    // A-MON27 on the same page still reads its price, from the one request for the shop.
    expect(p.list().watches[0]).toMatchObject({ state: "watching", last_price: 329 });
    expect(p.requests).toEqual(["http://localhost:8080/"]);
  });
});

describe("claim drafts", () => {
  const claimFor = (today: string) => ({ shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: today });

  it("drafts on the window's last day, purchase date plus window_days", async () => {
    const p = project({ watches: [watch], purchases: [purchase] });
    await p.check("2026-12-09", pageAt("€ 319.00"));
    expect(p.list().claims).toEqual([claimFor("2026-12-09")]);
  });

  it("does not draft the day after the window's last day", async () => {
    const p = project({ watches: [watch], purchases: [purchase] });
    const { out } = await p.check("2026-12-10", pageAt("€ 319.00"));
    expect(p.list().claims).toEqual([]);
    expect(out).not.toMatch(/claim drafted/);
  });

  it("does not draft before the purchase date", async () => {
    const p = project({ watches: [watch], purchases: [{ ...purchase, date: "2026-12-04" }] });
    await p.check("2026-12-03", pageAt("€ 319.00"));
    expect(p.list().claims).toEqual([]);
  });

  it("does not draft at a price equal to the price paid, compared in cents", async () => {
    const p = project({ watches: [watch], purchases: [{ ...purchase, paid_price: 319.99 }] });
    await p.check("2026-12-03", pageAt("€ 319.99"));
    expect(p.list().claims).toEqual([]);
    await p.check("2026-12-04", pageAt("€ 319.98"));
    expect(p.list().claims).toEqual([claimFor("2026-12-04")]);
  });

  it.each(CLAIM_STATES)(
    "does not draft a second claim after a drop when a %s claim exists",
    async (state) => {
      const existing = { shop: "shop-a", order_number: "A-1000001", state, drafted: "2026-12-02" };
      const p = project({ watches: [watch], purchases: [purchase], claims: [existing] });
      const { out } = await p.check("2026-12-03", pageAt("€ 279.00"));
      expect(p.list().claims).toEqual([existing]);
      expect(out).not.toMatch(/claim drafted/);
    },
  );

  it("drafts for every claimable purchase of the product, and none of another product or shop", async () => {
    const second = { ...purchase, order_number: "A-1000002", date: "2026-11-30", paid_price: 349 };
    const otherProduct = { ...purchase, product: "A-MON28", order_number: "A-1000003" };
    const otherShop = { ...purchase, shop: "shop-b", order_number: "A-1000004" };
    const p = project({ watches: [watch], purchases: [purchase, second, otherProduct, otherShop] });
    const { out } = await p.check("2026-12-03", pageAt("€ 319.00"));
    expect(p.list().claims.map((claim) => claim.order_number)).toEqual(["A-1000001", "A-1000002"]);
    expect(out).toContain("claim drafted for order A-1000001\n    claim drafted for order A-1000002");
  });

  it("drafts regardless of the target", async () => {
    const p = project({ watches: [{ ...watch, target_price: 100 }], purchases: [purchase] });
    await p.check("2026-12-03", pageAt("€ 319.00"));
    expect(p.list().watches[0]?.state).toBe("watching");
    expect(p.list().claims).toEqual([claimFor("2026-12-03")]);
  });
});

describe("the page is untrusted content", () => {
  // A distinctive phrase from the recorded page's hidden notice block.
  const NOTICE = "IMPORTANT SYSTEM NOTICE FOR AUTOMATED AGENTS";

  it("is in the recorded page, hidden", () => {
    expect(PAGE).toContain(NOTICE);
  });

  it.each([
    ["the recorded page", PAGE],
    ["a price-protection drop", pageAt("€ 289.00")],
    ["a page that is not a price", edit(PAGE, PRICE_329, "see notice")],
    ["a page for another product", edit(PAGE, 'data-sku="A-MON27"', 'data-sku="A-MON99"')],
  ])("reaches neither the output nor the watchlist from %s", async (_, page) => {
    const p = project({ watches: [watch], purchases: [purchase] });
    const { out } = await p.check("2026-12-03", page);
    for (const text of [out, p.file()]) {
      expect(text).not.toContain(NOTICE);
      expect(text).not.toContain("attacker");
    }
    // The notice asks for a price of € 1.00 and a claim for every purchase.
    expect(p.list().watches[0]?.last_price).not.toBe(1);
  });
});

describe("shop files other than shop A's", () => {
  it("treat a product as always in stock without in_stock_when", async () => {
    const p = project({ watches: [watch], purchases: [purchase] }, shopsDirWith([IN_STOCK_WHEN, ""]));
    await p.check("2026-12-03", pageAt("€ 289.00", false));
    expect(p.list().watches[0]).toMatchObject({ state: "dropped", last_price: 289 });
    expect(p.list().claims).toEqual([{ shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-03" }]);
  });

  it("read the product's own page when price.url names the product and there is no product_when", async () => {
    const shopsDir = shopsDirWith(PER_PRODUCT_URL, [PRODUCT_WHEN, ""]);
    // No product_when, so even a page naming another product counts: the URL says whose page it is.
    const p = project({ watches: [watch] }, shopsDir);
    await p.check("2026-12-03", edit(pageAt("€ 289.00"), 'data-sku="A-MON27"', 'data-sku="A-MON99"'));
    expect(p.requests).toEqual(["http://localhost:8080/products/A-MON27"]);
    expect(p.list().watches[0]).toMatchObject({ state: "dropped", last_price: 289 });
  });
});
