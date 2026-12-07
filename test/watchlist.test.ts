import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadWatchlist, saveWatchlist } from "../src/watchlist.ts";

function file(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
const claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

const list = (over: Record<string, unknown> = {}) => file({ watches: [watch], purchases: [purchase], claims: [claim], ...over });

describe("watchlist", () => {
  it("is empty when the file does not exist", () => {
    const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
    expect(loadWatchlist(path)).toEqual({ watches: [], purchases: [], claims: [] });
  });

  it("loads watches, purchases and claims", () => {
    const loaded = loadWatchlist(list());
    expect(loaded.watches[0]?.product).toBe("A-MON27");
    expect(loaded.purchases[0]?.order_number).toBe("A-1000001");
    expect(loaded.claims[0]).toEqual(claim);
  });

  it("holds prices in whole cents", () => {
    const loaded = loadWatchlist(
      list({ watches: [{ ...watch, target_price: 299.99, last_price: 329.5 }], purchases: [{ ...purchase, paid_price: 289.99 }] }),
    );
    expect(loaded.watches[0]?.target_price).toBe(29999);
    expect(loaded.watches[0]?.last_price).toBe(32950);
    expect(loaded.purchases[0]?.paid_price).toBe(28999);
  });

  it("refuses a price with more than two decimals", () => {
    expect(() => loadWatchlist(list({ purchases: [{ ...purchase, paid_price: 329.005 }] }))).toThrow(
      /purchases\[0\]\.paid_price/,
    );
  });

  it.each(["A MON27", 'A-MON27"]', "A/MON27", ""])("refuses the product name %j", (product) => {
    expect(() => loadWatchlist(list({ watches: [{ ...watch, product }] }))).toThrow(/watches\[0\]\.product/);
    expect(() => loadWatchlist(list({ purchases: [{ ...purchase, product }] }))).toThrow(/purchases\[0\]\.product/);
  });

  it("refuses the old claim that embeds its purchase, naming order_number", () => {
    const old = {
      shop: "shop-a",
      product: "A-MON27",
      purchase: { date: "2026-11-25", paid_price: 329, order_number: "A-1000001" },
      state: "drafted",
    };
    expect(() => loadWatchlist(list({ claims: [old] }))).toThrow(/claims\[0\]\.order_number/);
  });

  it("refuses a claim that names no recorded purchase, and names the claim", () => {
    expect(() => loadWatchlist(list({ claims: [{ ...claim, order_number: "A-9" }] }))).toThrow(
      /claims\[0\].*shop-a.*A-9.*no recorded purchase/,
    );
  });

  it("refuses two claims for one purchase", () => {
    expect(() => loadWatchlist(list({ claims: [claim, { ...claim, state: "sent" }] }))).toThrow(
      /claims\[1\].*shop-a.*A-1000001/,
    );
  });

  it("refuses an order number used twice at one shop", () => {
    const second = { ...purchase, product: "A-MON28" };
    expect(() => loadWatchlist(list({ purchases: [purchase, second], claims: [] }))).toThrow(
      /purchases\[1\].*A-1000001/,
    );
  });

  it("allows the same order number at two shops", () => {
    const other = { ...purchase, shop: "shop-b" };
    expect(loadWatchlist(list({ purchases: [purchase, other] })).purchases).toHaveLength(2);
  });

  it("rejects a watch in a state it does not know", () => {
    expect(() => loadWatchlist(list({ watches: [{ ...watch, state: "drafted" }] }))).toThrow(
      /watches\[0\]\.state must be one of watching, dropped, alerted, stale, gone/,
    );
  });

  it("rejects a claim in a state it does not know", () => {
    expect(() => loadWatchlist(list({ claims: [{ ...claim, state: "watching" }] }))).toThrow(
      /claims\[0\]\.state must be one of drafted, sent, refunded, refused, expired/,
    );
  });

  it("rejects a date that is not a calendar date", () => {
    expect(() => loadWatchlist(list({ watches: [{ ...watch, added: "2026-02-30" }] }))).toThrow(/watches\[0\]\.added/);
  });

  it("says which file is broken when it is not JSON", () => {
    const path = file("{ not json");
    expect(() => loadWatchlist(path)).toThrow(path);
  });
});

describe("writing the watchlist", () => {
  it("round-trips: load, save, load gives equal data", () => {
    const path = list({ watches: [{ ...watch, target_price: 299.99, last_price: 329.5, last_checked: "2026-12-02" }] });
    const first = loadWatchlist(path);
    saveWatchlist(path, first);
    expect(loadWatchlist(path)).toEqual(first);
  });

  it("writes prices back in euros", () => {
    const path = list({ purchases: [{ ...purchase, paid_price: 289.99 }] });
    saveWatchlist(path, loadWatchlist(path));
    const written = JSON.parse(readFileSync(path, "utf8"));
    expect(written.purchases[0].paid_price).toBe(289.99);
    expect(written.watches[0].target_price).toBe(299);
  });

  it("leaves the original file intact when the write fails", () => {
    const path = list();
    const before = readFileSync(path, "utf8");
    const dir = join(path, "..");
    chmodSync(dir, 0o555);
    try {
      expect(() => saveWatchlist(path, { watches: [], purchases: [], claims: [] })).toThrow();
    } finally {
      chmodSync(dir, 0o755);
    }
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(readdirSync(dir)).toEqual(["watchlist.json"]);
  });
});
