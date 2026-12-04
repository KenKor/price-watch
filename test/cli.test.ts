import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";

interface RunOptions {
  /** Create the human's marker in the temporary project directory first. */
  marker?: boolean;
  shopsDir?: string;
}

/** Runs one command in a temporary project directory. */
async function run(argv: string[], watches: unknown[] = [], options: RunOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pw-"));
  const watchlistPath = join(dir, "watchlist.json");
  if (watches.length > 0) writeFileSync(watchlistPath, JSON.stringify({ watches, claims: [] }));
  const markerPath = join(dir, ".price-watch", "confirmed");
  if (options.marker === true) {
    mkdirSync(join(dir, ".price-watch"));
    writeFileSync(markerPath, "");
  }
  const lines: string[] = [];
  const env: CliEnv = {
    watchlistPath,
    shopsDir: options.shopsDir ?? "shops",
    projectDir: dir,
    today: "2026-12-03",
    print: (line) => lines.push(line),
  };
  const code = await main(argv, env);
  return { code, out: lines.join("\n"), hasMarker: existsSync(markerPath) };
}

/** A shops directory holding shop A with its kill switch off. */
function liveShopsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pw-shops-"));
  const text = readFileSync(join("shops", "shop-a.yaml"), "utf8").replace(/^dry_run: true/m, "dry_run: false");
  writeFileSync(join(dir, "shop-a.yaml"), text);
  return dir;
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
});

describe("send: arguments", () => {
  it("prints usage for a bare send and sends nothing", async () => {
    const { code, out } = await run(["send"]);
    expect(code).toBe(2);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toContain("send claim <shop> <order-number> [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  it("prints usage for an unknown send sub-command", async () => {
    const { code, out } = await run(["send", "foo"]);
    expect(code).toBe(2);
    expect(out).toContain('"foo"');
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  // Changed under docs/prds/reviewed/watch-shop-a.md, plan item 5: the mistyped flag is now on
  // `send alerts`, and the refusal prints usage and exits 2 (was `send --confrim`, exit 1).
  it("refuses a mistyped flag rather than reading it as a dry run", async () => {
    const { code, out } = await run(["send", "alerts", "--confrim"]);
    expect(code).toBe(2);
    expect(out).toMatch(/--confrim/);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  it.each([
    [["claim"]],
    [["claim", "shop-a"]],
    [["claim", "shop-a", "A-1000001", "A-1000002"]],
    [["claim", "shop-a", "A-1000001", "--confrim"]],
    [["claim", "--confirm", "shop-a"]],
    [["alerts", "shop-a"]],
  ])("prints usage for send %j and sends nothing", async (args) => {
    const { code, out } = await run(["send", ...args]);
    expect(code).toBe(2);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });
});

const NO_MARKER = "no confirmation marker: create .price-watch/confirmed to approve this one send";
const KILL_SWITCH = "shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.";

describe("send claim", () => {
  const claim = ["send", "claim", "shop-a", "A-1000001"];

  // Changed under docs/prds/reviewed/watch-shop-a.md, plan item 5: a dry run is now
  // `send claim <shop> <order-number>` (was bare `send`).
  it("sends nothing without --confirm and says so", async () => {
    const { code, out } = await run(claim);
    expect(code).toBe(0);
    expect(out).toMatch(/dry run/i);
    expect(out).toMatch(/nothing was sent/i);
  });

  it("leaves an existing marker in place on a dry run", async () => {
    const { hasMarker } = await run(claim, [], { marker: true, shopsDir: liveShopsDir() });
    expect(hasMarker).toBe(true);
  });

  it("refuses a confirmed send without the marker", async () => {
    const { code, out } = await run([...claim, "--confirm"], [], { shopsDir: liveShopsDir() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
  });

  it("holds a confirmed send back for a shop with dry_run: true, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run([...claim, "--confirm"], [], { marker: true });
    expect(code).toBe(0);
    expect(out).toBe(KILL_SWITCH);
    expect(hasMarker).toBe(true);
  });

  // Changed under docs/prds/reviewed/watch-shop-a.md, plan item 5: a confirmed send is now
  // `send claim ... --confirm` and needs the marker and a shop with dry_run: false (was `send --confirm`).
  it("sends nothing with --confirm either, because no channel sends yet", async () => {
    const { code, out, hasMarker } = await run([...claim, "--confirm"], [], { marker: true, shopsDir: liveShopsDir() });
    expect(code).toBe(1);
    expect(out).toMatch(/nothing was sent/i);
    expect(hasMarker).toBe(false);
  });

  it("refuses a shop without a shop file, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "claim", "shop-z", "A-1000001", "--confirm"], [], { marker: true });
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
    expect(out).toMatch(/nothing was sent/i);
    expect(hasMarker).toBe(true);
  });
});

describe("send alerts", () => {
  const dropped = { ...watch, state: "dropped", last_checked: "2026-12-03", last_price: 289 };

  it("says no alerts are pending when no watch has dropped, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [watch], { marker: true });
    expect(code).toBe(0);
    expect(out).toBe("no alerts pending");
    expect(hasMarker).toBe(true);
  });

  it("sends nothing without --confirm, and leaves an existing marker in place", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts"], [dropped], { marker: true, shopsDir: liveShopsDir() });
    expect(code).toBe(0);
    expect(out).toMatch(/dry run: nothing was sent/i);
    expect(hasMarker).toBe(true);
  });

  it("refuses a confirmed send without the marker", async () => {
    const { code, out } = await run(["send", "alerts", "--confirm"], [dropped], { shopsDir: liveShopsDir() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
  });

  it("holds a confirmed send back for a shop with dry_run: true, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [dropped], { marker: true });
    expect(code).toBe(0);
    expect(out).toBe(KILL_SWITCH);
    expect(hasMarker).toBe(true);
  });

  it("deletes the marker on a confirmed send, and still says nothing was sent", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: liveShopsDir(),
    });
    expect(code).toBe(1);
    expect(out).toMatch(/nothing was sent/i);
    expect(hasMarker).toBe(false);
  });

  it("fails clearly on a dropped watch for a shop without a shop file, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [{ ...dropped, shop: "shop-z" }], {
      marker: true,
    });
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
    expect(hasMarker).toBe(true);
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
});
