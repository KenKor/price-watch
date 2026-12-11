// The report: a local, read-only overview of what needs attention. It reads the watchlist and the
// shop files, writes nothing and sends nothing.
import type { Shop } from "./shop.ts";
import { type CalendarDate, type Watchlist, addDays, lastClaimable, purchaseKey } from "./watchlist.ts";

/** The claims list's horizon in days, today included: today up to and including today + 2. */
export const REPORT_DAYS = 3;

/** One line of the report, with the shop it is about; `null` for a heading, `none` or the count. */
export interface ReportEntry {
  shop: string | null;
  line: string;
}

/**
 * The report's lines for `today`, each with its shop. `shopFor` gives the shop file of a purchase's
 * shop, for its price-protection window.
 */
export function reportEntries(
  list: Watchlist,
  shopFor: (name: string) => Pick<Shop, "claim">,
  today: CalendarDate,
): ReportEntry[] {
  // Each purchase with its last claimable date, by the key its claim names it with.
  const purchases = new Map(
    list.purchases.map((purchase) => [
      purchaseKey(purchase),
      { purchase, until: lastClaimable(purchase, shopFor(purchase.shop)) },
    ]),
  );
  const horizon = addDays(today, REPORT_DAYS - 1);
  const drafted = list.claims
    .filter((claim) => claim.state === "drafted")
    .map((claim) => ({ claim, ...purchases.get(purchaseKey(claim))! }));
  const closingSoon = drafted.filter(({ until }) => today <= until && until <= horizon);
  // A drafted claim past its window stays listed until the person sets its state by hand
  // (PRD watch-shop-a, D-1).
  const windowClosed = drafted.filter(({ until }) => today > until);

  const lines: ReportEntry[] = [];
  const text = (line: string) => lines.push({ shop: null, line });
  text(`${today} report`);
  for (const [heading, entries] of [
    [`Claims closing within ${REPORT_DAYS} days:`, closingSoon],
    ["Window closed, not sent:", windowClosed],
  ] as const) {
    text(heading);
    if (entries.length === 0) text("  none");
    for (const { claim, purchase, until } of entries) {
      const draftedOn = claim.drafted === undefined ? "" : `  drafted ${claim.drafted}`;
      lines.push({
        shop: purchase.shop,
        line: `  ${purchase.shop}  ${purchase.product}  order ${purchase.order_number}${draftedOn}  claimable until ${until}`,
      });
    }
  }
  const stale = list.watches.filter((watch) => watch.state === "stale");
  text("Stale watches:");
  if (stale.length === 0) text("  none");
  for (const watch of stale) {
    // A stale check leaves `last_checked` alone, so it is the last good check.
    const last = watch.last_checked === undefined ? "never checked" : `last good check ${watch.last_checked}`;
    lines.push({ shop: watch.shop, line: `  ${watch.shop}  ${watch.product}  ${last}` });
  }
  // A claim in any state counts as a claim: a purchase has at most one.
  const claimed = new Set(list.claims.map(purchaseKey));
  // The window is open from the purchase date up to and including its last claimable date.
  const unclaimed = [...purchases].filter(
    ([key, { purchase, until }]) => !claimed.has(key) && purchase.date <= today && today <= until,
  );
  text(`Purchases in their window without a claim: ${unclaimed.length}`);
  return lines;
}
