// The report: what needs the buyer's attention, built as a pure function over the watchlist.
import { isWindowOpen, lastClaimableDay } from "./claim.ts";
import { Refusal } from "./env.ts";
import type { Shop } from "./shop.ts";
import { type CalendarDate, type Watchlist, addDays, claimFor, purchaseFor } from "./watchlist.ts";

/** A drafted claim is closing soon when its last claimable day is today or one of the next two days. */
export const CLOSING_SOON_DAYS = 3;

/** The report's lines for `today`. */
export function buildReport(watchlist: Watchlist, shops: Map<string, Shop>, today: CalendarDate): string[] {
  const shopFor = (name: string): Shop => {
    const shop = shops.get(name);
    if (shop === undefined) throw new Refusal(`The watchlist names shop "${name}", which has no shop file.`);
    return shop;
  };

  const drafted = watchlist.claims
    .filter((claim) => claim.state === "drafted")
    .map((claim) => {
      const purchase = purchaseFor(watchlist, claim)!;
      return { claim, purchase, lastDay: lastClaimableDay(purchase, shopFor(claim.shop)) };
    })
    .sort((a, b) => a.lastDay.localeCompare(b.lastDay));
  const claimLine = ({ claim, purchase, lastDay }: (typeof drafted)[number]) =>
    `  ${claim.shop}  order ${claim.order_number}  ${purchase.product}  last claimable day ${lastDay}`;
  const soonUntil = addDays(today, CLOSING_SOON_DAYS - 1);
  const closingSoon = drafted.filter((d) => today <= d.lastDay && d.lastDay <= soonUntil);
  const pastWindow = drafted.filter((d) => d.lastDay < today);
  const stale = watchlist.watches.filter((watch) => watch.state === "stale");
  const unclaimed = watchlist.purchases.filter(
    (purchase) => claimFor(watchlist, purchase) === undefined && isWindowOpen(purchase, shopFor(purchase.shop), today),
  ).length;

  if (closingSoon.length === 0 && pastWindow.length === 0 && stale.length === 0 && unclaimed === 0) {
    return ["Nothing to act on."];
  }
  const lines: string[] = [];
  if (closingSoon.length > 0) lines.push("Closing soon:", ...closingSoon.map(claimLine));
  if (pastWindow.length > 0) lines.push("Past their window (set the outcome in the watchlist):", ...pastWindow.map(claimLine));
  if (stale.length > 0) {
    lines.push(
      "Stale watches (their last reading failed):",
      ...stale.map((watch) => `  ${watch.shop}  ${watch.product}  last good reading ${watch.last_checked ?? "never"}`),
    );
  }
  lines.push(
    unclaimed === 1
      ? "1 purchase is still in its window with no claim."
      : `${unclaimed} purchases are still in their window with no claim.`,
  );
  return lines;
}
