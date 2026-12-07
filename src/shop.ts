// A shop file says how to watch one shop: where its price is, how often to check it, and how to
// claim price protection. Shop files are data: shop-specific behaviour lives in shops/<name>.yaml.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseHtml } from "node-html-parser";
import { parse } from "yaml";

export const DEFAULT_SHOPS_DIR = "shops";

export const PRICE_SOURCES = ["product-page"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export const CLAIM_CHANNELS = ["web-form"] as const;
export type ClaimChannel = (typeof CLAIM_CHANNELS)[number];

export interface Price {
  source: PriceSource;
  url: string;
  /** The element on the product page that holds the price. */
  selector: string;
  /** An element that is present when the product is in stock. */
  in_stock_when?: string;
  /** A selector in which {{ product }} stands for the watched product; it must match for a reading to count. */
  product_check: string;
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
  /** A shop is held (every send is a dry run) unless this is exactly false. */
  dry_run?: boolean;
}

export class ShopError extends Error {}

/** The placeholders a claim form field may use. */
export const FORM_PLACEHOLDERS = [
  "purchase.order_number",
  "purchase.paid_price",
  "price.today",
  "buyer.full_name",
  "buyer.email",
] as const;
export type FormPlaceholder = (typeof FORM_PLACEHOLDERS)[number];

/** A {{ name }} placeholder in a template. */
export const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** True unless the shop file releases the shop with `dry_run: false`. */
export function isHeld(shop: Shop): boolean {
  return shop.dry_run !== false;
}

/** The shop file's product check, filled in for one product. */
export function productCheck(shop: Shop, product: string): string {
  return shop.price.product_check.replace(PLACEHOLDER, (whole, name: string) => (name === "product" ? product : whole));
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
    .map((file) => parseShop(file, readFileSync(join(dir, file), "utf8")));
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
  requireString(price, "product_check", "price.product_check", fail);
  const placeholders = [...(price.product_check as string).matchAll(PLACEHOLDER)].map((m) => m[1]);
  if (!placeholders.includes("product")) fail("price.product_check must contain {{ product }}");
  for (const name of placeholders) {
    if (name !== "product") fail(`price.product_check has an unknown placeholder "${name}"; only {{ product }} is known`);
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
    if (typeof value !== "string") continue;
    for (const [, placeholder] of value.matchAll(PLACEHOLDER)) {
      if (!(FORM_PLACEHOLDERS as readonly string[]).includes(placeholder!)) {
        fail(`claim.form.fields.${name} has an unknown placeholder "${placeholder}"; known: ${FORM_PLACEHOLDERS.join(", ")}`);
      }
    }
  }

  const receipt = requireSection(claim, "receipt", fail, "claim.receipt");
  for (const key of ["selector", "reference_pattern"]) requireString(receipt, key, `claim.receipt.${key}`, fail);
  try {
    new RegExp(receipt.reference_pattern as string);
  } catch {
    fail(`claim.receipt.reference_pattern is not a valid regular expression`);
  }

  // Try every selector once, so a typo fails here, naming the field, rather than inside every check.
  // These are tried with node-html-parser, which reads the price, stock and product check. The claim form
  // selectors (form, submit, receipt) run in Playwright, whose engine accepts more, such as
  // `button:has-text("Send")`: such a selector is refused here although Playwright could run it.
  const selectors: Array<[string, unknown]> = [
    ["price.selector", price.selector],
    ["price.in_stock_when", price.in_stock_when],
    ["price.product_check", (price.product_check as string).replace(PLACEHOLDER, "A-0")],
    ["claim.form.selector", form.selector],
    ["claim.form.submit", form.submit],
    ["claim.receipt.selector", receipt.selector],
  ];
  const probe = parseHtml("");
  for (const [path, selector] of selectors) {
    if (typeof selector !== "string") continue;
    try {
      probe.querySelector(selector);
    } catch {
      fail(`${path} is not a valid CSS selector: ${JSON.stringify(selector)}`);
    }
  }

  if (data.dry_run !== undefined && typeof data.dry_run !== "boolean") fail(`dry_run must be true or false`);

  return data as unknown as Shop;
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
