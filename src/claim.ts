// Preparing one claim for `send claim` (PRD watch-shop-a, Send claim steps 1 to 4): find the claim,
// refuse one that is not `drafted` or whose window has closed, check the price again on the product
// page by `check`'s reading rules, and fill the shop file's form templates. Nothing here writes the
// watchlist or sends: the re-check is for the claim only and does not change the watch (decision 17).
// The buyer a confirmed send fills in comes from the environment, and is kept out of what is printed
// (decision 12).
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

/** The person the claim is for, read from the environment only for a confirmed send (decision 12). */
export interface Buyer {
  full_name: string;
  email: string;
}

/** A claim ready to send: the form as it would be filled, on the page where it lives (decision 15). */
export interface PreparedClaim {
  claim: Claim;
  purchase: Purchase;
  url: string;
  /** The form as a dry run shows it, with the buyer as placeholders. */
  fields: FilledField[];
  /** The form as a confirmed send submits it, with the buyer filled in. */
  withBuyer(buyer: Buyer): FilledField[];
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
  for (const [name, value] of Object.entries(shop.claim.form.fields)) {
    if (typeof value === "boolean") continue;
    const where = `claim.form.fields.${name} in ${shopFile(shop)}`;
    // A brace outside a whole template is a template the shop file got wrong, such as "{{ x" or
    // "{{{ x }}}"; filled in as text, it would reach the form. No form value needs a brace of its own.
    if (/[{}]/.test(value.replace(TEMPLATE, ""))) return { ok: false, reason: `${where} has a malformed template` };
    const unknown = [...value.matchAll(TEMPLATE)].find((match) => !values.has(match[1]!));
    if (unknown !== undefined) {
      return { ok: false, reason: `${where} has an unknown template ${unknown[0]}` };
    }
  }
  // Every template is known now, so filling cannot fail.
  const fill = (filling: Map<string, string>): FilledField[] =>
    Object.entries(shop.claim.form.fields).map(([name, value]) => [
      name,
      typeof value === "boolean" ? value : value.replace(TEMPLATE, (_, inside: string) => filling.get(inside)!),
    ]);
  const withBuyer = (buyer: Buyer) =>
    fill(new Map([...values, ["buyer.full_name", buyer.full_name], ["buyer.email", buyer.email]]));
  return { ok: true, prepared: { claim, purchase, url: productUrl(shop, purchase.product), fields: fill(values), withBuyer } };
}

/** The environment variables a confirmed send reads the buyer from (decision 12). */
export const BUYER_VARS = { full_name: "PRICE_WATCH_BUYER_NAME", email: "PRICE_WATCH_BUYER_EMAIL" } as const;

/** The buyer from the environment, or the names of the variables that are unset or empty. */
export function buyerFrom(envVars: Record<string, string | undefined>): { ok: true; buyer: Buyer } | { ok: false; unset: string[] } {
  const full_name = envVars[BUYER_VARS.full_name]?.trim() ?? "";
  const email = envVars[BUYER_VARS.email]?.trim() ?? "";
  const unset = [full_name === "" ? BUYER_VARS.full_name : [], email === "" ? BUYER_VARS.email : []].flat();
  return unset.length > 0 ? { ok: false, unset } : { ok: true, buyer: { full_name, email } };
}

/** Why a claim that is not `drafted` is refused: its state and its date, such as `already sent on 2026-12-05`. */
function notDrafted(claim: Claim): string {
  if (claim.state === "sent" && claim.sent !== undefined) return `already sent on ${claim.sent}`;
  if (claim.sent !== undefined) return `already ${claim.state}, sent on ${claim.sent}`;
  if (claim.drafted !== undefined) return `already ${claim.state}, drafted on ${claim.drafted}`;
  return `already ${claim.state}`;
}

/**
 * `text` with the buyer's name and email replaced by their placeholders, for anything printed. They
 * match in any capitals, as a browser or a shop may echo them changed; the longer is replaced first,
 * so a name that contains the email, or the other way round, is replaced whole.
 */
export function withoutBuyer(text: string, buyer: Buyer): string {
  const values: [string, string][] = [
    [buyer.full_name, "{{ buyer.full_name }}"],
    [buyer.email, "{{ buyer.email }}"],
  ];
  return values
    .sort(([a], [b]) => b.length - a.length)
    .reduce((redacted, [value, placeholder]) => redacted.replace(new RegExp(escapeRegExp(value), "gi"), () => placeholder), text);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
