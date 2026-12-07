import { describe, expect, it } from "vitest";
import { isHeld, loadShops, parseShop } from "../src/shop.ts";

const VALID = `
name: shop-x
display_name: Shop X
currency: EUR
price:
  source: product-page
  url: http://localhost:8080/
  selector: "#price"
  product_check: '#product[data-sku="{{ product }}"]'
check_every: 1-day
claim:
  window_days: 30
  channel: web-form
  form:
    selector: "form#claim"
    fields:
      order_number: "{{ purchase.order_number }}"
    submit: "button#go"
  receipt:
    selector: "#thanks"
    reference_pattern: "SX-[0-9]{4}"
`;

describe("shop files", () => {
  it("loads every shop file in shops/", () => {
    const shops = loadShops("shops");
    expect(shops.map((s) => s.name)).toContain("shop-a");
    const shopA = shops.find((s) => s.name === "shop-a")!;
    expect(shopA.price.selector).toBe("#price");
    expect(shopA.claim.window_days).toBe(14);
    expect(shopA.check_every).toBe("1-day");
  });

  it("reads the claim window from the shop file", () => {
    expect(parseShop("shop-x.yaml", VALID).claim.window_days).toBe(30);
  });

  it.each(["price", "claim"])("fails clearly when %s is missing", (section) => {
    const text = VALID.replace(new RegExp(`^${section}:\\n(  .*\\n)+`, "m"), "");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(`shop-x.yaml: missing required section "${section}"`);
  });

  it("rejects a price source it does not know", () => {
    const text = VALID.replace("source: product-page", "source: api");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(/shop-x.yaml: price.source/);
  });

  it("rejects a claim window that is not a positive whole number of days", () => {
    const text = VALID.replace("window_days: 30", "window_days: -1");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(/claim.window_days/);
  });

  it("requires a product check", () => {
    const text = VALID.replace(/^  product_check: .*\n/m, "");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(`shop-x.yaml: missing required field "price.product_check"`);
  });

  it("requires the product check to contain {{ product }}", () => {
    const text = VALID.replace('{{ product }}', "A-MON27");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(/price.product_check must contain \{\{ product \}\}/);
  });

  it("accepts every known placeholder in form fields", () => {
    const text = VALID.replace(
      '      order_number: "{{ purchase.order_number }}"',
      [
        '      order_number: "{{ purchase.order_number }}"',
        '      paid: "{{ purchase.paid_price }}"',
        '      today: "EUR {{price.today}}"',
        '      name: "{{ buyer.full_name }}"',
        '      email: "{{ buyer.email }}"',
        "      fixed: plain text",
        "      tick: true",
      ].join("\n"),
    );
    expect(Object.keys(parseShop("shop-x.yaml", text).claim.form.fields)).toHaveLength(7);
  });

  it("refuses a form field with an unknown placeholder", () => {
    const text = VALID.replace("{{ purchase.order_number }}", "{{ purchase.order_nr }}");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(
      /claim.form.fields.order_number.*unknown placeholder "purchase.order_nr"/,
    );
  });

  it.each([
    ["missing", "", true],
    ["true", "dry_run: true\n", true],
    ["false", "dry_run: false\n", false],
  ])("treats a shop with dry_run %s as held or not", (_label, line, held) => {
    expect(isHeld(parseShop("shop-x.yaml", VALID + line))).toBe(held);
  });

  it("holds shop-a", () => {
    expect(isHeld(loadShops("shops").find((s) => s.name === "shop-a")!)).toBe(true);
  });

  it.each([
    ["price.selector", 'selector: "#price"', 'selector: "#price["'],
    ["price.in_stock_when", 'selector: "#price"', 'selector: "#price"\n  in_stock_when: "#stock["'],
    ["price.product_check", `product_check: '#product[data-sku="{{ product }}"]'`, `product_check: '#product[data-sku="{{ product }}"'`],
    ["claim.form.selector", 'selector: "form#claim"', 'selector: "form#claim::before"'],
    ["claim.form.submit", 'submit: "button#go"', 'submit: "button:not(#go"'],
    ["claim.receipt.selector", 'selector: "#thanks"', 'selector: "#thanks["'],
  ])("refuses a selector that does not parse in %s", (field, from, to) => {
    expect(VALID).toContain(from);
    const text = VALID.replace(from, to);
    expect(() => parseShop("shop-x.yaml", text)).toThrow(new RegExp(`shop-x.yaml: ${field.replaceAll(".", "\\.")} is not a valid CSS selector`));
  });
});
