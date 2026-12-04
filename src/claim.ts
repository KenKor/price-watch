// Preparing one claim for `send claim` (PRD watch-shop-a, Send claim steps 1 to 4): find the claim,
// refuse one that is not `drafted` or whose window has closed, check the price again on the product
// page by `check`'s reading rules, and fill the shop file's form templates. Nothing here writes the
// watchlist or sends: the re-check is for the claim only and does not change the watch (decision 17).
import { type Fetch, readProductPage } from "./check.ts";
import { type Shop, productUrl, shopFile } from "./shop.ts";
import {
  type CalendarDate,
  type Claim,
  type Purchase,
  type Watchlist,
  formatCents,
  lastClaimable,
  purchaseKey,
  toCents,
} from "./watchlist.ts";

/** A form field's name and the value it would be filled with; `true` ticks a checkbox. */
export type FilledField = [name: string, value: string | boolean];

/** A claim ready to send: the form as it would be filled, on the page where it lives (decision 15). */
export interface PreparedClaim {
  claim: Claim;
  purchase: Purchase;
  url: string;
  fields: FilledField[];
}

export type Preparation = { ok: true; prepared: PreparedClaim } | { ok: false; reason: string };

/** A form template, such as `{{ purchase.order_number }}`; the group is the name inside it. */
const TEMPLATE = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * The buyer's name and email are never filled before a confirmed send reads them from the
 * environment (decision 12), so drafts and dry runs show these placeholders instead.
 */
const BUYER_PLACEHOLDERS: [string, string][] = [
  ["buyer.full_name", "{{ buyer.full_name }}"],
  ["buyer.email", "{{ buyer.email }}"],
];

/**
 * Prepares the claim for `shop`'s order `orderNumber` on `today`, or says why it cannot be sent.
 * A refusal changes nothing, so the claim stays as it was.
 */
export async function prepareClaim(
  list: Watchlist,
  shop: Shop,
  orderNumber: string,
  today: CalendarDate,
  fetch: Fetch,
): Promise<Preparation> {
  const key = purchaseKey({ shop: shop.name, order_number: orderNumber });
  const claim = list.claims.find((entry) => purchaseKey(entry) === key);
  if (claim === undefined) return { ok: false, reason: "no claim to send" };
  if (claim.state !== "drafted") return { ok: false, reason: notDrafted(claim) };
  // loadWatchlist has checked that every claim names a purchase.
  const purchase = list.purchases.find((entry) => purchaseKey(entry) === key)!;
  const last = lastClaimable(purchase, shop);
  if (today > last) return { ok: false, reason: `window closed on ${last}` };

  const reading = await readProductPage(shop, purchase.product, fetch);
  if (!reading.ok) return { ok: false, reason: reading.reason };
  if (!reading.inStock) return { ok: false, reason: `${purchase.product} is out of stock` };
  const paid = toCents(purchase.paid_price);
  if (reading.cents >= paid) {
    return { ok: false, reason: `price ${formatCents(reading.cents)} is not below paid ${formatCents(paid)}` };
  }

  const values = new Map<string, string>([
    ["purchase.order_number", purchase.order_number],
    ["purchase.paid_price", formatCents(paid)],
    ["price.today", formatCents(reading.cents)],
    ...BUYER_PLACEHOLDERS,
  ]);
  const fields: FilledField[] = [];
  for (const [name, value] of Object.entries(shop.claim.form.fields)) {
    if (typeof value === "boolean") {
      fields.push([name, value]);
      continue;
    }
    const where = `claim.form.fields.${name} in ${shopFile(shop)}`;
    // A brace outside a whole template is a template the shop file got wrong, such as "{{ x" or
    // "{{{ x }}}"; filled in as text, it would reach the form. No form value needs a brace of its own.
    if (/[{}]/.test(value.replace(TEMPLATE, ""))) return { ok: false, reason: `${where} has a malformed template` };
    const unknown = [...value.matchAll(TEMPLATE)].find((match) => !values.has(match[1]!));
    if (unknown !== undefined) {
      return { ok: false, reason: `${where} has an unknown template ${unknown[0]}` };
    }
    fields.push([name, value.replace(TEMPLATE, (_, inside: string) => values.get(inside)!)]);
  }
  return { ok: true, prepared: { claim, purchase, url: productUrl(shop, purchase.product), fields } };
}

/** Why a claim that is not `drafted` is refused: its state and its date, such as `already sent on 2026-12-05`. */
function notDrafted(claim: Claim): string {
  if (claim.state === "sent" && claim.sent !== undefined) return `already sent on ${claim.sent}`;
  if (claim.sent !== undefined) return `already ${claim.state}, sent on ${claim.sent}`;
  if (claim.drafted !== undefined) return `already ${claim.state}, drafted on ${claim.drafted}`;
  return `already ${claim.state}`;
}
