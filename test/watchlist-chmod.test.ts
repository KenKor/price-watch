// saveWatchlist on a filesystem that cannot store a file's mode (a FAT-formatted stick): chmod is
// refused there. In a file of its own, because it replaces chmodSync for every test in the file.
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Watchlist, loadWatchlist, saveWatchlist } from "../src/watchlist.ts";
import { tempDir } from "./helpers.ts";

const chmodError = vi.hoisted(() => ({ code: "EPERM" }));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const chmodSync = () => {
    throw Object.assign(new Error(`chmod refused: ${chmodError.code}`), { code: chmodError.code });
  };
  return { ...fs, default: { ...fs, chmodSync }, chmodSync };
});

const list = {
  watches: [{ shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" }],
  purchases: [],
  claims: [],
} as Watchlist;

describe("saveWatchlist where chmod is refused", () => {
  beforeEach(() => {
    chmodError.code = "EPERM";
  });

  for (const code of ["EPERM", "ENOTSUP"]) {
    it(`saves the watchlist when the filesystem refuses the mode with ${code}`, () => {
      chmodError.code = code;
      const path = join(tempDir(), "watchlist.json");
      saveWatchlist(list, path);
      expect(loadWatchlist(path)).toEqual(list);
    });
  }

  it("fails the save on any other chmod error", () => {
    chmodError.code = "EIO";
    const path = join(tempDir(), "watchlist.json");
    expect(() => saveWatchlist(list, path)).toThrow(/EIO/);
  });
});
