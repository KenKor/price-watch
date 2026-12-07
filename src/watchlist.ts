// The watchlist: a local JSON file (git-ignored watchlist.json) with three lists.
// A watch follows one product's price against a target; a purchase is one product bought at one shop;
// a claim follows one price-protection claim, named by its purchase's shop and order number.
// Prices are euros (or the shop's currency) in the file, because the buyer edits it by hand, and whole
// cents in memory. No personal data beyond what a claim needs: the buyer's name and email are not stored here.
import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Cents, centsFromNumber, toAmount } from "./money.ts";

export const DEFAULT_WATCHLIST_PATH = "watchlist.json";

export const WATCH_STATES = ["watching", "dropped", "alerted", "stale", "gone"] as const;
export type WatchState = (typeof WATCH_STATES)[number];

export const CLAIM_STATES = ["drafted", "sent", "refunded", "refused", "expired"] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

/** Product names go into a CSS selector (the shop file's product check), so they are restricted. */
export const PRODUCT_NAME = /^[A-Za-z0-9._-]+$/;

/** An ISO calendar date, YYYY-MM-DD. */
export type CalendarDate = string;

export interface Watch {
  /** The shop file's name, such as "shop-a". */
  shop: string;
  /** The product as the shop names it, such as its SKU. */
  product: string;
  /** A target drop is an in-stock price strictly below this. */
  target_price: Cents;
  state: WatchState;
  added: CalendarDate;
  /** The date of the last good reading, in stock or not. */
  last_checked?: CalendarDate;
  last_price?: Cents;
}

export interface Purchase {
  shop: string;
  product: string;
  date: CalendarDate;
  paid_price: Cents;
  /** At one shop, an order number names exactly one purchase. */
  order_number: string;
}

export interface Claim {
  shop: string;
  /** The order number of the purchase this claim is for. */
  order_number: string;
  state: ClaimState;
  drafted?: CalendarDate;
  sent?: CalendarDate;
  /** The shop's claim reference from its receipt, such as "SA-123456". A sent claim without one needs a manual check. */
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
  if (!isRecord(data)) return fail("expected an object with watches, purchases and claims");
  const lists: Record<string, unknown[]> = {};
  for (const key of ["watches", "purchases", "claims"]) {
    const value = data[key] ?? [];
    if (!Array.isArray(value)) return fail(`${key} must be a list`);
    lists[key] = value;
  }
  const watchlist: Watchlist = {
    watches: lists.watches!.map((entry, i) => readWatch(entry, `watches[${i}]`, fail)),
    purchases: lists.purchases!.map((entry, i) => readPurchase(entry, `purchases[${i}]`, fail)),
    claims: lists.claims!.map((entry, i) => readClaim(entry, `claims[${i}]`, fail)),
  };
  checkIntegrity(watchlist, fail);
  return watchlist;
}

/**
 * Writes the watchlist atomically: to a temporary file in the same directory, then renamed over the
 * original, so a failed write leaves the original intact. Prices are written back in euros.
 */
export function saveWatchlist(path: string, watchlist: Watchlist): void {
  const file = {
    watches: watchlist.watches.map((watch) => ({
      ...watch,
      target_price: toAmount(watch.target_price),
      ...(watch.last_price === undefined ? {} : { last_price: toAmount(watch.last_price) }),
    })),
    purchases: watchlist.purchases.map((purchase) => ({ ...purchase, paid_price: toAmount(purchase.paid_price) })),
    claims: watchlist.claims,
  };
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    writeFileSync(temp, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/** The purchase a claim names, by shop and order number. */
export function purchaseFor(watchlist: Watchlist, claim: { shop: string; order_number: string }): Purchase | undefined {
  return watchlist.purchases.find((p) => p.shop === claim.shop && p.order_number === claim.order_number);
}

/** The claim for a purchase, in any state. */
export function claimFor(watchlist: Watchlist, purchase: { shop: string; order_number: string }): Claim | undefined {
  return watchlist.claims.find((c) => c.shop === purchase.shop && c.order_number === purchase.order_number);
}

type Fail = (message: string) => never;

function checkIntegrity(watchlist: Watchlist, fail: Fail) {
  const orders = new Set<string>();
  watchlist.purchases.forEach((purchase, i) => {
    const key = JSON.stringify([purchase.shop, purchase.order_number]);
    if (orders.has(key)) {
      fail(`purchases[${i}]: order number ${purchase.order_number} already names a purchase at ${purchase.shop}; an order number names one purchase per shop`);
    }
    orders.add(key);
  });
  const claimed = new Set<string>();
  watchlist.claims.forEach((claim, i) => {
    const key = JSON.stringify([claim.shop, claim.order_number]);
    if (!orders.has(key)) fail(`claims[${i}] (${claim.shop} order ${claim.order_number}) names no recorded purchase`);
    if (claimed.has(key)) fail(`claims[${i}] (${claim.shop} order ${claim.order_number}) is a second claim for one purchase`);
    claimed.add(key);
  });
}

function readWatch(entry: unknown, at: string, fail: Fail): Watch {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkProduct(entry, at, fail);
  checkOneOf(entry, "state", WATCH_STATES, at, fail);
  checkDate(entry, "added", at, fail);
  if (entry.last_checked !== undefined) checkDate(entry, "last_checked", at, fail);
  return {
    ...(entry as unknown as Watch),
    target_price: readPrice(entry, "target_price", at, fail),
    ...(entry.last_price === undefined ? {} : { last_price: readPrice(entry, "last_price", at, fail) }),
  };
}

function readPurchase(entry: unknown, at: string, fail: Fail): Purchase {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkProduct(entry, at, fail);
  checkDate(entry, "date", at, fail);
  checkString(entry, "order_number", at, fail);
  return { ...(entry as unknown as Purchase), paid_price: readPrice(entry, "paid_price", at, fail) };
}

function readClaim(entry: unknown, at: string, fail: Fail): Claim {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkString(entry, "order_number", at, fail);
  checkOneOf(entry, "state", CLAIM_STATES, at, fail);
  for (const key of ["drafted", "sent"]) if (entry[key] !== undefined) checkDate(entry, key, at, fail);
  if (entry.reference !== undefined) checkString(entry, "reference", at, fail);
  return entry as unknown as Claim;
}

function checkString(entry: Record<string, unknown>, key: string, at: string, fail: Fail) {
  if (typeof entry[key] !== "string" || entry[key] === "") fail(`${at}.${key} must be a non-empty string`);
}

function checkProduct(entry: Record<string, unknown>, at: string, fail: Fail) {
  if (typeof entry.product !== "string" || !PRODUCT_NAME.test(entry.product)) {
    fail(`${at}.product must be letters, digits, ".", "_" or "-"`);
  }
}

function readPrice(entry: Record<string, unknown>, key: string, at: string, fail: Fail): Cents {
  const cents = centsFromNumber(entry[key]);
  if (cents === undefined) return fail(`${at}.${key} must be a price, 0 or more, with at most two decimals`);
  return cents;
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

/** `date` plus `days` calendar days. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export const SUNDAY = 0;
export const SATURDAY = 6;

/** The day of the week of `date`, from `SUNDAY` (0) to `SATURDAY` (6). */
export function weekday(date: CalendarDate): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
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
