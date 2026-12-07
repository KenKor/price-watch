// The watchlist: a local JSON file (git-ignored watchlist.json) with three kinds of entry.
// A watch follows one product's price against a target; a purchase records one thing bought, whether
// or not a claim follows; a claim follows one price-protection claim and names its purchase.
// No personal data beyond what a claim needs: the buyer's name and email are not stored here.
import { readFileSync, writeFileSync } from "node:fs";
import type { Shop } from "./shop.ts";

export const DEFAULT_WATCHLIST_PATH = "watchlist.json";

export const WATCH_STATES = ["watching", "dropped", "alerted", "stale", "gone"] as const;
export type WatchState = (typeof WATCH_STATES)[number];

export const CLAIM_STATES = ["drafted", "sent", "refunded", "refused", "expired"] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

/** An ISO calendar date, YYYY-MM-DD. */
export type CalendarDate = string;

export interface Watch {
  /** The shop file's name, such as "shop-a". */
  shop: string;
  /** The product as the shop names it, such as its SKU. */
  product: string;
  /** Alert when the price drops below this, in the shop's currency. */
  target_price: number;
  state: WatchState;
  added: CalendarDate;
  last_checked?: CalendarDate;
  last_price?: number;
}

export interface Purchase {
  shop: string;
  product: string;
  date: CalendarDate;
  paid_price: number;
  /** The shop's order number; with `shop`, it identifies the purchase. */
  order_number: string;
}

export interface Claim {
  /** With `order_number`, names the claim's purchase. */
  shop: string;
  order_number: string;
  state: ClaimState;
  drafted?: CalendarDate;
  sent?: CalendarDate;
  /** The shop's claim reference from its receipt, such as "SA-123456". */
  reference?: string;
}

export interface Watchlist {
  watches: Watch[];
  purchases: Purchase[];
  claims: Claim[];
}

export class WatchlistError extends Error {}

/** Loads and validates the watchlist. A missing file is an empty watchlist. */
export function loadWatchlist(path: string = DEFAULT_WATCHLIST_PATH): Watchlist {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { watches: [], purchases: [], claims: [] };
    throw error;
  }
  const fail = (message: string): never => {
    throw new WatchlistError(`${path}: ${message}`);
  };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("not valid JSON");
  }
  return validateWatchlist(data, fail);
}

type Fail = (message: string) => never;

/**
 * Writes the watchlist with only the fields the model names, so a field added by hand (such as a
 * buyer's name or email) is never written. Refuses, leaving the file as it was, a watchlist that
 * loading would reject.
 */
export function saveWatchlist(watchlist: Watchlist, path: string = DEFAULT_WATCHLIST_PATH): void {
  const data = {
    watches: watchlist.watches.map((entry) => pick(entry, WATCH_FIELDS)),
    purchases: watchlist.purchases.map((entry) => pick(entry, PURCHASE_FIELDS)),
    claims: watchlist.claims.map((entry) => pick(entry, CLAIM_FIELDS)),
  };
  validateWatchlist(data, (message) => {
    throw new WatchlistError(`${path}: ${message}`);
  });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

// The fields written for each kind, in the order written. Keyed on the type, so a field the type
// gains and the writer lacks is a type error rather than a field silently dropped.
type Fields<T> = { [K in keyof Required<T>]: true };
const WATCH_FIELDS: Fields<Watch> = {
  shop: true,
  product: true,
  target_price: true,
  state: true,
  added: true,
  last_checked: true,
  last_price: true,
};
const PURCHASE_FIELDS: Fields<Purchase> = {
  shop: true,
  product: true,
  date: true,
  paid_price: true,
  order_number: true,
};
const CLAIM_FIELDS: Fields<Claim> = {
  shop: true,
  order_number: true,
  state: true,
  drafted: true,
  sent: true,
  reference: true,
};

function pick<T extends object>(entry: T, fields: Fields<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(fields) as (keyof T)[]) {
    if (entry[key] !== undefined) out[key] = entry[key];
  }
  return out;
}

/** Checks parsed watchlist data against every rule, reporting the first problem through `fail`. */
function validateWatchlist(data: unknown, fail: Fail): Watchlist {
  if (!isRecord(data)) return fail("expected an object with watches, purchases and claims");
  const watches = data.watches ?? [];
  const purchases = data.purchases ?? [];
  const claims = data.claims ?? [];
  if (!Array.isArray(watches)) return fail("watches must be a list");
  if (!Array.isArray(purchases)) return fail("purchases must be a list");
  if (!Array.isArray(claims)) return fail("claims must be a list");
  watches.forEach((entry, i) => checkWatch(entry, `watches[${i}]`, fail));
  purchases.forEach((entry, i) => checkPurchase(entry, `purchases[${i}]`, fail));
  claims.forEach((entry, i) => checkClaim(entry, `claims[${i}]`, fail));
  const list = { watches, purchases, claims } as Watchlist;
  checkReferences(list, fail);
  return list;
}

/**
 * A purchase is identified by its exact (shop, order_number); every claim names one purchase, and a
 * purchase has at most one claim. Runs after every field rule, so field problems are reported first.
 */
