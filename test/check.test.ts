// The rules check applies to a watch and a reading: watches-spec and claims-spec scenarios.
import { describe, expect, it } from "vitest";
import { applyReading, draftClaims } from "../src/check.ts";
import { isWindowOpen, lastClaimableDay } from "../src/claim.ts";
import type { Reading } from "../src/reading.ts";
import { loadShops } from "../src/shop.ts";
import { type Claim, type Purchase, type Watch, type WatchState, type Watchlist, dueWatches } from "../src/watchlist.ts";

const TODAY = "2026-12-03";
const watch = (state: WatchState, more: Partial<Watch> = {}): Watch => ({
  shop: "shop-a",
  product: "A-MON27",
  target_price: 29900,
  state,
  added: "2026-12-01",
  last_checked: "2026-12-02",
  last_price: 32900,
  ...more,
});
const inStock = (price: number): Reading => ({ ok: true, price, inStock: true });
const outOfStock = (price: number): Reading => ({ ok: true, price, inStock: false });
const failed = (reason = "no price on the page"): Reading => ({ ok: false, reason });

describe("target drops", () => {
  it("is no target drop at a price equal to the target", () => {
    expect(applyReading(watch("watching"), inStock(29900), TODAY).state).toBe("watching");
  });

  it("is a target drop one cent below the target", () => {
    expect(applyReading(watch("watching"), inStock(29899), TODAY).state).toBe("dropped");
  });
});

describe("good in-stock readings", () => {
  it("records the price and the date of the reading", () => {
    const next = applyReading(watch("watching"), inStock(31900), TODAY);
    expect(next).toMatchObject({ state: "watching", last_price: 31900, last_checked: TODAY });
  });

  it("makes a watching watch dropped on the first crossing", () => {
    expect(applyReading(watch("watching"), inStock(28900), TODAY).state).toBe("dropped");
  });

  it("makes a stale watch dropped on a target drop, judged as from watching", () => {
    expect(applyReading(watch("stale"), inStock(28900), TODAY).state).toBe("dropped");
  });

  it("keeps an alerted watch alerted on a further fall, so no new alert is pending", () => {
    const next = applyReading(watch("alerted", { last_price: 28900 }), inStock(27900), TODAY);
    expect(next).toMatchObject({ state: "alerted", last_price: 27900 });
  });

  it("keeps a dropped watch dropped on a further fall", () => {
    expect(applyReading(watch("dropped"), inStock(27900), TODAY).state).toBe("dropped");
  });

  it.each(["alerted", "dropped"] as const)("makes a %s watch watching when the price recovers", (state) => {
    const recovered = applyReading(watch(state), inStock(29900), TODAY);
    expect(recovered.state).toBe("watching");
    expect(applyReading(recovered, inStock(28900), "2026-12-04").state).toBe("dropped");
  });

  it("goes alerted, stale, dropped when a failed reading falls between two drops", () => {
    const stale = applyReading(watch("alerted"), failed(), TODAY);
    expect(stale.state).toBe("stale");
    expect(applyReading(stale, inStock(28900), "2026-12-04").state).toBe("dropped");
  });
});

describe("out-of-stock readings", () => {
  it("keeps a watching watch watching below its target, and records the price", () => {
    const next = applyReading(watch("watching"), outOfStock(28900), TODAY);
    expect(next).toMatchObject({ state: "watching", last_price: 28900, last_checked: TODAY });
  });

  it("makes a stale watch watching", () => {
    expect(applyReading(watch("stale"), outOfStock(28900), TODAY).state).toBe("watching");
  });

  it.each(["dropped", "alerted"] as const)("leaves a %s watch as it was", (state) => {
    expect(applyReading(watch(state), outOfStock(32900), TODAY).state).toBe(state);
  });
});

describe("failed readings", () => {
  it("makes the watch stale and keeps the last good price and date", () => {
    const next = applyReading(watch("watching"), failed(), TODAY);
    expect(next).toMatchObject({ state: "stale", last_price: 32900, last_checked: "2026-12-02" });
  });

  it("makes the watch stale, not gone, on an HTTP 404", () => {
    expect(applyReading(watch("watching"), failed("HTTP 404"), TODAY).state).toBe("stale");
  });

  it("leaves a stale watch due on the next run", () => {
    const stale = applyReading(watch("watching", { last_checked: "2026-12-02" }), failed(), TODAY);
    expect(dueWatches([stale], () => 1, "2026-12-04")).toEqual([stale]);
  });
});

const shopA = loadShops("shops").find((s) => s.name === "shop-a")!;
const purchase: Purchase = { shop: "shop-a", product: "A-MON27", date: "2026-12-01", paid_price: 32900, order_number: "A-1000001" };
const listWith = (claims: Claim[] = [], purchases: Purchase[] = [purchase]): Watchlist => ({
  watches: [watch("watching")],
  purchases,
  claims,
});

