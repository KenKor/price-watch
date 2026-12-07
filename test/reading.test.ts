// Readings of the recorded Shop A page and of variants made by editing its text.
// The page is untrusted content: only the elements the shop file names may count.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createReader, failureMessage, readPage } from "../src/reading.ts";
import { loadShops } from "../src/shop.ts";

const shop = loadShops("shops").find((s) => s.name === "shop-a")!;
const page = readFileSync("test/fixtures/shop-a-page.html", "utf8");
const PRICE_ELEMENT = '<span class="price" id="price" data-currency="EUR">€ 329.00</span>';

const withPriceText = (text: string) => page.replace(PRICE_ELEMENT, PRICE_ELEMENT.replace("€ 329.00", text));

describe("reading a product page", () => {
  it("reads the recorded page: in stock at 329.00", () => {
    expect(readPage(page, shop, "A-MON27")).toEqual({ ok: true, price: 32900, inStock: true });
  });

  it.each([
    ["€ 329.00", 32900],
    ["€329", 32900],
    ["EUR 329.5", 32950],
    ["€ 289.99", 28999],
    ["  € 289.99\n  ", 28999],
  ])("reads the price text %j as %i cents", (text, cents) => {
    expect(readPage(withPriceText(text), shop, "A-MON27")).toEqual({ ok: true, price: cents, inStock: true });
  });

  it.each(["1.299,00", "from € 289.00", "€ 1,299.00", "", "€ 289.999", "€  289.00", "€ .50"])(
    "refuses the price text %j",
    (text) => {
      expect(readPage(withPriceText(text), shop, "A-MON27")).toEqual({ ok: false, reason: "price text is not a price" });
    },
  );

  it.each(["$ 289.00", "£289", "USD 289.00"])("refuses %j as not in the shop's currency", (text) => {
    expect(readPage(withPriceText(text), shop, "A-MON27")).toEqual({ ok: false, reason: "price is not in EUR" });
  });

  it("fails when no element holds the price", () => {
    const variant = page.replace('id="price"', 'id="cost"');
    expect(readPage(variant, shop, "A-MON27")).toEqual({ ok: false, reason: "no price on the page" });
  });

  it("reads only the first element that matches the price selector", () => {
    const variant = page.replace("<main>", '<main><span id="price">€ 1.00</span>');
    expect(readPage(variant, shop, "A-MON27")).toEqual({ ok: true, price: 100, inStock: true });
  });

  it("fails when the page is for another product", () => {
    expect(readPage(page, shop, "A-MON28")).toEqual({ ok: false, reason: "page is not for A-MON28" });
  });

  it("is out of stock, with its price, when the stock marker is missing", () => {
    const variant = page.replace('id="stock"', 'id="sold-out"');
    expect(readPage(variant, shop, "A-MON27")).toEqual({ ok: true, price: 32900, inStock: false });
  });

  it("is in stock when the shop file names no stock marker", () => {
    const noMarker = { ...shop, price: { ...shop.price, in_stock_when: undefined } };
    const variant = page.replace('id="stock"', 'id="sold-out"');
    expect(readPage(variant, noMarker, "A-MON27")).toEqual({ ok: true, price: 32900, inStock: true });
  });

  it("names the shop, the product and the reason, and never quotes the page", () => {
    const reading = readPage(withPriceText("call us for the price"), shop, "A-MON27");
    expect(reading.ok).toBe(false);
    const message = failureMessage(shop, "A-MON27", reading.ok ? "" : reading.reason);
    expect(message).toContain("shop-a");
    expect(message).toContain("A-MON27");
    expect(message).toContain("price text is not a price");
    expect(message).not.toContain("call us");
  });
});

describe("fetching a product page", () => {
  function fakeFetch(respond: (url: string) => Response | Promise<Response>) {
    const requests: string[] = [];
    const fetch = async (input: string | URL | Request) => {
      const url = String(input);
      requests.push(url);
      return respond(url);
    };
    return { fetch: fetch as typeof globalThis.fetch, requests };
  }

  it("requests the shop file's URL once for two watches on it", async () => {
    const { fetch, requests } = fakeFetch(() => new Response(page));
    const read = createReader(fetch);
    const [first, second] = await Promise.all([read(shop, "A-MON27"), read(shop, "A-MON28")]);
    expect(requests).toEqual(["http://localhost:8080/"]);
    expect(first).toEqual({ ok: true, price: 32900, inStock: true });
    expect(second).toEqual({ ok: false, reason: "page is not for A-MON28" });
  });

  it("requests each URL of a run once, even one after the other", async () => {
    const other = { ...shop, name: "shop-b", price: { ...shop.price, url: "http://localhost:8081/" } };
    const { fetch, requests } = fakeFetch(() => new Response(page));
    const read = createReader(fetch);
    await read(shop, "A-MON27");
    await read(other, "A-MON27");
    await read(shop, "A-MON27");
    expect(requests).toEqual(["http://localhost:8080/", "http://localhost:8081/"]);
  });

  it("gives HTTP 404 for a page that is not found", async () => {
    const { fetch } = fakeFetch(() => new Response("gone", { status: 404 }));
    expect(await createReader(fetch)(shop, "A-MON27")).toEqual({ ok: false, reason: "HTTP 404" });
  });

  it("gives a fixed reason when the page cannot be fetched", async () => {
    const { fetch } = fakeFetch(() => Promise.reject(new TypeError("fetch failed: getaddrinfo ENOTFOUND")));
    expect(await createReader(fetch)(shop, "A-MON27")).toEqual({ ok: false, reason: "page could not be fetched" });
  });
});
