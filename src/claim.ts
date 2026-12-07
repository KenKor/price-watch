// Claims: the claim window, filling the shop's claim form, and the `send claim` steps.
import { type ClaimSubmission, Refusal, type SubmitOutcome, type Submitter } from "./env.ts";
import { type Cents, formatCents } from "./money.ts";
import { type Reader, failureMessage } from "./reading.ts";
import { SEND_VARS, type SendVars, dryRunNote, sendMode } from "./send.ts";
import { type FormPlaceholder, PLACEHOLDER, type Shop, isHeld } from "./shop.ts";
import { type CalendarDate, type Claim, type Purchase, type Watchlist, addDays, purchaseFor } from "./watchlist.ts";

/**
 * The last claimable day: the purchase date plus the shop's window days, in calendar days. A Saturday or Sunday
 * moves to the following Monday; no other day moves, public holidays included.
 */
export function lastClaimableDay(purchase: Purchase, shop: Shop): CalendarDate {
  const day = addDays(purchase.date, shop.claim.window_days);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 is Sunday, 6 is Saturday
  if (weekday === 6) return addDays(day, 2);
  if (weekday === 0) return addDays(day, 1);
  return day;
}

/** True from the purchase date through its last claimable day, both included. */
export function isWindowOpen(purchase: Purchase, shop: Shop, today: CalendarDate): boolean {
  return purchase.date <= today && today <= lastClaimableDay(purchase, shop);
}

/** One field of the shop's claim form, filled in. `value` is undefined when a buyer detail is not set. */
export interface FilledField {
  name: string;
  value: string | boolean | undefined;
  /** The environment variable a missing buyer detail comes from. */
  missing?: string;
}

/**
 * The shop file's claim form fields, filled from their templates: the purchase's order number and price
 * paid, the fresh reading's price, and the buyer's name and email. Prices are written with two decimals.
 */
export function fillForm(shop: Shop, purchase: Purchase, priceToday: Cents, vars: SendVars): FilledField[] {
  const values: Record<FormPlaceholder, string | undefined> = {
    "purchase.order_number": purchase.order_number,
    "purchase.paid_price": formatCents(purchase.paid_price),
    "price.today": formatCents(priceToday),
    "buyer.full_name": vars.buyerName,
    "buyer.email": vars.buyerEmail,
  };
  const sources: Partial<Record<FormPlaceholder, string>> = {
    "buyer.full_name": SEND_VARS.buyerName,
    "buyer.email": SEND_VARS.buyerEmail,
  };
  return Object.entries(shop.claim.form.fields).map(([name, template]) => {
    if (typeof template === "boolean") return { name, value: template };
    let missing: string | undefined;
    const value = template.replace(PLACEHOLDER, (_whole, placeholder: FormPlaceholder) => {
      const filled = values[placeholder];
      if (filled === undefined) missing ??= sources[placeholder];
      return filled ?? "";
    });
    return missing === undefined ? { name, value } : { name, value: undefined, missing };
  });
}

function describeField(field: FilledField): string {
  if (field.missing !== undefined) return `  ${field.name}: (not set: ${field.missing})`;
  if (typeof field.value === "boolean") return `  ${field.name}: ${field.value ? "ticked" : "not ticked"}`;
  return `  ${field.name}: ${field.value}`;
}

export interface SendClaimInput {
  watchlist: Watchlist;
  shops: Map<string, Shop>;
  shopName: string;
  orderNumber: string;
  confirm: boolean;
  vars: SendVars;
  read: Reader;
  submitter: Submitter;
  /** Writes the watchlist. */
  save: (watchlist: Watchlist) => void;
  today: CalendarDate;
  print: (line: string) => void;
}

const NOTHING_SENT = "Nothing was sent; the claim stays drafted.";

/**
 * `send claim <shop> <order-number>`: refuses a claim that can't be sent, takes a fresh reading, fills in the
 * shop's claim form, and shows it. Returns the exit code.
 */
