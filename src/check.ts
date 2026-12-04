// `check`: one look at each due watch's product page. It reads the price and stock, moves the watch
// through its states, and drafts a claim for each purchase a price-protection drop makes claimable.
//
// A shop's page is untrusted content. Exactly three things are read from it: the text of the first
// element matching `price.selector`, whether `price.in_stock_when` matches, and whether
// `price.product_when` matches. Nothing else on the page is read, printed or stored, and a failure
// is told by a fixed reason that never quotes the page.
import { parse } from "node-html-parser";
import { type Shop, ShopError, productSelector, productUrl, urlNamesProduct } from "./shop.ts";
import {
  type CalendarDate,
  type Claim,
  type Purchase,
  type Watch,
  type WatchState,
  type Watchlist,
  lastClaimable,
  toCents,
} from "./watchlist.ts";

/** Fetches a URL; `check` needs only the status and the body text. Tests inject one. */
export type Fetch = (url: string) => Promise<Pick<Response, "status" | "text">>;

/** What one check of a product page found. */
export type Reading =
  | { ok: true; cents: number; inStock: boolean }
  | { ok: false; reason: string; gone: boolean };

/** What `checkWatches` did to one watch. */
export interface CheckResult {
  watch: Watch;
  reading: Reading;
  drafted: Claim[];
}

/**
 * Checks every watch in `due` (taken from `list.watches`), updating it in place, and appends the
 * claims drafted to `list.claims`. One request per page URL, so one per shop when its URL is fixed.
 */
export async function checkWatches(
  list: Watchlist,
  due: Watch[],
  shops: Map<string, Shop>,
  today: CalendarDate,
  fetch: Fetch,
): Promise<CheckResult[]> {
  const pages = new Map<string, Promise<Page>>();
  const results: CheckResult[] = [];
  for (const watch of due) {
    // The caller has checked that every due watch's shop has a shop file.
    const shop = shops.get(watch.shop)!;
    const reading = await readWatch(shop, watch.product, pages, fetch);
    let drafted: Claim[] = [];
    if (reading.ok) drafted = applyReading(list, watch, shop, reading, today);
    else watch.state = reading.gone ? "gone" : "stale"; // the last good check's date and price stay
    results.push({ watch, reading, drafted });
  }
  return results;
}

/**
 * Reads one product's page by the same rules as `checkWatches`, and changes nothing: `send claim`
 * uses it to check the price again before a claim.
 */
export function readProductPage(shop: Shop, product: string, fetch: Fetch): Promise<Reading> {
  return readWatch(shop, product, new Map(), fetch);
}

/** A fetched page: its parsed body, or the fixed reason it could not be read. */
type Page = { ok: true; root: ReturnType<typeof parse> } | { ok: false; status?: number; reason: string };

async function readWatch(shop: Shop, product: string, pages: Map<string, Promise<Page>>, fetch: Fetch): Promise<Reading> {
  let url: string;
  let productMatch: string | undefined;
  try {
    url = productUrl(shop, product);
    productMatch = productSelector(shop, product);
  } catch (error) {
    if (error instanceof ShopError) return { ok: false, reason: "product cannot contain \" or \\", gone: false };
    throw error;
  }
  let page = pages.get(url);
  if (page === undefined) {
    page = fetchPage(url, fetch);
    pages.set(url, page);
  }
  const fetched = await page;
  if (!fetched.ok) {
    // A 404 retires the watch only when the URL is this product's own page; on a page shared by
    // every product of the shop, one 404 must not retire them all.
    const gone = fetched.status === 404 && urlNamesProduct(shop);
    return { ok: false, reason: fetched.reason, gone };
  }
  const root = fetched.root;
  if (productMatch !== undefined && root.querySelector(productMatch) === null) {
    return { ok: false, reason: `page is not for ${product}`, gone: false };
  }
  const element = root.querySelector(shop.price.selector);
  if (element === null) return { ok: false, reason: `no element matches ${shop.price.selector}`, gone: false };
  const price = readPrice(element.text, shop.currency);
  if (!price.ok) return { ok: false, reason: price.reason, gone: false };
  const inStock = shop.price.in_stock_when === undefined || root.querySelector(shop.price.in_stock_when) !== null;
  return { ok: true, cents: price.cents, inStock };
}

