// The report: a local, read-only overview of what needs attention. It reads the watchlist and the
// shop files, writes nothing and sends nothing.
import type { Shop } from "./shop.ts";
import { type CalendarDate, type Watchlist, addDays, lastClaimable, purchaseKey } from "./watchlist.ts";

/** The claims list's horizon in days, today included: today up to and including today + 2. */
export const REPORT_DAYS = 3;

/**
 * The report's lines for `today`. `shopFor` gives the shop file of a purchase's shop, for its
 * price-protection window.
 */
export function reportLines(list: Watchlist, shopFor: (name: string) => Shop, today: CalendarDate): string[] {
  const purchases = new Map(list.purchases.map((purchase) => [purchaseKey(purchase), purchase]));
  const horizon = addDays(today, REPORT_DAYS - 1);
  const closingSoon = list.claims
    .filter((claim) => claim.state === "drafted")
    .map((claim) => {
      const purchase = purchases.get(purchaseKey(claim))!;
      return { claim, purchase, until: lastClaimable(purchase, shopFor(purchase.shop)) };
    })
    .filter(({ until }) => today <= until && until <= horizon);

  const lines = [`${today} report`, `Claims closing within ${REPORT_DAYS} days:`];
  if (closingSoon.length === 0) lines.push("  none");
  for (const { claim, purchase, until } of closingSoon) {
    const drafted = claim.drafted === undefined ? "" : `  drafted ${claim.drafted}`;
    lines.push(`  ${purchase.shop}  ${purchase.product}  order ${purchase.order_number}${drafted}  claimable until ${until}`);
  }
  const stale = list.watches.filter((watch) => watch.state === "stale");
  lines.push("Stale watches:");
  if (stale.length === 0) lines.push("  none");
  for (const watch of stale) {
    // A stale check leaves `last_checked` alone, so it is the last good check.
    const last = watch.last_checked === undefined ? "never checked" : `last good check ${watch.last_checked}`;
    lines.push(`  ${watch.shop}  ${watch.product}  ${last}`);
  }
  // A claim in any state counts as a claim: a purchase has at most one.
  const claimed = new Set(list.claims.map(purchaseKey));
  const unclaimed = list.purchases.filter(
    (purchase) =>
      !claimed.has(purchaseKey(purchase)) &&
      purchase.date <= today &&
      today <= lastClaimable(purchase, shopFor(purchase.shop)),
  );
  lines.push(`Purchases in their window without a claim: ${unclaimed.length}`);
  return lines;
}
