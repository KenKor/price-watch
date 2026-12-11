import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadShops } from "../src/shop.ts";
import {
  type Watchlist,
  formatCents,
  lastClaimable,
  loadWatchlist,
  saveWatchlist,
  toCents,
} from "../src/watchlist.ts";

// A made-up buyer: no real personal data in tests (docs/agents/review-checks.md).
const buyer = JSON.parse(readFileSync("test/fixtures/buyer.json", "utf8")) as { full_name: string; email: string };

/** A watchlist path in a fresh temporary directory, with no file there yet. */
function tempPath(): string {
  return join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
}

function file(content: unknown): string {
  const path = tempPath();
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

describe("watchlist", () => {
  it("is empty when the file does not exist", () => {
    const path = tempPath();
    expect(loadWatchlist(path)).toEqual({ watches: [], purchases: [], claims: [] });
  });

  it("loads watches and claims", () => {
    const list = loadWatchlist(file({ watches: [watch], purchases: [purchase], claims: [claim] }));
    expect(list.watches[0]?.target_price).toBe(299);
    expect(list.purchases[0]?.paid_price).toBe(329);
    expect(list.claims[0]?.order_number).toBe("A-1000001");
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

  it("rejects a claim that embeds its purchase, naming the new shape", () => {
    const old = {
      shop: "shop-a",
      product: "A-MON27",
      purchase: { date: "2026-11-25", paid_price: 329, order_number: "A-1000001" },
      state: "drafted",
    };
    expect(() => loadWatchlist(file({ watches: [], claims: [old] }))).toThrow(
      /claims\[0\] embeds its purchase.*purchases list.*\{ "shop", "order_number", "state" \}/,
    );
  });

  it.each([
    ["product", "A-MON27"],
    ["paid_price", 329],
    ["date", "2026-11-25"],
  ])("rejects a claim that carries %s, since its purchase has it", (key, value) => {
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [{ ...claim, [key]: value }] }))).toThrow(
      new RegExp(`claims\\[0\\] carries ${key}, which belongs on its purchase.*\\{ "shop", "order_number", "state" \\}`),
    );
  });

  it("rejects a field it does not know, so saving never drops it", () => {
    const typo = { ...claim, state: "sent", refrence: "SA-123456" };
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [typo] }))).toThrow(
      /claims\[0\] has refrence, which a claim does not have; it has shop, order_number, state, drafted, sent, reference/,
    );
  });

  it("refuses a buyer's name or email in the file", () => {
    expect(() => loadWatchlist(file({ purchases: [{ ...purchase, email: buyer.email }] }))).toThrow(
      /purchases\[0\] has email, which a purchase does not have/,
    );
    expect(() => loadWatchlist(file({ watches: [{ ...watch, full_name: buyer.full_name }] }))).toThrow(
      /watches\[0\] has full_name, which a watch does not have/,
    );
    expect(() => loadWatchlist(file({ watches: [], buyer }))).toThrow(
      /has buyer, which a watchlist does not have; it has watches, purchases, claims/,
    );
  });

  it("rejects two purchases with the same shop and order number", () => {
    const again = { ...purchase, date: "2026-11-26" };
    expect(() => loadWatchlist(file({ purchases: [purchase, again] }))).toThrow(
      /purchases\[1\] repeats shop-a order A-1000001 from purchases\[0\]/,
    );
  });

  it("allows the same order number at two shops", () => {
    const list = loadWatchlist(file({ purchases: [purchase, { ...purchase, shop: "shop-b" }] }));
    expect(list.purchases).toHaveLength(2);
  });

  it("rejects a claim that names no purchase", () => {
    const stray = { ...claim, order_number: "A-1000002" };
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [stray] }))).toThrow(
      /claims\[0\] names shop-a order A-1000002, which is not in purchases/,
    );
  });

  it("rejects a second claim for one purchase", () => {
    const second = { ...claim, state: "sent", sent: "2026-12-03" };
    expect(() => loadWatchlist(file({ purchases: [purchase], claims: [claim, second] }))).toThrow(
      /claims\[1\] is a second claim for shop-a order A-1000001, after claims\[0\]/,
    );
  });

  it("rejects a date that is not a calendar date", () => {
    expect(() => loadWatchlist(file({ watches: [{ ...watch, added: "2026-02-30" }], claims: [] }))).toThrow(
      /watches\[0\]\.added/,
    );
  });

  it("loads what it saved", () => {
    const path = tempPath();
    const checked = { ...watch, state: "dropped", last_checked: "2026-12-02", last_price: 289 };
    const sent = { ...claim, state: "sent", sent: "2026-12-03", reference: "SA-123456" };
    const list = { watches: [checked], purchases: [purchase], claims: [sent] } as Watchlist;
    saveWatchlist(list, path);
    expect(loadWatchlist(path)).toEqual(list);
  });

  it("writes only the watchlist's own fields, so no buyer's name or email reaches the file", () => {
    const path = tempPath();
    const list = {
      watches: [{ ...watch, ...buyer }],
      purchases: [{ ...purchase, ...buyer }],
      claims: [{ ...claim, ...buyer }],
      buyer,
    } as Watchlist;
    saveWatchlist(list, path);
    const written = readFileSync(path, "utf8");
    for (const text of [buyer.full_name, buyer.email, "full_name", "email"]) expect(written).not.toContain(text);
    expect(loadWatchlist(path)).toEqual({ watches: [watch], purchases: [purchase], claims: [claim] });
  });

  it("keeps the mode of the watchlist it replaces", () => {
    const path = file({ watches: [watch], purchases: [], claims: [] });
    chmodSync(path, 0o600);
    saveWatchlist({ watches: [watch], purchases: [purchase], claims: [] } as Watchlist, path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    chmodSync(path, 0o640);
    saveWatchlist({ watches: [watch], purchases: [], claims: [] } as Watchlist, path);
    expect(statSync(path).mode & 0o777).toBe(0o640);
  });

  it("creates a watchlist that does not exist yet with mode 0600", () => {
    const path = tempPath();
    saveWatchlist({ watches: [watch], purchases: [purchase], claims: [] } as Watchlist, path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("creates the watchlist with mode 0600 also when a partial file from an earlier crash is left", () => {
    const path = tempPath();
    writeFileSync(`${path}.partial`, "{ half written");
    chmodSync(`${path}.partial`, 0o644);
    saveWatchlist({ watches: [watch], purchases: [], claims: [] } as Watchlist, path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(loadWatchlist(path).watches).toEqual([watch]);
  });

  it("says which file is broken when it is not JSON", () => {
    const path = file("{ not json");
    expect(() => loadWatchlist(path)).toThrow(path);
  });
});

describe("money", () => {
  it("compares 19.99 as 1999 cents, not 1998.9999999999998", () => {
    expect(toCents(19.99)).toBe(1999);
  });

  it("writes cents with two decimals", () => {
    expect(formatCents(32900)).toBe("329.00");
    expect(formatCents(1999)).toBe("19.99");
    expect(formatCents(5)).toBe("0.05");
  });

  it("refuses to format anything but whole cents, 0 or more", () => {
    for (const cents of [-5, 1999.5, Number.NaN]) expect(() => formatCents(cents)).toThrow(/whole cents, 0 or more/);
  });
});

describe("price-protection window", () => {
  const shopA = loadShops("shops").find((shop) => shop.name === "shop-a")!;

  it("is claimable up to and including purchase date plus the shop's window_days", () => {
    expect(shopA.claim.window_days).toBe(14);
    expect(lastClaimable(purchase, shopA)).toBe("2026-12-09");
  });

  it("takes the window from the shop file, not a constant", () => {
    const longer = { ...shopA, claim: { ...shopA.claim, window_days: 30 } };
    expect(lastClaimable(purchase, longer)).toBe("2026-12-25");
  });

  // Added under docs/prds/completed/watch-shop-a.md, plan item 12 (D-5): the Watchlist model's examples.
  it.each([
    ["Saturday", "2026-11-21", "2026-12-07"], // 11-21 + 14 is Saturday 12-05
    ["Sunday", "2026-11-22", "2026-12-07"], // 11-22 + 14 is Sunday 12-06
  ])("moves a %s last claimable day to the following Monday (D-5): bought %s", (_day, date, monday) => {
    expect(lastClaimable({ ...purchase, date }, shopA)).toBe(monday);
  });
});
