import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadShops, parseShop } from "../src/shop.ts";
import { type Watchlist, formatCents, lastClaimable, loadWatchlist, saveWatchlist, toCents } from "../src/watchlist.ts";

function file(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

describe("watchlist", () => {
  it("is empty when the file does not exist", () => {
    const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
    expect(loadWatchlist(path)).toEqual({ watches: [], purchases: [], claims: [] });
  });

  it("loads watches and claims", () => {
    const list = loadWatchlist(file({ watches: [watch], purchases: [purchase], claims: [claim] }));
    expect(list.watches[0]?.target_price).toBe(299);
    expect(list.purchases[0]?.paid_price).toBe(329);
    expect(list.claims[0]?.order_number).toBe("A-1000001");
  });

  it("reads a missing purchases list as empty", () => {
    expect(loadWatchlist(file({ watches: [watch], claims: [] })).purchases).toEqual([]);
  });

  it("rejects a purchases that is not a list", () => {
    expect(() => loadWatchlist(file({ watches: [], purchases: { purchase }, claims: [] }))).toThrow(
      /: purchases must be a list$/,
    );
  });

  it("rejects a purchase without an order number", () => {
    const { order_number: _, ...noOrder } = purchase;
    expect(() => loadWatchlist(file({ purchases: [noOrder] }))).toThrow(
      /: purchases\[0\]\.order_number must be a non-empty string$/,
    );
  });

  it("rejects a purchase whose paid price is not a price", () => {
    expect(() => loadWatchlist(file({ purchases: [{ ...purchase, paid_price: -1 }] }))).toThrow(
      /: purchases\[0\]\.paid_price must be a price, 0 or more$/,
    );
  });

  it("rejects a claim without an order number", () => {
    const { order_number: _, ...noOrder } = claim;
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [noOrder] }))).toThrow(
      /: claims\[0\]\.order_number must be a non-empty string$/,
    );
  });

  it("loads a purchase that has no watch and no claim", () => {
    const list = loadWatchlist(file({ purchases: [purchase] }));
    expect(list).toEqual({ watches: [], purchases: [purchase], claims: [] });
  });

  it("rejects a claim in the old embedded shape", () => {
    const old = {
      shop: "shop-a",
      product: "A-MON27",
      purchase: { date: "2026-11-25", paid_price: 329, order_number: "A-1000001" },
      state: "drafted",
    };
    const path = file({ claims: [old] });
    const before = readFileSync(path);
    expect(() => loadWatchlist(path)).toThrow(
      `${path}: claims[0] is in the old shape (it carries purchase or product); a claim is now {"shop", "order_number", "state"} and names an entry in purchases`,
    );
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("rejects a claim that carries a product", () => {
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [{ ...claim, product: "A-MON27" }] }))).toThrow(
      /: claims\[0\] is in the old shape \(it carries purchase or product\)/,
    );
  });

  it("rejects two purchases with the same shop and order number", () => {
    const path = file({ purchases: [purchase, { ...purchase, date: "2026-11-26" }] });
    expect(() => loadWatchlist(path)).toThrow(
      `${path}: purchases[1] has the same shop and order_number as purchases[0]: shop-a A-1000001`,
    );
  });

  it("rejects a claim that names no purchase", () => {
    const path = file({ purchases: [purchase], claims: [{ ...claim, order_number: "A-1000009" }] });
    expect(() => loadWatchlist(path)).toThrow(
      `${path}: claims[0] names no purchase: none has shop shop-a and order_number A-1000009`,
    );
  });

  it("rejects a second claim for one purchase", () => {
    const path = file({ purchases: [purchase], claims: [{ ...claim, state: "sent" }, claim] });
    expect(() => loadWatchlist(path)).toThrow(
      `${path}: claims[1] is a second claim for purchase shop-a A-1000001, after claims[0]; a purchase has at most one claim`,
    );
  });

  it("rejects a watch in a state it does not know", () => {
    expect(() => loadWatchlist(file({ watches: [{ ...watch, state: "drafted" }], claims: [] }))).toThrow(
      /watches\[0\]\.state must be one of watching, dropped, alerted, stale, gone/,
    );
  });

  it("rejects a claim in a state it does not know", () => {
    expect(() => loadWatchlist(file({ watches: [], claims: [{ ...claim, state: "watching" }] }))).toThrow(
      /claims\[0\]\.state must be one of drafted, sent, refunded, refused, expired/,
    );
  });

  it("rejects a date that is not a calendar date", () => {
    expect(() => loadWatchlist(file({ watches: [{ ...watch, added: "2026-02-30" }], claims: [] }))).toThrow(
      /watches\[0\]\.added/,
    );
  });

  it("says which file is broken when it is not JSON", () => {
    const path = file("{ not json");
    expect(() => loadWatchlist(path)).toThrow(path);
  });
});

