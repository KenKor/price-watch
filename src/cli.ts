// The price-watch command line: `due`, `check`, `send alerts`, `send claim`.
import { guardedSend } from "./send.ts";
import { DEFAULT_SHOPS_DIR, type Shop, ShopError, checkEveryDays, loadShops } from "./shop.ts";
import { DEFAULT_WATCHLIST_PATH, WatchlistError, dueWatches, loadWatchlist } from "./watchlist.ts";

export interface CliEnv {
  watchlistPath: string;
  /** The directory of shop files, shops/<name>.yaml. */
  shopsDir: string;
  /** The project directory, which holds the human's confirmation marker (src/send.ts). */
  projectDir: string;
  /** ISO calendar date, YYYY-MM-DD. */
  today: string;
  print: (line: string) => void;
}

const USAGE = "usage: price-watch <due | check | send alerts [--confirm] | send claim <shop> <order-number> [--confirm]>";

const SEND_USAGE = [
  "usage: price-watch send alerts [--confirm]",
  "       price-watch send claim <shop> <order-number> [--confirm]",
];

/** One send the human asked for, read from the command line. */
type SendCommand =
  | { kind: "alerts"; confirm: boolean }
  | { kind: "claim"; shop: string; orderNumber: string; confirm: boolean };

/**
 * Reads `send alerts [--confirm]` or `send claim <shop> <order-number> [--confirm]`. Returns why
 * the arguments were refused instead: a mistyped flag is refused, never read as a dry run.
 */
function parseSend(args: string[]): SendCommand | { refused: string } {
  const [sub, ...rest] = args;
  const confirm = rest.includes("--confirm");
  const unknownFlags = rest.filter((arg) => arg.startsWith("-") && arg !== "--confirm");
  const operands = rest.filter((arg) => !arg.startsWith("-"));
  if (sub === undefined) return { refused: "send needs alerts or claim." };
  if (sub !== "alerts" && sub !== "claim") return { refused: `send has no sub-command ${JSON.stringify(sub)}.` };
  if (unknownFlags.length > 0) return { refused: `send ${sub} takes only --confirm; refusing ${unknownFlags.join(" ")}.` };
  if (sub === "alerts") {
    if (operands.length > 0) return { refused: `send alerts takes no arguments; refusing ${operands.join(" ")}.` };
    return { kind: "alerts", confirm };
  }
  if (operands.length !== 2) return { refused: "send claim needs a shop and an order number." };
  return { kind: "claim", shop: operands[0]!, orderNumber: operands[1]!, confirm };
}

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
      case "send": {
        const send = parseSend(args);
        if ("refused" in send) {
          env.print(`${send.refused} Nothing was sent.`);
          for (const line of SEND_USAGE) env.print(line);
          return 2;
        }
        return send.kind === "alerts" ? sendAlerts(send.confirm, env) : sendClaim(send, env);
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

/** Every dropped watch, in one alert. Nothing sends it yet (#13). */
function sendAlerts(confirm: boolean, env: CliEnv): number {
  const dropped = loadWatchlist(env.watchlistPath).watches.filter((watch) => watch.state === "dropped");
  if (dropped.length === 0) {
    env.print("no alerts pending");
    return 0;
  }
  const shops = shopsByName(env);
  const names = [...new Set(dropped.map((watch) => watch.shop))];
  const missing = names.find((name) => !shops.has(name));
  if (missing !== undefined) {
    env.print(`${env.watchlistPath}: a watch names shop "${missing}", which has no shop file in ${env.shopsDir}/; nothing was sent.`);
    return 1;
  }
  return guarded(confirm, names.map((name) => shops.get(name)!), env);
}

/** One claim, for one approval. Finding and filling the claim is #14; nothing submits it yet (#15). */
function sendClaim(command: { shop: string; confirm: boolean }, env: CliEnv): number {
  const shop = shopsByName(env).get(command.shop);
  if (shop === undefined) {
    env.print(`shop "${command.shop}" has no shop file in ${env.shopsDir}/; nothing was sent.`);
    return 1;
  }
  return guarded(command.confirm, [shop], env);
}

/** Runs a send for `shops` through the send guard and reports what it decided. */
function guarded(confirm: boolean, shops: Shop[], env: CliEnv): number {
  const result = guardedSend({ confirm, projectDir: env.projectDir, shops });
  for (const line of result.lines) env.print(line);
  switch (result.mode) {
    case "dry-run":
      return 0;
    case "refused":
      return 1;
    case "confirmed":
      env.print(`${result.live.map((shop) => shop.name).join(", ")}: no channel can send yet; nothing was sent.`);
      return 1;
  }
}

function shopsByName(env: CliEnv): Map<string, Shop> {
  return new Map(loadShops(env.shopsDir).map((shop) => [shop.name, shop]));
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

function defaultEnv(): CliEnv {
  return {
    watchlistPath: DEFAULT_WATCHLIST_PATH,
    shopsDir: DEFAULT_SHOPS_DIR,
    projectDir: process.cwd(),
    today: localDate(new Date()),
    print: (line) => console.log(line),
  };
}

/** Today's date on the user's own calendar, YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