export async function sendClaim(input: SendClaimInput): Promise<{ code: number }> {
  const { watchlist, shops, shopName, orderNumber, confirm, vars, today, print } = input;
  const claim = watchlist.claims.find((c) => c.shop === shopName && c.order_number === orderNumber);
  if (claim === undefined) throw new Refusal(`There is no claim for ${shopName} order ${orderNumber}. Nothing was sent.`);
  if (claim.state !== "drafted") {
    const note = claim.state === "sent" && claim.reference === undefined ? " without a reference: check with the shop by hand" : "";
    throw new Refusal(`The claim for ${shopName} order ${orderNumber} is ${claim.state}${note}, so it can't be sent. Nothing was sent.`);
  }
  const shop = shops.get(shopName);
  if (shop === undefined) throw new Refusal(`There is no shop file for "${shopName}". Nothing was sent.`);
  const purchase = purchaseFor(watchlist, claim)!;
  const lastDay = lastClaimableDay(purchase, shop);
  if (today > lastDay) {
    throw new Refusal(`The claim window for ${shopName} order ${orderNumber} closed on ${lastDay}. Nothing was sent.`);
  }

  const reading = await input.read(shop, purchase.product);
  const money = (cents: Cents) => `${formatCents(cents)} ${shop.currency}`;
  if (!reading.ok) throw new Refusal(`${failureMessage(shop, purchase.product, reading.reason)}. ${NOTHING_SENT}`);
  if (!reading.inStock) throw new Refusal(`${shopName} ${purchase.product} is out of stock today. ${NOTHING_SENT}`);
  if (reading.price >= purchase.paid_price) {
    throw new Refusal(
      `The price is no longer below the price paid: ${money(reading.price)} today, paid ${money(purchase.paid_price)}. ${NOTHING_SENT}`,
    );
  }

  const fields = fillForm(shop, purchase, reading.price, vars);
  print(`Claim for ${shopName} order ${orderNumber}, ${purchase.product}: paid ${money(purchase.paid_price)} on ${purchase.date}, ${money(reading.price)} today. Window open through ${lastDay}.`);
  print(`Claim form on ${shop.price.url}:`);
  for (const field of fields) print(describeField(field));

  const held = isHeld(shop);
  if (sendMode({ confirm, held }) === "dry-run") {
    print(dryRunNote(shop, { confirm, held }));
    return { code: 0 };
  }
  const missing = fields.flatMap((field) => (field.missing === undefined ? [] : [field.missing]));
  if (missing.length > 0) {
    throw new Refusal(`${[...new Set(missing)].join(" and ")} ${missing.length === 1 ? "is" : "are"} not set. ${NOTHING_SENT}`);
  }
  return submitClaim(input, shop, claim, fields);
}

/**
 * The confirmed send. The claim is written as sent without a reference right before the click, so a crash
 * after it can never lead to a second send; the reference is added once the receipt is read.
 */
async function submitClaim(input: SendClaimInput, shop: Shop, claim: Claim, fields: FilledField[]): Promise<{ code: number }> {
  const { watchlist, today, print } = input;
  const withClaim = (next: Claim): Watchlist => ({ ...watchlist, claims: watchlist.claims.map((c) => (c === claim ? next : c)) });
  const sent: Claim = { ...claim, state: "sent", sent: today };
  const submission: ClaimSubmission = {
    url: shop.price.url,
    formSelector: shop.claim.form.selector,
    fields: fields.map(({ name, value }) => ({ name, value: value! })),
    submitSelector: shop.claim.form.submit,
    receiptSelector: shop.claim.receipt.selector,
  };
  let markedSent = false;
  let outcome: SubmitOutcome;
  try {
    outcome = await input.submitter.submit(submission, () => {
      input.save(withClaim(sent));
      markedSent = true;
    });
  } catch {
    // The error's message may carry page text, so it is not printed.
    if (!markedSent) {
      print(`The claim form could not be submitted: the browser failed before the click. ${NOTHING_SENT}`);
      return { code: 1 };
    }
    outcome = { clicked: true };
  }
  if (!outcome.clicked && !markedSent) {
    print(`The claim form could not be submitted: ${outcome.reason}. ${NOTHING_SENT}`);
    return { code: 1 };
  }

  const reference = outcome.clicked ? new RegExp(shop.claim.receipt.reference_pattern).exec(outcome.receiptText ?? "")?.[0] : undefined;
  if (reference === undefined) {
    print(`WARNING: the claim form for ${claim.shop} order ${claim.order_number} was submitted, but no reference could be read from the receipt.`);
    print(`WARNING: the claim is recorded as sent without a reference, so it will not be sent again.`);
    print(`WARNING: check with ${claim.shop} by hand, then add the reference to this claim in the watchlist.`);
    return { code: 1 };
  }
  input.save(withClaim({ ...sent, reference }));
  print(`Claim sent to ${claim.shop} for order ${claim.order_number}: reference ${reference}.`);
  return { code: 0 };
}
