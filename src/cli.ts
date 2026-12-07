// The price-watch command line: argument parsing and wiring. The rules live in their own modules.
import { sendAlerts as sendAlertsTo } from "./alerts.ts";
import { parseFlags } from "./args.ts";
import { applyReading, draftClaims } from "./check.ts";
import { sendClaim as sendClaimTo } from "./claim.ts";
import { type CliEnv, Refusal, UsageError } from "./env.ts";
import { formatCents } from "./money.ts";
import { type Reading, createReader } from "./reading.ts";
import { createSmtpMailer } from "./mail-smtp.ts";
import { recordPurchase } from "./purchases.ts";
import { buildReport } from "./report.ts";
import { createBrowserSubmitter } from "./submit-browser.ts";
import { readSendVars } from "./send.ts";
import { DEFAULT_SHOPS_DIR, type Shop, ShopError, checkEveryDays, loadShops } from "./shop.ts";
import {
  DEFAULT_WATCHLIST_PATH,
  type Watch,
  WatchlistError,
  dueWatches,
  loadWatchlist,
  saveWatchlist,
} from "./watchlist.ts";

export type { CliEnv };

const BOUGHT_USAGE =
  "usage: price-watch bought <shop> <product> --paid <price> --order <order-number> [--date YYYY-MM-DD] [--target <price>]";

const SEND_USAGE = [
  "usage: price-watch send alerts [--confirm]",
  "       price-watch send claim <shop> <order-number> [--confirm]",
  "Nothing was sent.",
].join("\n");

const USAGE = [
  "usage: price-watch <command>",
  "  due",
  "  check",
  "  report",
  "  bought <shop> <product> --paid <price> --order <order-number> [--date YYYY-MM-DD] [--target <price>]",
  "  send alerts [--confirm]",
  "  send claim <shop> <order-number> [--confirm]",
].join("\n");

/** Runs one command and returns the process exit code. */
export async function main(argv: string[], env: CliEnv = defaultEnv()): Promise<number> {
  const [command, ...args] = argv;
  try {
    switch (command) {
      case "due":
        noArguments(args);
        return due(env);
      case "check":
        noArguments(args);
        return await check(env);
      case "bought":
        return bought(args, env);
      case "report":
        noArguments(args);
        return report(env);
      case "send":
        return await send(args, env);
    }
  } catch (error) {
    if (error instanceof ShopError || error instanceof WatchlistError || error instanceof Refusal) {
      env.print(error.message);
      return 1;
    }
    if (error instanceof UsageError) {
      env.print(error.message);
      return 2;
    }
    throw error;
  }
  env.print(USAGE);
  return 2;
}

/** `due`, `check` and `report` take no arguments; anything after them is a usage error, never ignored. */
function noArguments(args: string[]): void {
  if (args.length > 0) throw new UsageError(`unexpected ${args.join(" ")}\n${USAGE}`);
}

function due(env: CliEnv): number {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = loadShopMap(env);
  const dueNow = dueWatches(requireShopFiles(watchlist.watches, shops, env), (name) => checkEveryDays(shops.get(name)!), env.today);
  if (dueNow.length === 0) {
    env.print(`${env.today}: nothing is due.`);
    return 0;
  }
  env.print(`${env.today}: ${dueNow.length} due for a price check:`);
  for (const watch of dueNow) {
    const last = watch.last_checked === undefined ? "never checked" : `last checked ${watch.last_checked}`;
    env.print(`  ${watch.shop}  ${watch.product}  target ${formatCents(watch.target_price)}  (${last})`);
  }
  return 0;
}

/** Reads every due watch, applies the readings, drafts claims, and writes the watchlist once. */
async function check(env: CliEnv): Promise<number> {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = loadShopMap(env);
  const dueNow = dueWatches(requireShopFiles(watchlist.watches, shops, env), (name) => checkEveryDays(shops.get(name)!), env.today);
  if (dueNow.length === 0) {
    env.print(`${env.today}: nothing is due.`);
    return 0;
  }
  const read = createReader(env.fetch);
  const readings = await Promise.all(dueNow.map((watch) => read(shops.get(watch.shop)!, watch.product)));
  let next = watchlist;
  dueNow.forEach((watch, i) => {
    const shop = shops.get(watch.shop)!;
    const reading = readings[i]!;
    const updated = applyReading(watch, reading, env.today);
    const drafted = draftClaims(next, shop, watch.product, reading, env.today);
    next = {
      ...next,
      watches: next.watches.map((w) => (w === watch ? updated : w)),
      claims: [...next.claims, ...drafted],
    };
    const claims = drafted.map((claim) => `; claim drafted for order ${claim.order_number}`).join("");
    env.print(`${watch.shop}  ${watch.product}  ${updated.state}  ${describeReading(reading, shop)}${claims}`);
  });
  saveWatchlist(env.watchlistPath, next);
  return 0;
}

