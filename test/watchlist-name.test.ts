// The watchlist's file name, through the real command line: price-watch run in a fresh project
// directory with its default settings, so these tests see the name the user gets, not one a test
// passes in. While only the earlier watchlist.json exists, every command refuses and changes nothing.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_WATCHLIST_PATH } from "../src/watchlist.ts";
import { PURCHASE, WATCH, tempDir } from "./helpers.ts";

const BIN = resolve("bin/price-watch.js");

/** A project directory with shop A's file, and the given files beside it. */
function project(files: Record<string, string> = {}): string {
  const dir = tempDir();
  cpSync("shops", join(dir, "shops"), { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

/** Runs price-watch in `dir` with its default settings; never reaches the network or a mail server. */
function run(dir: string, args: string[]) {
  const result = spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH } });
  return { code: result.status, out: result.stdout + result.stderr };
}

const oldList = `${JSON.stringify({ watches: [WATCH], purchases: [PURCHASE], claims: [] }, null, 2)}\n`;

describe("the watchlist file name", () => {
  it("is price-watch-watchlist.json in the project directory", () => {
    expect(DEFAULT_WATCHLIST_PATH).toBe("price-watch-watchlist.json");
    const dir = project();
    const { code } = run(dir, ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", "A-1000001", "--date", "2026-11-25"]);
    expect(code).toBe(0);
    const saved = JSON.parse(readFileSync(join(dir, "price-watch-watchlist.json"), "utf8"));
    expect(saved.purchases).toEqual([PURCHASE]);
    expect(existsSync(join(dir, "watchlist.json"))).toBe(false);
  });

  it.each([
    ["due"],
    ["check"],
    ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", "A-1000002", "--date", "2026-12-01"],
    ["report"],
    ["send", "alerts"],
    ["send", "claim", "shop-a", "A-1000001"],
  ].map((args) => [args.join(" "), args] as const))("refuses `%s` while only watchlist.json exists, and changes nothing", (_command, args) => {
    const dir = project({ "watchlist.json": oldList });
    const { code, out } = run(dir, args);
    expect(code).toBe(1);
    expect(out.trim()).toBe(
      "watchlist.json: the watchlist is now called price-watch-watchlist.json. " +
        "Rename watchlist.json to price-watch-watchlist.json and run the command again; nothing was changed.",
    );
    expect(readdirSync(dir).sort()).toEqual(["shops", "watchlist.json"]);
    expect(readFileSync(join(dir, "watchlist.json"), "utf8")).toBe(oldList);
  });

  it("reads price-watch-watchlist.json once it exists, even with watchlist.json still beside it", () => {
    const dir = project({ "watchlist.json": oldList, "price-watch-watchlist.json": oldList });
    const { code, out } = run(dir, ["report"]);
    expect(code).toBe(0);
    expect(out).not.toMatch(/Rename/);
  });
});
