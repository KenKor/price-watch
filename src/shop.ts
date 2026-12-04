// A shop file says how to watch one shop: where its price is, how often to check it, and how to
// claim price protection. Shop files are data: shop-specific behaviour lives in shops/<name>.yaml.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export const DEFAULT_SHOPS_DIR = "shops";

export const PRICE_SOURCES = ["product-page"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export const CLAIM_CHANNELS = ["web-form"] as const;
export type ClaimChannel = (typeof CLAIM_CHANNELS)[number];

/** The placeholder a shop file uses for the watched product, in `price.url` or `price.product_when`. */
const PRODUCT_PLACEHOLDER = /\{\{\s*product\s*\}\}/g;

export interface Price {
  source: PriceSource;
  /** The product page; `{{ product }}` in it is filled in with the watched product. */
  url: string;
  /** The element on the product page that holds the price. */
  selector: string;
  /** An element that is present when the product is in stock. */
  in_stock_when?: string;
  /**
   * A selector template with `{{ product }}` that must match on the page for it to count as the
   * watched product's page, such as '[data-product-id="{{ product }}"]'. Every `{{ product }}`
   * sits inside a double-quoted string, which a product cannot leave: it never contains `"` or `\`.
   */
  product_when?: string;
}

export interface ClaimForm {
  selector: string;
  /** Form field name to value; values may be templates such as "{{ purchase.order_number }}". */
  fields: Record<string, string | boolean>;
  submit: string;
}

export interface Receipt {
  /** The element on the shop's page that holds the claim reference. */
  selector: string;
  /** A regular expression that matches the reference, such as "SA-[0-9]{6}". */
  reference_pattern: string;
}

export interface ClaimPolicy {
  /** Price protection: calendar days after the purchase date. */
  window_days: number;
  channel: ClaimChannel;
  form: ClaimForm;
  receipt: Receipt;
}

export interface Shop {
  name: string;
  display_name: string;
  currency: string;
  price: Price;
  /** How often a watched product is checked, such as "1-day". */
  check_every: string;
  claim: ClaimPolicy;
  /** The kill switch: true makes every send for this shop a dry run, even a confirmed one. */
  dry_run?: boolean;
}

export class ShopError extends Error {}

/** The file each shop was read from, kept beside the shop so the shop stays the file's data. */
const SHOP_FILES = new WeakMap<Shop, string>();

/**
 * Whether the shop's kill switch is on (decision 21): `dry_run: true` in its shop file makes every
 * send for the shop a dry run, even a confirmed one. A shop file without `dry_run` has it off.
 */
export function killSwitchOn(shop: Shop): boolean {
  return shop.dry_run === true;
}

/** The file the shop was read from: `shops/shop-a.yaml` from loadShops, the given name from parseShop. */
export function shopFile(shop: Shop): string {
  return SHOP_FILES.get(shop) ?? shop.name;
}

/** The number of days between checks, from `check_every` such as "1-day" or "7-days". */
export function checkEveryDays(shop: Shop): number {
  return Number.parseInt(shop.check_every, 10);
}

/** Loads and validates every shop file (*.yaml, *.yml) in `dir`. Throws on the first invalid one. */
export function loadShops(dir: string = DEFAULT_SHOPS_DIR): Shop[] {
  return readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .sort()
    .map((file) => {
      const shop = parseShop(file, readFileSync(join(dir, file), "utf8"));
      SHOP_FILES.set(shop, join(dir, file));
      return shop;
    });
}

export function parseShop(file: string, text: string): Shop {
  const fail = (message: string): never => {
    throw new ShopError(`${file}: ${message}`);
  };
  const data: unknown = parse(text);
  if (!isRecord(data)) return fail("expected a YAML mapping");

  for (const key of ["name", "display_name", "currency", "check_every"]) {
    requireString(data, key, key, fail);
  }
  if (!/^[1-9][0-9]*-days?$/.test(data.check_every as string)) {
    fail(`check_every must look like "1-day" or "7-days", got "${data.check_every}"`);
  }
  const price = requireSection(data, "price", fail);
  const claim = requireSection(data, "claim", fail);

  for (const key of ["source", "url", "selector"]) requireString(price, key, `price.${key}`, fail);
  if (!(PRICE_SOURCES as readonly string[]).includes(price.source as string)) {
    fail(`price.source must be one of ${PRICE_SOURCES.join(", ")}, got "${price.source}"`);
  }
  if (price.in_stock_when !== undefined) requireString(price, "in_stock_when", "price.in_stock_when", fail);
  if (price.product_when !== undefined) {
    requireString(price, "product_when", "price.product_when", fail);
    if (!hasProductPlaceholder(price.product_when as string)) {
      fail(`price.product_when must contain {{ product }}, got "${price.product_when}"`);
    }
    if (!productInDoubleQuotes(price.product_when as string)) {
      fail(
        `price.product_when must put {{ product }} inside double quotes, such as ` +
          `'[data-product-id="{{ product }}"]', so a product cannot break out of the selector; ` +
          `got "${price.product_when}"`,
      );
    }
  }
  if (!hasProductPlaceholder(price.url as string) && price.product_when === undefined) {
    fail(
      "price.url must contain {{ product }}, or price.product_when must be set to a selector that " +
        "matches only the product's page; otherwise nothing tells whose page price.url is",
    );
  }

  const window = claim.window_days;
  if (typeof window !== "number" || !Number.isInteger(window) || window < 1) {
    fail(`claim.window_days must be a positive whole number of days, got ${JSON.stringify(window)}`);
  }
  requireString(claim, "channel", "claim.channel", fail);
  if (!(CLAIM_CHANNELS as readonly string[]).includes(claim.channel as string)) {
    fail(`claim.channel must be one of ${CLAIM_CHANNELS.join(", ")}, got "${claim.channel}"`);
  }

  const form = requireSection(claim, "form", fail, "claim.form");
  for (const key of ["selector", "submit"]) requireString(form, key, `claim.form.${key}`, fail);
  const fields = requireSection(form, "fields", fail, "claim.form.fields");
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value !== "string" && typeof value !== "boolean") {
      fail(`claim.form.fields.${name} must be a string or true/false`);
    }
  }

  const receipt = requireSection(claim, "receipt", fail, "claim.receipt");
  for (const key of ["selector", "reference_pattern"]) requireString(receipt, key, `claim.receipt.${key}`, fail);
  try {
    new RegExp(receipt.reference_pattern as string);
  } catch {
    fail(`claim.receipt.reference_pattern is not a valid regular expression`);
  }

  if (data.dry_run !== undefined && typeof data.dry_run !== "boolean") fail(`dry_run must be true or false`);

  const shop = data as unknown as Shop;
  SHOP_FILES.set(shop, file);
  return shop;
}

