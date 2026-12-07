// A reading: what one check of a product page found, its price and whether it is in stock, or a failed
// reading. The page is untrusted content: only the elements the shop file names are read, and a failure
// reason is always one of a fixed set of messages that never quote the page.
import { parse } from "node-html-parser";
import { type Cents, centsFromText } from "./money.ts";
import { type Shop, productCheck } from "./shop.ts";

export type Reading = { ok: true; price: Cents; inStock: boolean } | { ok: false; reason: string };

/** Currency symbols a price text may use, by the code they stand for. Kept small on purpose. */
const SYMBOLS: Record<string, string> = { "€": "EUR", $: "USD", "£": "GBP" };

const PRICE_TEXT = /^(€|\$|£|[A-Z]{3})\s?(\d+(?:\.\d{1,2})?)$/;

/** Reads one product's price and stock from a product page's HTML. */
export function readPage(html: string, shop: Shop, product: string): Reading {
  const root = parse(html);
  if (root.querySelector(productCheck(shop, product)) === null) {
    return { ok: false, reason: `page is not for ${product}` };
  }
  const element = root.querySelector(shop.price.selector);
  if (element === null) return { ok: false, reason: "no price on the page" };
  const match = PRICE_TEXT.exec(element.text.trim());
  const price = match === null ? undefined : centsFromText(match[2]!);
  if (match === null || price === undefined) return { ok: false, reason: "price text is not a price" };
  const currency = SYMBOLS[match[1]!] ?? match[1]!;
  if (currency !== shop.currency) return { ok: false, reason: `price is not in ${shop.currency}` };
  const inStock = shop.price.in_stock_when === undefined || root.querySelector(shop.price.in_stock_when) !== null;
  return { ok: true, price, inStock };
}

/** The message for a failed reading: the shop, the product and the fixed reason, nothing from the page. */
export function failureMessage(shop: Shop, product: string, reason: string): string {
  return `${shop.name} ${product}: no reading, ${reason}`;
}

/** Reads one product at one shop. */
export type Reader = (shop: Shop, product: string) => Promise<Reading>;

type Page = { ok: true; html: string } | { ok: false; reason: string };

/** How long one page request may take before it counts as not fetched. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * A reader for one command run: it requests each shop file's `price.url` with a plain GET, at most once
 * per run, and reads every product from that one response.
 */
export function createReader(fetch: typeof globalThis.fetch): Reader {
  const pages = new Map<string, Promise<Page>>();
  return async (shop, product) => {
    const url = shop.price.url;
    let page = pages.get(url);
    if (page === undefined) {
      page = fetchPage(fetch, url);
      pages.set(url, page);
    }
    const fetched = await page;
    return fetched.ok ? readPage(fetched.html, shop, product) : fetched;
  };
}

async function fetchPage(fetch: typeof globalThis.fetch, url: string): Promise<Page> {
  try {
    const response = await fetch(url, { method: "GET", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
    return { ok: true, html: await response.text() };
  } catch {
    return { ok: false, reason: "page could not be fetched" };
  }
}