describe("the claim window", () => {
  it("ends on the purchase date plus the shop's window days, that day included", () => {
    expect(lastClaimableDay(purchase, shopA)).toBe("2026-12-15");
    expect(isWindowOpen(purchase, shopA, "2026-12-01")).toBe(true);
    expect(isWindowOpen(purchase, shopA, "2026-12-15")).toBe(true);
    expect(isWindowOpen(purchase, shopA, "2026-12-16")).toBe(false);
  });

  it("takes the window from the shop file, not a fixed 14 days", () => {
    const longer = { ...shopA, claim: { ...shopA.claim, window_days: 30 } };
    expect(lastClaimableDay(purchase, longer)).toBe("2026-12-31");
  });

  it("moves a last day that falls on a Saturday to the following Monday", () => {
    const saturdayEnd = { ...purchase, date: "2026-12-05" }; // 14 days later is Saturday 2026-12-19
    expect(lastClaimableDay(saturdayEnd, shopA)).toBe("2026-12-21");
    expect(isWindowOpen(saturdayEnd, shopA, "2026-12-21")).toBe(true);
    expect(isWindowOpen(saturdayEnd, shopA, "2026-12-22")).toBe(false);
  });

  it("moves a last day that falls on a Sunday to the following Monday", () => {
    expect(lastClaimableDay({ ...purchase, date: "2026-12-06" }, shopA)).toBe("2026-12-21");
  });

  it("does not move a last day on a weekday, even a public holiday", () => {
    expect(lastClaimableDay({ ...purchase, date: "2026-12-11" }, shopA)).toBe("2026-12-25");
  });

  it("opens the window on a purchase date that falls on a weekend", () => {
    expect(isWindowOpen({ ...purchase, date: "2026-12-05" }, shopA, "2026-12-05")).toBe(true);
  });
});

describe("drafting claims", () => {
  it("drafts a claim on a drop on the last day", () => {
    expect(draftClaims(listWith(), shopA, "A-MON27", inStock(30900), "2026-12-15")).toEqual([
      { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-15" },
    ]);
  });

  it("drafts a claim on a drop on a last day moved off a weekend", () => {
    const saturdayEnd = { ...purchase, date: "2026-12-05" }; // 14 days later is Saturday 2026-12-19
    expect(draftClaims(listWith([], [saturdayEnd]), shopA, "A-MON27", inStock(30900), "2026-12-21")).toEqual([
      { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-21" },
    ]);
  });

  it("drafts nothing the day after the window", () => {
    expect(draftClaims(listWith(), shopA, "A-MON27", inStock(30900), "2026-12-16")).toEqual([]);
  });

  it("drafts nothing at a price equal to the price paid", () => {
    expect(draftClaims(listWith(), shopA, "A-MON27", inStock(32900), "2026-12-05")).toEqual([]);
  });

  it.each(["drafted", "sent", "refunded", "refused", "expired"] as const)(
    "drafts no second claim when the purchase has a %s claim",
    (state) => {
      const list = listWith([{ shop: "shop-a", order_number: "A-1000001", state }]);
      expect(draftClaims(list, shopA, "A-MON27", inStock(28900), "2026-12-05")).toEqual([]);
    },
  );

  it("drafts nothing on an out-of-stock or failed reading", () => {
    expect(draftClaims(listWith(), shopA, "A-MON27", outOfStock(28900), "2026-12-05")).toEqual([]);
    expect(draftClaims(listWith(), shopA, "A-MON27", failed(), "2026-12-05")).toEqual([]);
  });

  it("drafts a claim independent of the target: no target drop at 310.00 on a target of 299.00", () => {
    const list = listWith();
    expect(draftClaims(list, shopA, "A-MON27", inStock(31000), "2026-12-05")).toHaveLength(1);
    expect(applyReading(watch("watching"), inStock(31000), "2026-12-05").state).toBe("watching");
  });

  it("drafts only for purchases of that shop and product, one per open purchase", () => {
    const purchases: Purchase[] = [
      purchase,
      { ...purchase, order_number: "A-1000002", date: "2026-12-02" },
      { ...purchase, order_number: "A-1000003", product: "A-MON28" },
      { ...purchase, order_number: "A-1000004", shop: "shop-b" },
      { ...purchase, order_number: "A-1000005", date: "2026-11-01" },
    ];
    const drafted = draftClaims(listWith([], purchases), shopA, "A-MON27", inStock(30900), "2026-12-05");
    expect(drafted.map((c) => c.order_number)).toEqual(["A-1000001", "A-1000002"]);
  });
});