async function fetchPage(url: string, fetch: Fetch): Promise<Page> {
  let response: Awaited<ReturnType<Fetch>>;
  let body: string;
  try {
    response = await fetch(url);
    if (response.status < 200 || response.status > 299) {
      return { ok: false, status: response.status, reason: `HTTP ${response.status}` };
    }
    body = await response.text();
  } catch {
    return { ok: false, reason: "the request failed" };
  }
  return { ok: true, root: parse(body) };
}

/** Matches an amount: digits with an optional `.` and one or two decimals. */
const AMOUNT = String.raw`(\d+)(?:\.(\d{1,2}))?`;
/** Matches a currency: a three-letter code or a currency symbol. */
const CURRENCY = String.raw`[A-Z]{3}|\p{Sc}`;

/**
 * Reads price text strictly: the currency (its code or symbol) and an amount, in either order, with
 * optional whitespace between them. Anything else is not a price; a guessed format could turn
 * `from € 289.00` or `1.299,00` into a wrong price.
 */
export function readPrice(text: string, currency: string): { ok: true; cents: number } | { ok: false; reason: string } {
  const symbol = currencySymbol(currency);
  const token = `${CURRENCY}|${escapeRegExp(symbol)}`;
  const match = new RegExp(String.raw`^(?:(${token})\s*${AMOUNT}|${AMOUNT}\s*(${token}))$`, "u").exec(text.trim());
  if (match === null) return { ok: false, reason: "price text is not a price" };
  const [, before, whole1, fraction1, whole2, fraction2, after] = match;
  const found = before ?? after;
  if (found !== currency && found !== symbol) return { ok: false, reason: `price is not in ${currency}` };
  const whole = whole1 ?? whole2!;
  const fraction = (fraction1 ?? fraction2 ?? "").padEnd(2, "0");
  return { ok: true, cents: Number(whole) * 100 + Number(fraction) };
}

/** The symbol for a currency code, such as `€` for EUR; the code itself when it has none. */
function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en", { style: "currency", currency }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A good check: records the price, moves the watch, and drafts the claims it makes claimable. */
function applyReading(
  list: Watchlist,
  watch: Watch,
  shop: Shop,
  reading: Reading & { ok: true },
  today: CalendarDate,
): Claim[] {
  watch.last_price = reading.cents / 100;
  watch.last_checked = today;
  watch.state = nextState(watch.state, reading.cents < toCents(watch.target_price), reading.inStock);
  if (!reading.inStock) return [];
  const drafted = list.purchases
    .filter((purchase) => claimable(purchase, watch, shop, reading.cents, today, list.claims))
    .map((purchase): Claim => ({ shop: purchase.shop, order_number: purchase.order_number, state: "drafted", drafted: today }));
  list.claims.push(...drafted);
  return drafted;
}

/**
 * The transition table of a good check. An alerted watch stays alerted while it is below target,
 * so it is not alerted twice; anything else below target and in stock is dropped. Out of stock
 * fires nothing.
 */
function nextState(state: WatchState, belowTarget: boolean, inStock: boolean): WatchState {
  if (belowTarget && state === "alerted") return "alerted";
  if (belowTarget && inStock) return "dropped";
  return "watching";
}

/** A price-protection drop: same shop and product, window open, no claim yet, price below paid. */
function claimable(
  purchase: Purchase,
  watch: Watch,
  shop: Shop,
  cents: number,
  today: CalendarDate,
  claims: Claim[],
): boolean {
  return (
    purchase.shop === watch.shop &&
    purchase.product === watch.product &&
    purchase.date <= today &&
    today <= lastClaimable(purchase, shop) &&
    !claims.some((claim) => claim.shop === purchase.shop && claim.order_number === purchase.order_number) &&
    cents < toCents(purchase.paid_price)
  );
}
