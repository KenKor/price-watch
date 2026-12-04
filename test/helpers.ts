// Setup shared by the send tests: a temporary project directory, the human's marker, and shop A
// with its kill switch off.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MARKER } from "../src/send.ts";
import { loadShops, type Shop } from "../src/shop.ts";

/** A new, empty temporary directory. */
export function tempDir(prefix = "pw-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Creates the human's marker in `projectDir`, as the human would before a confirmed send. */
export function writeMarker(projectDir: string): void {
  mkdirSync(dirname(join(projectDir, MARKER)), { recursive: true });
  writeFileSync(join(projectDir, MARKER), "");
}

export function hasMarker(projectDir: string): boolean {
  return existsSync(join(projectDir, MARKER));
}

/** Shop A as loaded from shops/: its kill switch is on. */
export function shopA(): Shop {
  return loadShops("shops").find((s) => s.name === "shop-a")!;
}

/** A shops directory holding shop A's file with its kill switch off. */
export function shopsDirWithKillSwitchOff(): string {
  const dir = tempDir("pw-shops-");
  const text = readFileSync(join("shops", "shop-a.yaml"), "utf8").replace(/^dry_run: true/m, "dry_run: false");
  writeFileSync(join(dir, "shop-a.yaml"), text);
  return dir;
}
