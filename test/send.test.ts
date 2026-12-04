import { describe, expect, it } from "vitest";
import { guardedSend, type SendOptions } from "../src/send.ts";
import { loadShops, type Shop } from "../src/shop.ts";
import { hasMarker, shopA, shopsDirWithKillSwitchOff, tempDir, writeMarker } from "./helpers.ts";

/** A temporary project directory, with the human's marker when `marker` is true. */
function project(marker: boolean): string {
  const dir = tempDir("pw-send-");
  if (marker) writeMarker(dir);
  return dir;
}

/** Shop A with its kill switch off. */
function shopAKillSwitchOff(): Shop {
  return loadShops(shopsDirWithKillSwitchOff())[0]!;
}

/** Runs the guard with a channel that records the shops it was called for and whether the marker was still there. */
function send(options: SendOptions) {
  const calls: { shops: Shop[]; markerThere: boolean }[] = [];
  const result = guardedSend(options, (shops) => {
    calls.push({ shops, markerThere: hasMarker(options.projectDir) });
  });
  return { ...result, calls };
}

describe("guardedSend", () => {
  it("runs a dry run without --confirm, never calls the channel, and leaves the marker in place", () => {
    const dir = project(true);
    const result = send({ confirm: false, projectDir: dir, shops: [shopAKillSwitchOff()] });
    expect(result.mode).toBe("dry-run");
    expect(result.lines.join("\n")).toMatch(/dry run: nothing was sent/i);
    expect(result.calls).toEqual([]);
    expect(hasMarker(dir)).toBe(true);
  });

  it("refuses a confirmed send without the marker", () => {
    const result = send({ confirm: true, projectDir: project(false), shops: [shopAKillSwitchOff()] });
    expect(result.mode).toBe("refused");
    expect(result.lines).toEqual(["no confirmation marker: create .price-watch/confirmed to approve this one send"]);
    expect(result.calls).toEqual([]);
  });

  it("refuses a confirmed send without the marker even when the kill switch is on", () => {
    const result = send({ confirm: true, projectDir: project(false), shops: [shopA()] });
    expect(result.mode).toBe("refused");
  });

  it("turns a confirmed send for a shop with dry_run: true into a dry run, and keeps the marker", () => {
    const dir = project(true);
    const result = send({ confirm: true, projectDir: dir, shops: [shopA()] });
    expect(result.mode).toBe("dry-run");
    expect(result.lines).toEqual(["shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent."]);
    expect(result.calls).toEqual([]);
    expect(hasMarker(dir)).toBe(true);
  });

  it("deletes the marker, then calls the channel, for a shop with dry_run: false", () => {
    const dir = project(true);
    const shop = shopAKillSwitchOff();
    const result = send({ confirm: true, projectDir: dir, shops: [shop] });
    expect(result.mode).toBe("confirmed");
    expect(result.calls).toEqual([{ shops: [shop], markerThere: false }]);
    expect(hasMarker(dir)).toBe(false);
  });

  it("calls the channel only for the shops whose kill switch is off", () => {
    const dir = project(true);
    const off = { ...shopAKillSwitchOff(), name: "shop-b" };
    const result = send({ confirm: true, projectDir: dir, shops: [shopA(), off] });
    expect(result.mode).toBe("confirmed");
    expect(result.lines).toEqual(["shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent."]);
    expect(result.calls.map((call) => call.shops)).toEqual([[off]]);
  });

  it("does not restore the marker when the send fails", () => {
    const dir = project(true);
    const options = { confirm: true, projectDir: dir, shops: [shopAKillSwitchOff()] };
    expect(() =>
      guardedSend(options, () => {
        throw new Error("transport refused the message");
      }),
    ).toThrow("transport refused the message");
    expect(hasMarker(dir)).toBe(false);
  });

  it("needs a new marker for the next confirmed send", () => {
    const options = { confirm: true, projectDir: project(true), shops: [shopAKillSwitchOff()] };
    expect(send(options).mode).toBe("confirmed");
    expect(send(options).mode).toBe("refused");
  });
});
