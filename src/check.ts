// The rules `check` applies, as pure functions over plain data: how a reading moves a watch through its
// states, and when a reading drafts a price-protection claim.
import { isWindowOpen } from "./claim.ts";
import type { Reading } from "./reading.ts";
import type { Shop } from "./shop.ts";
import { type CalendarDate, type Claim, type Watch, type Watchlist, claimFor } from "./watchlist.ts";

/**
 * The watch after one reading on `today`.
 * - A failed reading makes it stale and keeps its last good price and date.
 * - An out-of-stock reading records the price and triggers nothing; a stale watch becomes watching.
 * - An in-stock reading records the price. From watching or stale, a target drop gives dropped, otherwise
 *   watching. From dropped or alerted, a target drop keeps the state, otherwise watching.
 * price-watch never sets gone; a gone watch is never read, and is returned unchanged.
 */
export function applyReading(watch: Watch, reading: Reading, today: CalendarDate): Watch {
  if (watch.state === "gone") return watch;
  if (!reading.ok) return { ...watch, state: "stale" };
  const recorded = { ...watch, last_price: reading.price, last_checked: today };
  if (!reading.inStock) return { ...recorded, state: watch.state === "stale" ? "watching" : watch.state };
  const targetDrop = reading.price < watch.target_price;
  if (!targetDrop) return { ...recorded, state: "watching" };
  const alreadyCrossed = watch.state === "dropped" || watch.state === "alerted";
  return { ...recorded, state: alreadyCrossed ? watch.state : "dropped" };
}

/**
 * The claims a reading drafts, dated `today`: on a good in-stock reading, one for each purchase of this
 * shop and product whose window is open, which has no claim in any state, and whose price paid is strictly
 * above the reading's price. Independent of the watch's target.
 */
export function draftClaims(watchlist: Watchlist, shop: Shop, product: string, reading: Reading, today: CalendarDate): Claim[] {
  if (!reading.ok || !reading.inStock) return [];
  return watchlist.purchases
    .filter((p) => p.shop === shop.name && p.product === product)
    .filter((p) => isWindowOpen(p, shop, today) && claimFor(watchlist, p) === undefined && p.paid_price > reading.price)
    .map((p) => ({ shop: p.shop, order_number: p.order_number, state: "drafted", drafted: today }));
}
