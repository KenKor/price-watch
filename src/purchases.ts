// Recording a purchase: `bought`. Every purchased product has a watch.
import { isWindowOpen, lastClaimableDay } from "./claim.ts";
import { Refusal } from "./env.ts";
import { type Cents, centsFromText, formatCents } from "./money.ts";
import type { Shop } from "./shop.ts";
import { type CalendarDate, PRODUCT_NAME, type Purchase, type Watchlist, isCalendarDate } from "./watchlist.ts";

export interface BoughtInput {
  product: string;
  paid: string | undefined;
  order: string | undefined;
  date: string | undefined;
  target: string | undefined;
}

/**
 * The watchlist with the purchase recorded, and the lines to tell the buyer. Throws a Refusal, and changes
 * nothing, on invalid input, an order number already recorded at the shop, or --target for an existing watch.
 */
export function recordPurchase(
  watchlist: Watchlist,
  shop: Shop,
  input: BoughtInput,
  today: CalendarDate,
): { watchlist: Watchlist; lines: string[] } {
  const { product } = input;
  if (!PRODUCT_NAME.test(product)) {
    throw new Refusal(`the product must be letters, digits, ".", "_" or "-", got ${JSON.stringify(product)}. Nothing was recorded.`);
  }
  const paid = price(input.paid, "--paid");
  const target = input.target === undefined ? undefined : price(input.target, "--target");
  const order = input.order?.trim() ?? "";
  if (order === "") throw new Refusal("--order is required: the shop's order number. Nothing was recorded.");
  const date = input.date ?? today;
  if (!isCalendarDate(date)) throw new Refusal(`--date ${date} is not a calendar date, YYYY-MM-DD. Nothing was recorded.`);
  if (date > today) throw new Refusal(`--date ${date} is after today, ${today}. Nothing was recorded.`);
  if (watchlist.purchases.some((p) => p.shop === shop.name && p.order_number === order)) {
    throw new Refusal(
      `order number ${order} already names a purchase at ${shop.name}; an order number names one purchase per shop. Nothing was recorded.`,
    );
  }

  const purchase: Purchase = { shop: shop.name, product, date, paid_price: paid, order_number: order };
  const money = (cents: Cents) => `${formatCents(cents)} ${shop.currency}`;
  const lines = [`Recorded ${shop.name} ${product}, order ${order}: paid ${money(paid)} on ${date}.`];
  const existing = watchlist.watches.find((w) => w.shop === shop.name && w.product === product);
  let watches = watchlist.watches;
  if (existing === undefined) {
    const targetPrice = target ?? paid;
    watches = [...watches, { shop: shop.name, product, target_price: targetPrice, state: "watching", added: today }];
    lines.push(`Watching ${shop.name} ${product} with target ${money(targetPrice)}.`);
  } else if (target !== undefined) {
    throw new Refusal(
      `${shop.name} ${product} already has a watch: its target is ${money(existing.target_price)}. --target only sets the target of a new watch; to change this one, edit its target_price in the watchlist. Nothing was recorded.`,
    );
  } else if (existing.state === "gone") {
    watches = watches.map((w) => (w === existing ? { ...w, state: "watching" } : w));
    lines.push(`The watch on ${shop.name} ${product} was gone and is watching again.`);
  }

  const lastDay = lastClaimableDay(purchase, shop);
  if (isWindowOpen(purchase, shop, today)) {
    lines.push(`Its claim window is open through ${lastDay}.`);
  } else {
    lines.push(`Warning: its claim window closed on ${lastDay}, so no claim can follow.`);
  }
  return { watchlist: { ...watchlist, watches, purchases: [...watchlist.purchases, purchase] }, lines };
}

function price(text: string | undefined, flag: string): Cents {
  if (text === undefined) throw new Refusal(`${flag} is required. Nothing was recorded.`);
  const cents = centsFromText(text);
  if (cents === undefined || cents === 0) {
    throw new Refusal(`${flag} must be a price above zero, such as 329 or 329.00, got ${JSON.stringify(text)}. Nothing was recorded.`);
  }
  return cents;
}
