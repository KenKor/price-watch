import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";

async function run(argv: string[], watches: unknown[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "pw-"));
  const watchlistPath = join(dir, "watchlist.json");
  if (watches.length > 0) writeFileSync(watchlistPath, JSON.stringify({ watches, claims: [] }));
  const lines: string[] = [];
  const env: CliEnv = {
    watchlistPath,
    shopsDir: "shops",
    today: "2026-12-03",
    print: (line) => lines.push(line),
    fetch: () => Promise.reject(new Error("no network in tests")),
    vars: {},
    mailer: { send: () => Promise.reject(new Error("no email in tests")) },
    submitter: { submit: () => Promise.reject(new Error("no browser in tests")) },
  };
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

  it("shows the target price as written in the watchlist", async () => {
    const { out } = await run(["due"], [{ ...watch, target_price: 299.5 }]);
    expect(out).toContain("target 299.50");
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
});

describe("unknown commands", () => {
  it("prints usage for an unknown command", async () => {
    const { code, out } = await run(["frobnicate"]);
    expect(code).toBe(2);
    expect(out).toMatch(/usage: price-watch/);
  });

  it.each([["due", "now"], ["check", "--confirm"], ["report", "shop-a"]])(
    "refuses an extra argument to %s as a usage error: %s",
    async (command, extra) => {
      const { code, out } = await run([command, extra]);
      expect(code).toBe(2);
      expect(out).toContain(extra);
      expect(out).toMatch(/usage: price-watch/);
    },
  );
});
