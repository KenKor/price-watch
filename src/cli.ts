// The price-watch command line: `due`, `check`, `report`, `send alerts`, `send claim`.
import { type Fetch, checkWatches } from "./check.ts";
import { type PreparedClaim, prepareClaim } from "./claim.ts";
import { reportLines } from "./report.ts";
import { guardedSend } from "./send.ts";
import { DEFAULT_SHOPS_DIR, type Shop, ShopError, checkEveryDays, loadShops } from "./shop.ts";
import {
  DEFAULT_WATCHLIST_PATH,
  type Watch,
  type Watchlist,
  WatchlistError,
  dueWatches,
  formatCents,
  loadWatchlist,
  saveWatchlist,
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
  /** Reads a shop's product page; tests inject one, so they never use the network. */
  fetch: Fetch;
}

/** How long `check` waits for one product page. */
const FETCH_TIMEOUT_MS = 30_000;

const USAGE = "usage: price-watch <due | check | report | send alerts [--confirm] | send claim <shop> <order-number> [--confirm]>";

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
      case "check":
        return await check(env);
      case "report":
        return report(env);
      case "send": {
        const send = parseSend(args);
        if (send.kind === "refused") {
          env.print(`${send.reason} Nothing was sent.`);
          for (const line of SEND_USAGE) env.print(line);
          return 2;
        }
        return send.kind === "alerts" ? sendAlerts(send, env) : await sendClaim(send, env);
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

/**
 * One claim, for one approval: checked again and filled first, so a refusal never reaches the guard
 * and never uses up the human's marker. A dry run prints the form. Submitting it is #15.
 */
async function sendClaim(command: SendCommand & { kind: "claim" }, env: CliEnv): Promise<number> {
  const shop = shopsByName(env).get(command.shop);
  if (shop === undefined) {
    env.print(`shop "${command.shop}" has no shop file in ${env.shopsDir}/; nothing was sent.`);
    return 1;
  }
  const list = loadWatchlist(env.watchlistPath);
  const preparation = await prepareClaim(list, shop, command.orderNumber, env.today, env.fetch);
  if (!preparation.ok) {
    env.print(`${shop.name} order ${command.orderNumber}: ${preparation.reason}; nothing was sent.`);
    return 1;
  }
  return runGuardedSend(command.confirm, [shop], env, formLines(shop, preparation.prepared));
}

/** The claim form as it would be filled, one field a line. */
function formLines(shop: Shop, prepared: PreparedClaim): string[] {
  const { form } = shop.claim;
  return [
    `${shop.name} order ${prepared.claim.order_number}: the claim form ${form.selector} on ${prepared.url}, as it would be filled:`,
    ...prepared.fields.map(([name, value]) => `  ${name}: ${typeof value === "string" ? JSON.stringify(value) : value}`),
    `  then click ${form.submit}`,
  ];
}

/**
 * Runs a send for `shops` through the send guard, prints its decision, and returns the exit code.
 * `dryRunLines` is what a dry run shows of the send, printed before the guard's lines.
 */
function runGuardedSend(confirm: boolean, shops: Shop[], env: CliEnv, dryRunLines: string[] = []): number {
  const result = guardedSend({ confirm, projectDir: env.projectDir, shops }, (cleared) => {
    // No channel can send yet (#13 alerts, #15 claims).
    env.print(`${cleared.map((shop) => shop.name).join(", ")}: no channel can send yet; nothing was sent.`);
  });
  if (result.mode === "dry-run") for (const line of dryRunLines) env.print(line);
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

/** The watchlist, the shops and the watches due today; undefined when a watch has no shop file. */
function loadDue(env: CliEnv): { watchlist: Watchlist; shops: Map<string, Shop>; dueNow: Watch[] } | undefined {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = shopsByName(env);
  // A gone watch is never checked, so its shop file may have been removed.
  const checked = watchlist.watches.filter((watch) => watch.state !== "gone");
  for (const watch of checked) {
    if (!shops.has(watch.shop)) {
      env.print(watchWithoutShopFile(watch.shop, env));
      return undefined;
    }
  }
  return { watchlist, shops, dueNow: dueWatches(checked, (name) => checkEveryDays(shops.get(name)!), env.today) };
}

function due(env: CliEnv): number {
  const loaded = loadDue(env);
  if (loaded === undefined) return 1;
  const { dueNow } = loaded;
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

/** Prints the report. Reads the watchlist and the shop files; writes nothing, sends nothing. */
function report(env: CliEnv): number {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = shopsByName(env);
  // Every purchase's window comes from its shop file.
  for (const purchase of watchlist.purchases) {
    if (!shops.has(purchase.shop)) {
      env.print(`${env.watchlistPath}: a purchase names shop "${purchase.shop}", which has no shop file in ${env.shopsDir}/`);
      return 1;
    }
  }
  for (const line of reportLines(watchlist, (name) => shops.get(name)!, env.today)) env.print(line);
  return 0;
}

/** Checks every due watch, writes the watchlist once, and prints one line per watch. */
async function check(env: CliEnv): Promise<number> {
  const loaded = loadDue(env);
  if (loaded === undefined) return 1;
  const { watchlist, shops, dueNow } = loaded;
  if (dueNow.length === 0) {
    env.print(`${env.today}: nothing is due.`);
    return 0;
  }
  const results = await checkWatches(watchlist, dueNow, shops, env.today, env.fetch);
  saveWatchlist(watchlist, env.watchlistPath);
  env.print(`${env.today}: checked ${results.length}:`);
  for (const { watch, reading, drafted } of results) {
    const found = reading.ok
      ? `${formatCents(reading.cents)}${reading.inStock ? "" : " (out of stock)"}`
      : reading.reason;
    env.print(`  ${watch.shop}  ${watch.product}  ${watch.state}  ${found}`);
    for (const claim of drafted) env.print(`    claim drafted for order ${claim.order_number}`);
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
    fetch: (url) => fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
  };
}

/** Today's date on the user's own calendar, YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
