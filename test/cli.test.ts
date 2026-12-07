import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";

async function run(argv: string[], watches: unknown[] = [], claims: unknown[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "pw-"));
  const watchlistPath = join(dir, "watchlist.json");
  if (watches.length > 0 || claims.length > 0) writeFileSync(watchlistPath, JSON.stringify({ watches, claims }));
  const lines: string[] = [];
  const env: CliEnv = { watchlistPath, shopsDir: "shops", today: "2026-12-03", print: (line) => lines.push(line) };
  const code = await main(argv, env);
  return { code, out: lines.join("\n") };
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };

describe("due", () => {
  it("says nothing is due on an empty watchlist", async () => {
    const { code, out } = await run(["due"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("lists a watch that has never been checked", async () => {
    const { out } = await run(["due"], [watch]);
    expect(out).toContain("shop-a");
    expect(out).toContain("A-MON27");
    expect(out).not.toMatch(/nothing is due/);
  });

  it("does not list a watch checked today on a shop checked every day", async () => {
    const { out } = await run(["due"], [{ ...watch, last_checked: "2026-12-03" }]);
    expect(out).toMatch(/nothing is due/);
  });

  it("lists a watch checked yesterday on a shop checked every day", async () => {
    const { out } = await run(["due"], [{ ...watch, last_checked: "2026-12-02" }]);
    expect(out).toContain("A-MON27");
  });

  it("does not list a product the shop no longer sells", async () => {
    const { out } = await run(["due"], [{ ...watch, state: "gone" }]);
    expect(out).toMatch(/nothing is due/);
  });

  it("ignores a gone watch whose shop file has been removed", async () => {
    const { code, out } = await run(["due"], [{ ...watch, shop: "shop-z", state: "gone" }]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("fails clearly on a watch for a shop without a shop file", async () => {
    const { code, out } = await run(["due"], [{ ...watch, shop: "shop-z" }]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
  });

  it("fails clearly on a claim in the old shape", async () => {
    const old = {
      shop: "shop-a",
      product: "A-MON27",
      purchase: { date: "2026-11-25", paid_price: 329, order_number: "A-1000001" },
      state: "drafted",
    };
    const { code, out } = await run(["due"], [watch], [old]);
    expect(code).toBe(1);
    expect(out).toMatch(/watchlist\.json: claims\[0\] is in the old shape/);
    expect(out).not.toMatch(/due for a price check/);
  });
});

describe("send", () => {
  it("sends nothing without --confirm and says so", async () => {
    const { code, out } = await run(["send"]);
    expect(code).toBe(0);
    expect(out).toMatch(/dry run/i);
    expect(out).toMatch(/nothing was sent/i);
  });

  it("sends nothing with --confirm either, because no channel sends yet", async () => {
    const { code, out } = await run(["send", "--confirm"]);
    expect(code).toBe(1);
    expect(out).toMatch(/nothing was sent/i);
  });

  it("refuses a mistyped flag rather than reading it as a dry run", async () => {
    const { code, out } = await run(["send", "--confrim"]);
    expect(code).toBe(1);
    expect(out).toMatch(/--confrim/);
    expect(out).toMatch(/nothing was sent/i);
  });
});

describe("check and unknown commands", () => {
  it("says check is not implemented yet", async () => {
    const { code, out } = await run(["check"]);
    expect(code).toBe(1);
    expect(out).toMatch(/not implemented yet/);
  });

  it("prints usage for an unknown command", async () => {
    const { code, out } = await run(["frobnicate"]);
    expect(code).toBe(2);
    expect(out).toMatch(/usage: price-watch/);
  });

  it("names report in the usage line", async () => {
    const { code, out } = await run(["frobnicate"]);
    expect(code).toBe(2);
    expect(out).toBe("usage: price-watch <due | check | report | send [--confirm]>");
  });
});
