// The watchlist: a local JSON file (git-ignored watchlist.json) with two kinds of entry.
// A watch follows one product's price against a target; a claim follows one price-protection claim.
// No personal data beyond what a claim needs: the buyer's name and email are not stored here.
import { readFileSync } from "node:fs";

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
  date: CalendarDate;
  paid_price: number;
  order_number: string;
}

export interface Claim {
  shop: string;
  product: string;
  purchase: Purchase;
  state: ClaimState;
  drafted?: CalendarDate;
  sent?: CalendarDate;
  /** The shop's claim reference from its receipt, such as "SA-123456". */
  reference?: string;
}

export interface Watchlist {
  watches: Watch[];
  claims: Claim[];
}

export class WatchlistError extends Error {}

/** Loads and validates the watchlist. A missing file is an empty watchlist. */
export function loadWatchlist(path: string = DEFAULT_WATCHLIST_PATH): Watchlist {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { watches: [], claims: [] };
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
  if (!isRecord(data)) return fail("expected an object with watches and claims");
  const watches = data.watches ?? [];
  const claims = data.claims ?? [];
  if (!Array.isArray(watches)) return fail("watches must be a list");
  if (!Array.isArray(claims)) return fail("claims must be a list");
  watches.forEach((entry, i) => checkWatch(entry, `watches[${i}]`, fail));
  claims.forEach((entry, i) => checkClaim(entry, `claims[${i}]`, fail));
  return { watches, claims } as Watchlist;
}

type Fail = (message: string) => never;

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

function checkClaim(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkString(entry, "shop", at, fail);
  checkString(entry, "product", at, fail);
  checkOneOf(entry, "state", CLAIM_STATES, at, fail);
  const purchase = entry.purchase;
  if (!isRecord(purchase)) return fail(`${at}.purchase must be an object`);
  checkDate(purchase, "date", `${at}.purchase`, fail);
  checkPrice(purchase, "paid_price", `${at}.purchase`, fail);
  checkString(purchase, "order_number", `${at}.purchase`, fail);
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