function checkReferences({ purchases, claims }: Watchlist, fail: Fail) {
  const key = purchaseKey;
  const purchaseAt = new Map<string, number>();
  purchases.forEach(({ shop, order_number }, i) => {
    const first = purchaseAt.get(key(shop, order_number));
    if (first !== undefined) {
      fail(`purchases[${i}] has the same shop and order_number as purchases[${first}]: ${shop} ${order_number}`);
    }
    purchaseAt.set(key(shop, order_number), i);
  });
  const claimAt = new Map<string, number>();
  claims.forEach(({ shop, order_number }, i) => {
    const k = key(shop, order_number);
    if (!purchaseAt.has(k)) {
      fail(`claims[${i}] names no purchase: none has shop ${shop} and order_number ${order_number}`);
    }
    const first = claimAt.get(k);
    if (first !== undefined) {
      fail(
        `claims[${i}] is a second claim for purchase ${shop} ${order_number}, after claims[${first}]; ` +
          `a purchase has at most one claim`,
      );
    }
    claimAt.set(k, i);
  });
}

/** A purchase's identity as one string: its exact `(shop, order_number)`, as a claim names it. */
export function purchaseKey(shop: string, orderNumber: string): string {
  return JSON.stringify([shop, orderNumber]);
}

function checkWatch(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkString(entry, "product", at, fail);
  checkPrice(entry, "target_price", at, fail);
  checkOneOf(entry, "state", WATCH_STATES, at, fail);
  checkDate(entry, "added", at, fail);
  if (entry.last_checked !== undefined) checkDate(entry, "last_checked", at, fail);
  if (entry.last_price !== undefined) checkPrice(entry, "last_price", at, fail);
}

function checkPurchase(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkString(entry, "product", at, fail);
  checkDate(entry, "date", at, fail);
  checkPrice(entry, "paid_price", at, fail);
  checkString(entry, "order_number", at, fail);
}

function checkClaim(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  // Checked first: an old claim has no order_number, and saying so would point its owner the wrong way.
  if ("purchase" in entry || "product" in entry) {
    fail(
      `${at} is in the old shape (it carries purchase or product); ` +
        `a claim is now {"shop", "order_number", "state"} and names an entry in purchases`,
    );
  }
  checkString(entry, "shop", at, fail);
  checkString(entry, "order_number", at, fail);
  checkOneOf(entry, "state", CLAIM_STATES, at, fail);
  for (const key of ["drafted", "sent"]) if (entry[key] !== undefined) checkDate(entry, key, at, fail);
  if (entry.reference !== undefined) checkString(entry, "reference", at, fail);
}

function checkString(entry: Record<string, unknown>, key: string, at: string, fail: Fail) {
  if (typeof entry[key] !== "string" || entry[key] === "") fail(`${at}.${key} must be a non-empty string`);
}

function checkPrice(entry: Record<string, unknown>, key: string, at: string, fail: Fail) {
  const value = entry[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail(`${at}.${key} must be a price, 0 or more`);
}

function checkOneOf(entry: Record<string, unknown>, key: string, allowed: readonly string[], at: string, fail: Fail) {
  if (!allowed.includes(entry[key] as string)) {
    fail(`${at}.${key} must be one of ${allowed.join(", ")}, got ${JSON.stringify(entry[key])}`);
  }
}

function checkDate(entry: Record<string, unknown>, key: string, at: string, fail: Fail) {
  if (!isCalendarDate(entry[key])) fail(`${at}.${key} must be a calendar date, YYYY-MM-DD`);
}

/**
 * The watches due for a price check on `today`: every watch whose product the shop still sells,
 * never checked, or last checked at least its shop's `check_every` days ago.
 * `checkEveryDays` gives the interval, in days, for a watch's shop.
 */
export function dueWatches(watches: Watch[], checkEveryDays: (shop: string) => number, today: CalendarDate): Watch[] {
  return watches.filter((watch) => {
    if (watch.state === "gone") return false;
    if (watch.last_checked === undefined) return true;
    return addDays(watch.last_checked, checkEveryDays(watch.shop)) <= today;
  });
}

/** An amount of money as whole cents. Compare amounts this way: `19.99 * 100` is 1998.9999999999998. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/** Whole cents written with two decimals, such as 32900 as "329.00"; for form values. */
export function formatCents(cents: number): string {
  // Safe integers only: past 2^53 a whole number is no longer exact, and its last digits would be noise.
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError(`not whole cents, 0 or more: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * The last day a purchase can be claimed: its date plus its shop file's `claim.window_days`, inclusive.
 * Takes the shop file, never a number, so no caller can assume a window length.
 */
export function lastClaimable(purchase: Purchase, shop: Shop): CalendarDate {
  if (shop.name !== purchase.shop) {
    throw new Error(`a purchase at ${purchase.shop} cannot use the claim window of ${shop.name}`);
  }
  return addDays(purchase.date, shop.claim.window_days);
}

/** `date` plus `days` calendar days. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isCalendarDate(value: unknown): value is CalendarDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
