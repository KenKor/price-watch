import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardedSend } from "../src/send.ts";
import { loadShops, parseShop, type Shop } from "../src/shop.ts";

/** A temporary project directory, with the human's marker when `marker` is true. */
function project(marker: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "pw-send-"));
  const markerPath = join(dir, ".price-watch", "confirmed");
  if (marker) {
    mkdirSync(join(dir, ".price-watch"));
    writeFileSync(markerPath, "");
  }
  return { dir, hasMarker: () => existsSync(markerPath) };
}

/** Shop A as loaded from shops/, with its kill switch on. */
const shopA = loadShops("shops").find((s) => s.name === "shop-a")!;

/** A shop with its kill switch off, built from shop A's file. */
function liveShop(name: string): Shop {
  const text = readFileSync(join("shops", "shop-a.yaml"), "utf8")
    .replace("name: shop-a", `name: ${name}`)
    .replace(/^dry_run: true/m, "dry_run: false");
  return parseShop(`${name}.yaml`, text);
}

describe("guardedSend", () => {
  it("runs a dry run without --confirm and leaves the marker in place", () => {
    const p = project(true);
    const result = guardedSend({ confirm: false, projectDir: p.dir, shops: [liveShop("shop-b")] });
    expect(result.mode).toBe("dry-run");
    expect(result.live).toEqual([]);
    expect(result.lines.join("\n")).toMatch(/dry run: nothing was sent/i);
    expect(p.hasMarker()).toBe(true);
  });

  it("refuses a confirmed send without the marker", () => {
    const p = project(false);
    const result = guardedSend({ confirm: true, projectDir: p.dir, shops: [liveShop("shop-b")] });
    expect(result.mode).toBe("refused");
    expect(result.live).toEqual([]);
    expect(result.lines).toEqual([
      "no confirmation marker: create .price-watch/confirmed to approve this one send",
    ]);
  });

  it("refuses a confirmed send without the marker even when the kill switch is on", () => {
    const p = project(false);
    const result = guardedSend({ confirm: true, projectDir: p.dir, shops: [shopA] });
    expect(result.mode).toBe("refused");
  });

  it("turns a confirmed send for a shop with dry_run: true into a dry run, and keeps the marker", () => {
    const p = project(true);
    const result = guardedSend({ confirm: true, projectDir: p.dir, shops: [shopA] });
    expect(result.mode).toBe("dry-run");
    expect(result.live).toEqual([]);
    expect(result.lines).toEqual(["shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent."]);
    expect(p.hasMarker()).toBe(true);
  });

  it("lets a confirmed send through for a shop with dry_run: false, and deletes the marker", () => {
    const p = project(true);
    const shopB = liveShop("shop-b");
    const result = guardedSend({ confirm: true, projectDir: p.dir, shops: [shopB] });
    expect(result.mode).toBe("confirmed");
    expect(result.live).toEqual([shopB]);
    expect(p.hasMarker()).toBe(false);
  });

  it("holds back only the shops whose kill switch is on", () => {
    const p = project(true);
    const shopB = liveShop("shop-b");
    const result = guardedSend({ confirm: true, projectDir: p.dir, shops: [shopA, shopB] });
    expect(result.mode).toBe("confirmed");
    expect(result.live).toEqual([shopB]);
    expect(result.lines).toEqual(["shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent."]);
    expect(p.hasMarker()).toBe(false);
  });

  it("needs a new marker for the next confirmed send", () => {
    const p = project(true);
    const options = { confirm: true, projectDir: p.dir, shops: [liveShop("shop-b")] };
    expect(guardedSend(options).mode).toBe("confirmed");
    expect(guardedSend(options).mode).toBe("refused");
  });
});