/**
 * The URL of `product`'s page: `price.url` with `{{ product }}` filled in, escaped as one URL
 * component. Throws ShopError for a product containing `"` or `\`.
 */
export function productUrl(shop: Shop, product: string): string {
  return fillProduct(shop.price.url, product, encodeURIComponent);
}

/**
 * The selector that matches only the page of `product`, from `price.product_when`; undefined when the
 * shop file has none. Throws ShopError for a product that could break out of a quoted selector.
 */
export function productSelector(shop: Shop, product: string): string | undefined {
  const template = shop.price.product_when;
  return template === undefined ? undefined : fillProduct(template, product, (p) => p);
}

/** Whether `price.url` names the product, so its page belongs to one product and not to the whole shop. */
export function urlNamesProduct(shop: Shop): boolean {
  return hasProductPlaceholder(shop.price.url);
}

function fillProduct(template: string, product: string, encode: (product: string) => string): string {
  if (/["\\]/.test(product)) {
    throw new ShopError(`refusing product ${JSON.stringify(product)}: a product cannot contain " or \\`);
  }
  return template.replace(PRODUCT_PLACEHOLDER, () => encode(product));
}

/** Whether every `{{ product }}` in a selector template sits inside a double-quoted CSS string. */
function productInDoubleQuotes(template: string): boolean {
  let quote: string | undefined;
  return template.split(PRODUCT_PLACEHOLDER).every((text, i) => {
    if (i > 0 && quote !== '"') return false;
    for (let j = 0; j < text.length; j++) {
      const c = text[j];
      if (c === "\\") j++;
      else if (quote !== undefined) quote = c === quote ? undefined : quote;
      else if (c === '"' || c === "'") quote = c;
    }
    return true;
  });
}

function hasProductPlaceholder(template: string): boolean {
  return template.search(PRODUCT_PLACEHOLDER) !== -1;
}

function requireSection(
  data: Record<string, unknown>,
  key: string,
  fail: (message: string) => never,
  path: string = key,
): Record<string, unknown> {
  const value = data[key];
  if (value === undefined || value === null) return fail(`missing required section "${path}"`);
  if (!isRecord(value)) return fail(`"${path}" must be a mapping`);
  return value;
}

function requireString(data: Record<string, unknown>, key: string, path: string, fail: (message: string) => never) {
  if (data[key] === undefined) fail(`missing required field "${path}"`);
  if (typeof data[key] !== "string" || data[key] === "") fail(`field "${path}" must be a non-empty string`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
