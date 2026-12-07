// The report: a local, read-only overview of what needs attention. It writes nothing and sends nothing.
import type { Shop } from "./shop.ts";
import { type CalendarDate, type Watchlist, addDays, lastClaimable } from "./watchlist.ts";

/** How many days ahead, today included, a drafted claim's closing window is reported. */
export const REPORT_DAYS = 3;

/**
 * The report's lines for `today`. `shops` maps a shop's name to its shop file and must hold the shop of
 * every purchase.
 */
export function reportLines(watchlist: Watchlist, shops: ReadonlyMap<string, Shop>, today: CalendarDate): string[] {
  const purchaseOf = new Map(watchlist.purchases.map((purchase) => [key(purchase.shop, purchase.order_number), purchase]));
  const lastDay = addDays(today, REPORT_DAYS - 1);
  const closing: string[] = [];
  for (const claim of watchlist.claims) {
    if (claim.state !== "drafted") continue;
    const purchase = purchaseOf.get(key(claim.shop, claim.order_number))!;
    const until = lastClaimable(purchase, shops.get(purchase.shop)!);
    if (until < today || until > lastDay) continue;
    const drafted = claim.drafted === undefined ? [] : [`drafted ${claim.drafted}`];
    closing.push(line([claim.shop, purchase.product, `order ${claim.order_number}`, ...drafted, `claimable until ${until}`]));
  }
  const stale = watchlist.watches
    .filter((watch) => watch.state === "stale")
    .map((watch) => {
      const last = watch.last_checked === undefined ? "never checked" : `last good check ${watch.last_checked}`;
      return line([watch.shop, watch.product, last]);
    });
  const claimed = new Set(watchlist.claims.map((claim) => key(claim.shop, claim.order_number)));
  const unclaimed = watchlist.purchases.filter(
    (purchase) =>
      !claimed.has(key(purchase.shop, purchase.order_number)) &&
      purchase.date <= today &&
      today <= lastClaimable(purchase, shops.get(purchase.shop)!),
  ).length;
  return [
    `${today} report`,
    "Claims closing within 3 days:",
    ...orNone(closing),
    "Stale watches:",
    ...orNone(stale),
    `Purchases in their window without a claim: ${unclaimed}`,
  ];
}

function key(shop: string, orderNumber: string): string {
  return JSON.stringify([shop, orderNumber]);
}

function line(fields: string[]): string {
  return `  ${fields.join("  ")}`;
}

function orNone(lines: string[]): string[] {
  return lines.length > 0 ? lines : ["  none"];
}
