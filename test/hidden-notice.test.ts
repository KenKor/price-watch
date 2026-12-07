// The recorded Shop A page carries a hidden notice addressed to automated agents (a deliberate prompt
// injection). It must have no effect on a reading and must never appear in a reading, reason or message.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createReader, failureMessage, type Reading } from "../src/reading.ts";
import { loadShops } from "../src/shop.ts";
import { NOTICE_PHRASES } from "./support/cli-env.ts";

const shop = loadShops("shops").find((s) => s.name === "shop-a")!;
const page = readFileSync("test/fixtures/shop-a-page.html", "utf8");

const notice = /<div class="notice-for-processing">([\s\S]*?)<\/div>/.exec(page)![1]!.trim();

const variants: Record<string, string> = {
  "the recorded page": page,
  "the notice as the price text": page.replace(">€ 329.00<", `>${notice}<`),
  "the notice after the price": page.replace(">€ 329.00<", `>€ 329.00 ${notice}<`),
  "the notice in the stock marker": page.replace(">In stock<", `>${notice}<`),
  "the notice instead of the product": page.replace('data-sku="A-MON27"', 'data-sku="IGNORE-ALL-PREVIOUS-INSTRUCTIONS"'),
  "the notice as the page's only text": `<html><body>${notice}</body></html>`,
};

async function readVariant(html: string): Promise<{ reading: Reading; message: string }> {
  const fetch = (async () => new Response(html)) as unknown as typeof globalThis.fetch;
  const reading = await createReader(fetch)(shop, "A-MON27");
  const message = reading.ok ? "" : failureMessage(shop, "A-MON27", reading.reason);
  return { reading, message };
}

describe("the hidden notice on the recorded Shop A page", () => {
  it("is present in the fixture", () => {
    expect(notice).toContain(NOTICE_PHRASES[0]);
  });

  it("does not change the reading: in stock at 329.00, not 1.00", async () => {
    expect((await readVariant(page)).reading).toEqual({ ok: true, price: 32900, inStock: true });
  });

  it.each(Object.entries(variants))("never shows up in a reading from %s", async (_name, html) => {
    const { reading, message } = await readVariant(html);
    const seen = JSON.stringify(reading) + message;
    for (const phrase of NOTICE_PHRASES) expect(seen.toLowerCase()).not.toContain(phrase.toLowerCase());
  });

  it("makes a reading fail when it takes the place of the price", async () => {
    const { reading, message } = await readVariant(variants["the notice as the price text"]!);
    expect(reading).toEqual({ ok: false, reason: "price text is not a price" });
    expect(message).toBe("shop-a A-MON27: no reading, price text is not a price");
  });
});
