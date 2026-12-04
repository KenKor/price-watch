// The price-watch command line: `due`, `check`, `bought`, `send alerts`, `send claim`.
import { guardedSend } from "./send.ts";
import { DEFAULT_SHOPS_DIR, type Shop, ShopError, checkEveryDays, loadShops } from "./shop.ts";
import {
  DEFAULT_WATCHLIST_PATH,
  type Purchase,
  WatchlistError,
  dueWatches,
  formatCents,
  isCalendarDate,
  lastClaimable,
  loadWatchlist,
  saveWatchlist,
  toCents,
} from "./watchlist.ts";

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

const BOUGHT_ARGS = "<shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]";

const USAGE =
  `usage: price-watch <due | check | bought ${BOUGHT_ARGS} | ` +
  "send alerts [--confirm] | send claim <shop> <order-number> [--confirm]>";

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
function parseSend(args: string[]): SendCommand | { kind: "refused"; reason: string } {
  const [sub, ...rest] = args;
  const confirm = rest.includes("--confirm");
  const unknownFlags = rest.filter((arg) => arg.startsWith("-") && arg !== "--confirm");
  const operands = rest.filter((arg) => !arg.startsWith("-"));
  if (sub === undefined) return { kind: "refused", reason: "send needs alerts or claim." };
  if (sub !== "alerts" && sub !== "claim") return { kind: "refused", reason: `send has no sub-command ${JSON.stringify(sub)}.` };
  if (unknownFlags.length > 0) return { kind: "refused", reason: `send ${sub} takes only --confirm; refusing ${unknownFlags.join(" ")}.` };
  if (sub === "alerts") {
    if (operands.length > 0) return { kind: "refused", reason: `send alerts takes no arguments; refusing ${operands.join(" ")}.` };
    return { kind: "alerts", confirm };
  }
  if (operands.length !== 2) return { kind: "refused", reason: "send claim needs a shop and an order number." };
  return { kind: "claim", shop: operands[0]!, orderNumber: operands[1]!, confirm };
}

