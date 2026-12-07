// The fixtures stand in for real people and shops, so they must hold only invented details.
import { describe, expect, it } from "vitest";
import { BUYER, BUYER_VARS } from "./fixtures/buyer.ts";

const RESERVED = /(^|\.)(example\.(com|net|org)|[a-z0-9-]+\.(example|test|invalid))$/;

describe("the made-up buyer", () => {
  it("has an email address on a reserved example domain", () => {
    expect(BUYER.email.split("@")[1]).toMatch(RESERVED);
  });

  it("has an obviously invented name", () => {
    expect(BUYER.full_name).toMatch(/Example/);
  });

  it("uses only reserved example hosts in its environment variables", () => {
    expect(BUYER_VARS.PRICE_WATCH_BUYER_EMAIL).toBe(BUYER.email);
    expect(new URL(BUYER_VARS.PRICE_WATCH_SMTP_URL!).hostname).toMatch(RESERVED);
  });
});
