// The watchlist: a local JSON file (git-ignored watchlist.json) with three lists.
// A watch follows one product's price against a target; a purchase records something bought, whether
// or not a claim follows; a claim follows one price-protection claim and names its purchase by
// (shop, order_number). Personal data stops at order numbers and prices: the buyer's name and email
// are never stored here.
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Shop } from "./shop.ts";

export const DEFAULT_WATCHLIST_PATH = "price-watch-watchlist.json";

/** The watchlist's earlier name. A file by this name is refused while the watchlist itself is missing. */
export const OLD_WATCHLIST_NAME = "watchlist.json";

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

/** Something the person bought; it exists whether or not a claim ever follows. */
export interface Purchase {
  /** The shop file's name, such as "shop-a". */
  shop: string;
  /** The product as the shop names it, such as its SKU. */
  product: string;
  date: CalendarDate;
  /** The price paid, in the shop's currency. */
  paid_price: number;
  /** The shop's order number; with `shop`, it identifies the purchase. */
  order_number: string;
}

/** A claim names its purchase by `(shop, order_number)`; the purchase has the product and price. */
export interface Claim {
  /** With `order_number`, names the purchase this claim is for. */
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

/**
 * Refuses to go on while the watchlist at `path` is missing but a `watchlist.json` beside it exists:
 * a missing watchlist reads as empty, so the user's watches, purchases and claims would be ignored
 * without a word, and the next save would start a new file beside the old one.
 */
export function refuseOldWatchlistName(path: string): void {
  if (basename(path) === OLD_WATCHLIST_NAME) return;
  const old = join(dirname(path), OLD_WATCHLIST_NAME);
  if (existsSync(path) || !existsSync(old)) return;
  throw new WatchlistError(
    `${old}: the watchlist is now called ${basename(path)}. Rename ${old} to ${path} and run the command again; nothing was changed.`,
  );
}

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
  checkKnownKeys(data, WATCHLIST_FIELDS, "watchlist", "the file", fail);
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

/** The key that identifies a purchase, and the claim that names it. */
export function purchaseKey(entry: { shop: string; order_number: string }): string {
  return JSON.stringify([entry.shop, entry.order_number]);
}

/** `(shop, order_number)` is unique among purchases; each claim names one, and no purchase has two claims. */
function checkReferences(list: Watchlist, fail: Fail) {
  const purchaseAt = new Map<string, number>();
  list.purchases.forEach((purchase, i) => {
    const key = purchaseKey(purchase);
    const first = purchaseAt.get(key);
    if (first !== undefined) {
      fail(`purchases[${i}] repeats ${purchase.shop} order ${purchase.order_number} from purchases[${first}]`);
    }
    purchaseAt.set(key, i);
  });
  const claimAt = new Map<string, number>();
  list.claims.forEach((claim, i) => {
    const key = purchaseKey(claim);
    if (!purchaseAt.has(key)) {
      fail(`claims[${i}] names ${claim.shop} order ${claim.order_number}, which is not in purchases`);
    }
    const first = claimAt.get(key);
    if (first !== undefined) {
      fail(`claims[${i}] is a second claim for ${claim.shop} order ${claim.order_number}, after claims[${first}]`);
    }
    claimAt.set(key, i);
  });
}

// The fields each entry has: the loader refuses any other key, and saveWatchlist writes only these,
// so load then save loses nothing and a buyer's name or email never reaches the file. A Record over
// keyof, so a field added to the model must be listed here too.
const WATCHLIST_FIELDS: Record<keyof Watchlist, true> = { watches: true, purchases: true, claims: true };
const WATCH_FIELDS: Record<keyof Watch, true> = {
  shop: true, product: true, target_price: true, state: true, added: true, last_checked: true, last_price: true,
};
const PURCHASE_FIELDS: Record<keyof Purchase, true> = {
  shop: true, product: true, date: true, paid_price: true, order_number: true,
};
const CLAIM_FIELDS: Record<keyof Claim, true> = {
  shop: true, order_number: true, state: true, drafted: true, sent: true, reference: true,
};

/** The mode of a watchlist the tool creates: it holds order numbers and prices paid, so only its owner reads it. */
const NEW_WATCHLIST_MODE = 0o600;

/** The errors chmod gives on a file we just created when its filesystem cannot store the mode. */
const FILESYSTEM_WITHOUT_MODES: readonly (string | undefined)[] = ["EPERM", "ENOTSUP"];

/**
 * Writes the watchlist as JSON, the shape `loadWatchlist` reads. Only the model's own fields are
 * written: order numbers and prices, never the buyer's name or email. The file is replaced whole,
 * keeping the permissions of the file it replaces; a new watchlist gets `NEW_WATCHLIST_MODE`.
 */
export function saveWatchlist(list: Watchlist, path: string = DEFAULT_WATCHLIST_PATH): void {
  const data = {
    watches: list.watches.map((entry) => pick(entry, WATCH_FIELDS)),
    purchases: list.purchases.map((entry) => pick(entry, PURCHASE_FIELDS)),
    claims: list.claims.map((entry) => pick(entry, CLAIM_FIELDS)),
  };
  const existing = statSync(path, { throwIfNoEntry: false });
  const mode = existing ? existing.mode & 0o777 : NEW_WATCHLIST_MODE;
  // Write beside it, then rename over it: a crash mid-write leaves the old file whole. The partial
  // file is made new ("wx" refuses one that is there), so a partial left by an earlier crash does not
  // lend it its mode, and is created readable by its owner only; chmod then sets the mode exactly,
  // whatever the umask.
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  writeFileSync(partial, `${JSON.stringify(data, null, 2)}\n`, { mode: NEW_WATCHLIST_MODE, flag: "wx" });
  try {
    chmodSync(partial, mode);
  } catch (error) {
    // A filesystem without permission bits (a FAT-formatted stick) refuses the change; the file
    // there has the mount's mode whatever we ask, so the save goes on.
    if (!FILESYSTEM_WITHOUT_MODES.includes((error as NodeJS.ErrnoException).code)) throw error;
  }
  renameSync(partial, path);
}

function pick<T extends object>(entry: T, fields: Record<keyof T, true>): Partial<T> {
  const picked: Partial<T> = {};
  for (const field of Object.keys(fields) as (keyof T)[]) if (entry[field] !== undefined) picked[field] = entry[field];
  return picked;
}

type Fail = (message: string) => never;

function checkWatch(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  checkKnownKeys(entry, WATCH_FIELDS, "watch", at, fail);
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
  checkKnownKeys(entry, PURCHASE_FIELDS, "purchase", at, fail);
  checkString(entry, "shop", at, fail);
  checkString(entry, "product", at, fail);
  checkDate(entry, "date", at, fail);
  checkPrice(entry, "paid_price", at, fail);
  checkString(entry, "order_number", at, fail);
}

function checkClaim(entry: unknown, at: string, fail: Fail) {
  if (!isRecord(entry)) return fail(`${at} must be an object`);
  const newShape = `write the claim as { "shop", "order_number", "state" } naming its purchase`;
  if (entry.purchase !== undefined) {
    fail(`${at} embeds its purchase, which is the old shape: move the purchase to the purchases list and ${newShape}`);
  }
  for (const key of ["product", "paid_price", "date"]) {
    if (entry[key] !== undefined) fail(`${at} carries ${key}, which belongs on its purchase: ${newShape}`);
  }
  checkKnownKeys(entry, CLAIM_FIELDS, "claim", at, fail);
  checkString(entry, "shop", at, fail);
  checkString(entry, "order_number", at, fail);
  checkOneOf(entry, "state", CLAIM_STATES, at, fail);
  for (const key of ["drafted", "sent"]) if (entry[key] !== undefined) checkDate(entry, key, at, fail);
  if (entry.reference !== undefined) checkString(entry, "reference", at, fail);
}

function checkKnownKeys(entry: Record<string, unknown>, fields: object, what: string, at: string, fail: Fail) {
  const known = Object.keys(fields);
  for (const key of Object.keys(entry)) {
    if (!known.includes(key)) fail(`${at} has ${key}, which a ${what} does not have; it has ${known.join(", ")}`);
  }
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

/**
 * A price from the watchlist in whole cents, for comparing. The file keeps decimal numbers, and
 * `19.99 * 100` is `1998.9999999999998`; rounding gives `1999`.
 */
export function toCents(price: number): number {
  return Math.round(price * 100);
}

/** Whole cents written as a price with two decimals, as a form value: `32900` is `"329.00"`. */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new RangeError(`expected whole cents, 0 or more, got ${cents}`);
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * The last day a purchase can be claimed: its date plus the shop's `claim.window_days`, inclusive,
 * on calendar dates. A last day that falls on a Saturday or a Sunday moves to the following Monday
 * (D-5). The window is open while `today <= lastClaimable(...)`.
 */
export function lastClaimable(purchase: Purchase, shop: Pick<Shop, "claim">): CalendarDate {
  const last = addDays(purchase.date, shop.claim.window_days);
  const weekday = new Date(`${last}T00:00:00Z`).getUTCDay();
  if (weekday === 6) return addDays(last, 2);
  if (weekday === 0) return addDays(last, 1);
  return last;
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