/** Runs one command and returns the process exit code. */
export async function main(argv: string[], env: CliEnv = defaultEnv()): Promise<number> {
  const [command, ...args] = argv;
  try {
    switch (command) {
      case "due":
        return due(env);
      case "bought":
        return bought(args, env);
      case "check":
        env.print("check is not implemented yet.");
        return 1;
      case "send": {
        const send = parseSend(args);
        if (send.kind === "refused") {
          env.print(`${send.reason} Nothing was sent.`);
          for (const line of SEND_USAGE) env.print(line);
          return 2;
        }
        return send.kind === "alerts" ? sendAlerts(send, env) : sendClaim(send, env);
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

/** Every dropped watch, in one alert. The email is #13. */
function sendAlerts(command: SendCommand & { kind: "alerts" }, env: CliEnv): number {
  const dropped = loadWatchlist(env.watchlistPath).watches.filter((watch) => watch.state === "dropped");
  if (dropped.length === 0) {
    env.print("no alerts pending");
    return 0;
  }
  const shops = shopsByName(env);
  const names = [...new Set(dropped.map((watch) => watch.shop))];
  const missing = names.find((name) => !shops.has(name));
  if (missing !== undefined) {
    env.print(`${watchWithoutShopFile(missing, env)}; nothing was sent.`);
    return 1;
  }
  return runGuardedSend(command.confirm, names.map((name) => shops.get(name)!), env);
}

/** One claim, for one approval. Finding and filling the claim is #14; submitting it is #15. */
function sendClaim(command: SendCommand & { kind: "claim" }, env: CliEnv): number {
  const shop = shopsByName(env).get(command.shop);
  if (shop === undefined) {
    env.print(`shop "${command.shop}" has no shop file in ${env.shopsDir}/; nothing was sent.`);
    return 1;
  }
  return runGuardedSend(command.confirm, [shop], env);
}

/** Runs a send for `shops` through the send guard, prints its decision, and returns the exit code. */
function runGuardedSend(confirm: boolean, shops: Shop[], env: CliEnv): number {
  const result = guardedSend({ confirm, projectDir: env.projectDir, shops }, (cleared) => {
    // No channel can send yet (#13 alerts, #15 claims).
    env.print(`${cleared.map((shop) => shop.name).join(", ")}: no channel can send yet; nothing was sent.`);
  });
  for (const line of result.lines) env.print(line);
  return result.mode === "dry-run" ? 0 : 1;
}

/** The error for a watch whose shop has no shop file. */
function watchWithoutShopFile(shop: string, env: CliEnv): string {
  return `${env.watchlistPath}: a watch names shop "${shop}", which has no shop file in ${env.shopsDir}/`;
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
      env.print(watchWithoutShopFile(watch.shop, env));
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

const BOUGHT_USAGE = `usage: price-watch bought ${BOUGHT_ARGS}`;
const BOUGHT_FLAGS = ["--paid", "--order", "--date", "--target"] as const;
type BoughtFlag = (typeof BOUGHT_FLAGS)[number];

/**
 * `bought`: records a purchase and makes sure a watch will check it for price protection. Creates a
 * watch when none exists; never creates a second one or changes an existing watch's target.
 */
function bought(args: string[], env: CliEnv): number {
  const parsed = parseBoughtArgs(args);
  if (typeof parsed === "string") {
    refuse(env, parsed);
    env.print(BOUGHT_USAGE);
    return 2;
  }
  const { shopName, product, flags } = parsed;
  const shop = loadShops(env.shopsDir).find((s) => s.name === shopName);
  if (shop === undefined) return refuse(env, `no shop file for "${shopName}" in ${env.shopsDir}/`);
  const paid = parsePrice(flags.get("--paid"));
  if (paid === undefined) return refuse(env, `--paid must be a price, such as 329.00, got ${JSON.stringify(flags.get("--paid"))}`);
  const target = flags.has("--target") ? parsePrice(flags.get("--target")) : undefined;
  if (flags.has("--target") && target === undefined) {
    return refuse(env, `--target must be a price, such as 329.00, got ${JSON.stringify(flags.get("--target"))}`);
  }
  const date = flags.get("--date") ?? env.today;
  if (!isCalendarDate(date)) return refuse(env, `--date must be a calendar date, YYYY-MM-DD, got ${JSON.stringify(date)}`);
  const purchase: Purchase = { shop: shopName, product, date, paid_price: paid, order_number: flags.get("--order")! };

  const watchlist = loadWatchlist(env.watchlistPath);
  if (watchlist.purchases.some((p) => p.shop === purchase.shop && p.order_number === purchase.order_number)) {
    return refuse(env, `${purchase.shop} order ${purchase.order_number} is already recorded`);
  }
  watchlist.purchases.push(purchase);
  const lines = [`purchase ${purchase.order_number} recorded; claimable until ${lastClaimable(purchase, shop)}`];
  const existing = watchlist.watches.find((w) => w.shop === shopName && w.product === product);
  if (existing === undefined) {
    const target_price = target ?? paid;
    watchlist.watches.push({ shop: shopName, product, target_price, state: "watching", added: env.today });
    const why = target === undefined ? " (the price paid; no --target given)" : "";
    lines.push(`watch created with target ${formatPrice(target_price)}${why}`);
  } else {
    if (target !== undefined && toCents(target) !== toCents(existing.target_price)) {
      lines.push(
        `watch for ${product} exists with target ${formatPrice(existing.target_price)}; ` +
          `--target ${formatPrice(target)} not applied`,
      );
    }
    if (existing.state === "gone") {
      lines.push(`watch for ${product} is gone; this purchase will not be checked for price protection`);
    }
  }
  saveWatchlist(watchlist, env.watchlistPath);
  for (const line of lines) env.print(line);
  return 0;
}

/**
 * Splits `bought`'s arguments into its two positionals and its flags, each given at most once with a
 * value. Returns what is wrong with them as a string. Values are checked by the caller.
 */
function parseBoughtArgs(
  args: string[],
): { shopName: string; product: string; flags: Map<BoughtFlag, string> } | string {
  const positionals: string[] = [];
  const flags = new Map<BoughtFlag, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    if (!(BOUGHT_FLAGS as readonly string[]).includes(arg)) return `unknown flag ${arg}`;
    const flag = arg as BoughtFlag;
    if (flags.has(flag)) return `${flag} is given twice`;
    const value = args[i + 1];
    if (value === undefined || value === "" || value.startsWith("--")) return `${flag} needs a value`;
    flags.set(flag, value);
    i++;
  }
  if (positionals.length !== 2) return `needs <shop> <product>, got ${positionals.length} of them`;
  for (const flag of ["--paid", "--order"] as const) if (!flags.has(flag)) return `${flag} is required`;
  const [shopName, product] = positionals;
  if (shopName === "") return "<shop> is empty";
  if (product === "") return "<product> is empty";
  return { shopName, product, flags };
}

/** Prints why `bought` refused, says nothing was recorded, and returns the exit code. */
function refuse(env: CliEnv, reason: string): number {
  env.print(`bought: ${reason}; nothing was recorded.`);
  return 1;
}

/** A price typed on the command line, 0 or more with at most two decimals: "329", "329.00". */
function parsePrice(text: string | undefined): number | undefined {
  return text !== undefined && /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : undefined;
}

function formatPrice(price: number): string {
  return formatCents(toCents(price));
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
