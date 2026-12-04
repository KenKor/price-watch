// Contract test: the shop file for shop A must match our recorded copy of its page.
// The fixture is a shop's page, so it is untrusted content: we only read its structure.
import { readFileSync } from "node:fs";
import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import { loadShops, productSelector } from "../src/shop.ts";

const shop = loadShops("shops").find((s) => s.name === "shop-a")!;
const page = parse(readFileSync("test/fixtures/shop-a-page.html", "utf8"));
const form = page.querySelector(shop.claim.form.selector);

describe("shop-a shop file against the recorded page", () => {
  it("finds the price", () => {
    expect(page.querySelector(shop.price.selector)).not.toBeNull();
  });

  it("finds the product", () => {
    // Also proves that the HTML parser matches a quoted-attribute selector exactly: not another
    // product, and not a product whose SKU is a prefix of A-MON27.
    expect(productSelector(shop, "A-MON27")).toBe('#product[data-sku="A-MON27"]');
    expect(page.querySelector(productSelector(shop, "A-MON27")!)).not.toBeNull();
    expect(page.querySelector(productSelector(shop, "A-MON28")!)).toBeNull();
    expect(page.querySelector(productSelector(shop, "A-MON2")!)).toBeNull();
  });

  it("finds the in-stock marker", () => {
    expect(page.querySelector(shop.price.in_stock_when!)).not.toBeNull();
  });

  it("finds the claim form", () => {
    expect(form).not.toBeNull();
  });

  it.each(Object.keys(shop.claim.form.fields))("has a claim field named %s", (field) => {
    expect(form?.querySelector(`[name="${field}"]`)).not.toBeNull();
  });

  it("finds the submit button inside the form", () => {
    expect(form?.querySelector(shop.claim.form.submit)).not.toBeNull();
  });

  it("finds the receipt element", () => {
    expect(page.querySelector(shop.claim.receipt.selector)).not.toBeNull();
  });
});
