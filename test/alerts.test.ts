// The alert email: one line per dropped watch, and nothing about purchases.
import { describe, expect, it } from "vitest";
import { buildAlertEmail } from "../src/alerts.ts";
import { loadShops } from "../src/shop.ts";
import type { Watch } from "../src/watchlist.ts";

const shopA = loadShops("shops").find((s) => s.name === "shop-a")!;
const shopB = { ...shopA, name: "shop-b", display_name: "Shop B", price: { ...shopA.price, url: "http://localhost:8081/" } };

const dropped = (shop: string, product: string, last_price: number, last_checked: string): Watch => ({
  shop,
  product,
  target_price: 29900,
  state: "dropped",
  added: "2026-12-01",
  last_price,
  last_checked,
});

describe("the alert email", () => {
  const email = buildAlertEmail([
    { watch: dropped("shop-a", "A-MON27", 28900, "2026-12-05"), shop: shopA },
    { watch: dropped("shop-b", "B-KBD01", 4999, "2026-12-06"), shop: { ...shopB, currency: "EUR" } },
  ]);

  it("has one line per watch with shop, product, last price, target, reading date and URL", () => {
    expect(email.text).toContain("shop-a  A-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-05  http://localhost:8080/");
    expect(email.text).toContain("shop-b  B-KBD01  49.99 EUR, target 299.00 EUR, read 2026-12-06  http://localhost:8081/");
  });

  it("says in the subject how many products dropped", () => {
    expect(email.subject).toBe("price-watch: 2 products below your target price");
    const one = buildAlertEmail([{ watch: dropped("shop-a", "A-MON27", 28900, "2026-12-05"), shop: shopA }]);
    expect(one.subject).toBe("price-watch: 1 product below your target price");
  });

  it("mentions no order number or price paid, even when the product was bought", () => {
    // The email is built from watches only; a purchase of A-MON27 (order A-1000001, paid 329.00) is not passed in.
    expect(email.text).not.toContain("A-1000001");
    expect(email.text).not.toContain("329");
    expect(email.text).not.toMatch(/order|paid/i);
  });
});
