import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadWatchlist } from "../src/watchlist.ts";

function file(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };
const claim = {
  shop: "shop-a",
  product: "A-MON27",
  purchase: { date: "2026-11-25", paid_price: 329, order_number: "A-1000001" },
  state: "drafted",
  drafted: "2026-12-02",
};

describe("watchlist", () => {
  it("is empty when the file does not exist", () => {
    const path = join(mkdtempSync(join(tmpdir(), "pw-")), "watchlist.json");
    expect(loadWatchlist(path)).toEqual({ watches: [], claims: [] });
  });

  it("loads watches and claims", () => {
    const list = loadWatchlist(file({ watches: [watch], claims: [claim] }));
    expect(list.watches[0]?.target_price).toBe(299);
    expect(list.claims[0]?.purchase.order_number).toBe("A-1000001");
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