describe("writing the watchlist", () => {
  it("loads back what it wrote", () => {
    const list: Watchlist = {
      watches: [
        { ...watch, state: "watching" },
        { ...watch, product: "A-KB01", state: "dropped", last_checked: "2026-12-03", last_price: 19.99 },
      ],
      purchases: [purchase, { ...purchase, product: "A-KB01", paid_price: 24.5, order_number: "A-1000002" }],
      claims: [
        { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" },
        {
          shop: "shop-a",
          order_number: "A-1000002",
          state: "sent",
          drafted: "2026-12-02",
          sent: "2026-12-03",
          reference: "SA-123456",
        },
      ],
    };
    const path = file("");
    saveWatchlist(list, path);
    expect(loadWatchlist(path)).toEqual(list);
    const written = JSON.parse(readFileSync(path, "utf8"));
    expect(written.watches[0]).not.toHaveProperty("last_checked");
    expect(readFileSync(path, "utf8")).toMatch(/^\{\n {2}"watches": \[\n[\s\S]*\}\n$/);
  });

  it("writes no field it does not know", () => {
    const loaded = loadWatchlist(
      file({
        version: 2,
        watches: [{ ...watch, buyer_email: "made-up@example.invalid" }],
        purchases: [{ ...purchase, buyer_email: "made-up@example.invalid" }],
        claims: [{ ...claim, buyer_name: "Made-up Buyer" }],
      }),
    );
    const path = file("");
    saveWatchlist(loaded, path);
    const text = readFileSync(path, "utf8");
    expect(text).not.toMatch(/buyer_email|buyer_name|made-up|version/i);
    expect(JSON.parse(text)).toEqual({ watches: [watch], purchases: [purchase], claims: [claim] });
  });

  it("refuses to write a watchlist that would not load", () => {
    const path = file({ watches: [watch] });
    const before = readFileSync(path);
    const broken: Watchlist = { watches: [], purchases: [purchase, purchase], claims: [] };
    expect(() => saveWatchlist(broken, path)).toThrow(
      `${path}: purchases[1] has the same shop and order_number as purchases[0]: shop-a A-1000001`,
    );
    expect(readFileSync(path).equals(before)).toBe(true);
  });
});

describe("money", () => {
  it("compares 19.99 as 1999 cents", () => {
    expect(19.99 * 100).not.toBe(1999);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(0.3)).toBe(30);
  });

  it("formats cents with two decimals", () => {
    expect(formatCents(32900)).toBe("329.00");
    expect(formatCents(1999)).toBe("19.99");
    expect(formatCents(5)).toBe("0.05");
    expect(formatCents(0)).toBe("0.00");
    expect(formatCents(123456789)).toBe("1234567.89");
  });

  it("refuses cents that are not whole and 0 or more", () => {
    expect(() => formatCents(1999.5)).toThrow(RangeError);
    expect(() => formatCents(-1)).toThrow(RangeError);
    expect(() => formatCents(1e23)).toThrow(RangeError);
  });
});

describe("last claimable date", () => {
  const shopA = loadShops("shops").find((shop) => shop.name === "shop-a")!;
  const shopX = parseShop(
    "shop-x.yaml",
    `
name: shop-x
display_name: Shop X
currency: EUR
price: { source: product-page, url: "http://localhost:8080/", selector: "#price" }
check_every: 1-day
claim:
  window_days: 30
  channel: web-form
  form: { selector: "form#claim", fields: { order_number: "{{ purchase.order_number }}" }, submit: "button#go" }
  receipt: { selector: "#thanks", reference_pattern: "SX-[0-9]{4}" }
`,
  );

  it("is the purchase date plus the shop's window", () => {
    expect(lastClaimable({ ...purchase, date: "2026-11-25" }, shopA)).toBe("2026-12-09");
  });

  it("takes the window from the shop file", () => {
    expect(lastClaimable({ ...purchase, shop: "shop-x", date: "2026-11-25" }, shopX)).toBe("2026-12-25");
  });

  it("counts calendar days across a year end and a leap day", () => {
    expect(lastClaimable({ ...purchase, date: "2026-12-25" }, shopA)).toBe("2027-01-08");
    expect(lastClaimable({ ...purchase, date: "2028-02-20" }, shopA)).toBe("2028-03-05");
  });

  it("refuses a shop file for another shop", () => {
    expect(() => lastClaimable(purchase, shopX)).toThrow(/shop-a.*shop-x|shop-x.*shop-a/);
  });
});
