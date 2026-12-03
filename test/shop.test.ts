import { describe, expect, it } from "vitest";
import { loadShops, parseShop } from "../src/shop.ts";

const VALID = `
name: shop-x
display_name: Shop X
currency: EUR
price:
  source: product-page
  url: http://localhost:8080/
  selector: "#price"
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
});
