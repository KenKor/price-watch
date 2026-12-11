// saveWatchlist on a filesystem that cannot store a file's mode (a FAT-formatted stick): chmod is
// refused there. In a file of its own, because it replaces chmodSync for every test in the file.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Watchlist, loadWatchlist, saveWatchlist } from "../src/watchlist.ts";
import { WATCH, tempPath } from "./helpers.ts";

const chmodError = vi.hoisted(() => ({ code: "EPERM" }));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const chmodSync = () => {
    throw Object.assign(new Error(`chmod refused: ${chmodError.code}`), { code: chmodError.code });
  };
  return { ...fs, default: { ...fs, chmodSync }, chmodSync };
});

const list: Watchlist = { watches: [WATCH], purchases: [], claims: [] };

describe("saveWatchlist where chmod is refused", () => {
  beforeEach(() => {
    chmodError.code = "EPERM";
  });

  for (const code of ["EPERM", "ENOTSUP"]) {
    it(`saves the watchlist when the filesystem refuses the mode with ${code}`, () => {
      chmodError.code = code;
      const path = tempPath();
      saveWatchlist(list, path);
      expect(loadWatchlist(path)).toEqual(list);
    });
  }

  it("fails the save on any other chmod error", () => {
    chmodError.code = "EIO";
    const path = tempPath();
    expect(() => saveWatchlist(list, path)).toThrow(/EIO/);
  });
});
