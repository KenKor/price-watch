import { describe, expect, it } from "vitest";
import { loadShops, parseShop, productSelector, productUrl } from "../src/shop.ts";

const VALID = `
name: shop-x
display_name: Shop X
currency: EUR
price:
  source: product-page
  url: http://localhost:8080/
  selector: "#price"
  product_when: '#item[data-sku="{{ product }}"]'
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

  it("rejects a shop file that does not say how to recognise the product's page", () => {
    const text = VALID.replace(/^  product_when: .*\n/m, "");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(
      /shop-x.yaml: .*\{\{ product \}\} in price.url.*price.product_when/,
    );
  });

  it("rejects a product_when that does not name the product", () => {
    const text = VALID.replace(`'#item[data-sku="{{ product }}"]'`, `"#item"`);
    expect(() => parseShop("shop-x.yaml", text)).toThrow(/shop-x.yaml: price.product_when must contain \{\{ product \}\}/);
  });

  it("accepts {{ product }} in price.url instead of product_when", () => {
    const text = VALID.replace(/^  product_when: .*\n/m, "").replace(
      "url: http://localhost:8080/",
      "url: http://localhost:8080/p/{{ product }}",
    );
    expect(parseShop("shop-x.yaml", text).price.url).toBe("http://localhost:8080/p/{{ product }}");
  });

  it("rejects a claim window that is not a positive whole number of days", () => {
    const text = VALID.replace("window_days: 30", "window_days: -1");
    expect(() => parseShop("shop-x.yaml", text)).toThrow(/claim.window_days/);
  });
});

describe("the watched product in a shop file", () => {
  const perProduct = parseShop(
    "shop-y.yaml",
    VALID.replace(/^  product_when: .*\n/m, "").replace("url: http://localhost:8080/", "url: http://localhost:8080/p/{{ product }}?ref=pw"),
  );
  const fixed = parseShop("shop-x.yaml", VALID);

  it("fills {{ product }} into price.url", () => {
    expect(productUrl(perProduct, "A-MON27")).toBe("http://localhost:8080/p/A-MON27?ref=pw");
  });

  it("keeps a price.url without {{ product }} as it is", () => {
    expect(productUrl(fixed, "A-MON27")).toBe("http://localhost:8080/");
  });

  it("escapes the product in price.url so it stays one path segment", () => {
    expect(productUrl(perProduct, "A/MON 27?x")).toBe("http://localhost:8080/p/A%2FMON%2027%3Fx?ref=pw");
  });

  it("fills {{ product }} into product_when", () => {
    expect(productSelector(fixed, "A-MON27")).toBe('#item[data-sku="A-MON27"]');
  });

  it("has no product selector when the shop file has no product_when", () => {
    expect(productSelector(perProduct, "A-MON27")).toBeUndefined();
  });

  it.each(['A-MON27"], body, [x="', "A-MON27\\"])("refuses the product %s", (product) => {
    expect(() => productSelector(fixed, product)).toThrow(/a product cannot contain " or \\/);
    expect(() => productUrl(perProduct, product)).toThrow(/a product cannot contain " or \\/);
  });
});
