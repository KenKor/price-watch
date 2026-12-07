// The price-watch command line: `due`, `check`, `report`, `send`.
import { reportLines } from "./report.ts";
import { guardedSend } from "./send.ts";
import { DEFAULT_SHOPS_DIR, type Shop, ShopError, checkEveryDays, loadShops } from "./shop.ts";
import { DEFAULT_WATCHLIST_PATH, WatchlistError, dueWatches, loadWatchlist } from "./watchlist.ts";

export interface CliEnv {
  watchlistPath: string;
  /** The directory of shop files, shops/<name>.yaml. */
  shopsDir: string;
  /** ISO calendar date, YYYY-MM-DD. */
  today: string;
  print: (line: string) => void;
}

const SEND_FLAGS = ["--confirm"];

const USAGE = "usage: price-watch <due | check | report | send [--confirm]>";

/** Runs one command and returns the process exit code. */
export async function main(argv: string[], env: CliEnv = defaultEnv()): Promise<number> {
  const [command, ...args] = argv;
  try {
    switch (command) {
      case "due":
        return due(env);
      case "check":
        env.print("check is not implemented yet.");
        return 1;
      case "report":
        return report(env);
      case "send": {
        // A mistyped flag is refused rather than read as a dry run.
        const unknown = args.filter((arg) => !SEND_FLAGS.includes(arg));
        if (unknown.length > 0) {
          env.print(`send takes only --confirm; refusing: ${unknown.join(" ")}. Nothing was sent.`);
          return 1;
        }
        const result = guardedSend({ confirm: args.includes("--confirm") });
        env.print(result.message);
        return result.mode === "dry-run" ? 0 : 1;
      }
    }
  } catch (error) {
    if (error instanceof ShopError || error instanceof WatchlistError) {
      env.print(error.message);
      return 1;
    }
    throw error;
  }
  env.print(USAGE);
  return 2;
}

function due(env: CliEnv): number {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = shopsByName(env);
  // A gone watch is never checked, so its shop file may have been removed.
  const checked = watchlist.watches.filter((watch) => watch.state !== "gone");
  for (const watch of checked) {
    if (!shops.has(watch.shop)) {
      env.print(`${env.watchlistPath}: a watch names shop "${watch.shop}", which has no shop file in ${env.shopsDir}/`);
      return 1;
    }
  }
  const dueNow = dueWatches(checked, (name) => checkEveryDays(shops.get(name)!), env.today);
  if (dueNow.length === 0) {
    env.print(`${env.today}: nothing is due.`);
    return 0;
  }
  env.print(`${env.today}: ${dueNow.length} due for a price check:`);
  for (const watch of dueNow) {
    const last = watch.last_checked === undefined ? "never checked" : `last checked ${watch.last_checked}`;
    env.print(`  ${watch.shop}  ${watch.product}  target ${watch.target_price}  (${last})`);
  }
  return 0;
}

function report(env: CliEnv): number {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = shopsByName(env);
  // A purchase's window comes from its shop file; skipping one would hide a claim the person could make.
  for (const purchase of watchlist.purchases) {
    if (!shops.has(purchase.shop)) {
      env.print(`${env.watchlistPath}: a purchase names shop "${purchase.shop}", which has no shop file in ${env.shopsDir}/`);
      return 1;
    }
  }
  for (const line of reportLines(watchlist, shops, env.today)) env.print(line);
  return 0;
}

/** Every shop file in the shops directory, by its `name`. */
function shopsByName(env: CliEnv): Map<string, Shop> {
  return new Map(loadShops(env.shopsDir).map((shop) => [shop.name, shop]));
}

function defaultEnv(): CliEnv {
  return {
    watchlistPath: DEFAULT_WATCHLIST_PATH,
    shopsDir: DEFAULT_SHOPS_DIR,
    today: localDate(new Date()),
    print: (line) => console.log(line),
  };
}

/** Today's date on the user's own calendar, YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