function report(env: CliEnv): number {
  for (const line of buildReport(loadWatchlist(env.watchlistPath), loadShopMap(env), env.today)) env.print(line);
  return 0;
}

function bought(args: string[], env: CliEnv): number {
  const { positionals, values } = parseFlags(args, { strings: ["paid", "order", "date", "target"] }, BOUGHT_USAGE);
  if (positionals.length !== 2) throw new UsageError(BOUGHT_USAGE);
  const [shopName, product] = positionals as [string, string];
  const shop = loadShopMap(env).get(shopName);
  if (shop === undefined) throw new Refusal(`there is no shop file for "${shopName}" in ${env.shopsDir}/. Nothing was recorded.`);
  const watchlist = loadWatchlist(env.watchlistPath);
  const input = {
    product,
    paid: values.paid as string | undefined,
    order: values.order as string | undefined,
    date: values.date as string | undefined,
    target: values.target as string | undefined,
  };
  const recorded = recordPurchase(watchlist, shop, input, env.today);
  saveWatchlist(env.watchlistPath, recorded.watchlist);
  for (const line of recorded.lines) env.print(line);
  return 0;
}

/** `send alerts` or `send claim <shop> <order-number>`. A mistyped flag is refused, never read as a dry run. */
async function send(args: string[], env: CliEnv): Promise<number> {
  const { positionals, values } = parseFlags(args, { booleans: ["confirm"] }, SEND_USAGE);
  const confirm = values.confirm === true;
  const [subcommand, ...rest] = positionals;
  if (subcommand === "alerts" && rest.length === 0) return sendAlerts(confirm, env);
  if (subcommand === "claim" && rest.length === 2) return sendClaim(rest[0]!, rest[1]!, confirm, env);
  throw new UsageError(SEND_USAGE);
}

async function sendAlerts(confirm: boolean, env: CliEnv): Promise<number> {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = loadShopMap(env);
  requireShopFiles(watchlist.watches, shops, env);
  const vars = readSendVars(env.vars);
  const result = await sendAlertsTo({ watchlist, shops, confirm, vars, mailer: env.mailer, print: env.print });
  if (result.watchlist !== undefined) saveWatchlist(env.watchlistPath, result.watchlist);
  return result.code;
}

async function sendClaim(shopName: string, orderNumber: string, confirm: boolean, env: CliEnv): Promise<number> {
  const watchlist = loadWatchlist(env.watchlistPath);
  const result = await sendClaimTo({
    watchlist,
    shops: loadShopMap(env),
    shopName,
    orderNumber,
    confirm,
    vars: readSendVars(env.vars),
    read: createReader(env.fetch),
    submitter: env.submitter,
    save: (next) => saveWatchlist(env.watchlistPath, next),
    today: env.today,
    print: env.print,
  });
  return result.code;
}

function describeReading(reading: Reading, shop: Shop): string {
  if (!reading.ok) return `no reading: ${reading.reason}`;
  return `${formatCents(reading.price)} ${shop.currency}${reading.inStock ? "" : ", out of stock"}`;
}

function loadShopMap(env: CliEnv): Map<string, Shop> {
  return new Map(loadShops(env.shopsDir).map((shop) => [shop.name, shop]));
}

/** The watches that are not gone, after checking each has a shop file. A gone watch's shop file may be removed. */
function requireShopFiles(watches: Watch[], shops: Map<string, Shop>, env: CliEnv): Watch[] {
  const checked = watches.filter((watch) => watch.state !== "gone");
  for (const watch of checked) {
    if (!shops.has(watch.shop)) {
      throw new Refusal(`${env.watchlistPath}: a watch names shop "${watch.shop}", which has no shop file in ${env.shopsDir}/`);
    }
  }
  return checked;
}

function defaultEnv(): CliEnv {
  return {
    watchlistPath: DEFAULT_WATCHLIST_PATH,
    shopsDir: DEFAULT_SHOPS_DIR,
    today: localDate(new Date()),
    print: (line) => console.log(line),
    fetch: (input, init) => globalThis.fetch(input, init),
    vars: process.env,
    mailer: createSmtpMailer(),
    submitter: createBrowserSubmitter(),
  };
}

/** Today's date on the user's own calendar, YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
