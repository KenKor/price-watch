// The price-watch command line: `due`, `check`, `bought`, `report`, `send alerts`, `send claim`.
import nodemailer from "nodemailer";
import { type AlertSettings, type Smtp, alertEmail, alertLine, deliver, printableEmail, readAlertSettings, redact } from "./alerts.ts";
import { type Fetch, checkWatches } from "./check.ts";
import { type Buyer, type PreparedClaim, buyerFrom, prepareClaim, withoutBuyer } from "./claim.ts";
import { playwrightDriver } from "./playwright-driver.ts";
import { reportEntries } from "./report.ts";
import { MARKER, guardedSend, markerExists } from "./send.ts";
import { type FormDriver, readReference, submitClaim } from "./submit.ts";
import {
  DEFAULT_SHOPS_DIR,
  type Shop,
  ShopError,
  checkEveryDays,
  killSwitchOn,
  loadShops,
  productSelector,
  productUrl,
} from "./shop.ts";
import {
  DEFAULT_WATCHLIST_PATH,
  type CalendarDate,
  type Purchase,
  type Watch,
  type Watchlist,
  WatchlistError,
  dueWatches,
  formatCents,
  isCalendarDate,
  lastClaimable,
  loadWatchlist,
  purchaseKey,
  refuseOldWatchlistName,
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
  /** Reads a shop's product page; tests inject one, so they never use the network. */
  fetch: Fetch;
  /**
   * Environment variables: the SMTP settings and the alert recipient (src/alerts.ts), and the buyer a
   * confirmed claim send fills in (src/claim.ts).
   */
  vars: Record<string, string | undefined>;
  /** Opens an SMTP transport; tests inject a fake, so they never use a mail server. */
  smtp: Smtp;
  /** Makes the browser page a claim is submitted on; tests inject a fake, so they never open a browser. */
  formDriver: () => FormDriver;
}

/** How long `check` waits for one product page. */
const FETCH_TIMEOUT_MS = 30_000;

const BOUGHT_ARGS = "<shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]";

const USAGE =
  `usage: price-watch <due | check | bought ${BOUGHT_ARGS} | report [--json] | ` +
  "send alerts [--confirm] | send claim <shop> <order-number> [--confirm]>";

const REPORT_USAGE = "usage: price-watch report [--json]";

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
    refuseOldWatchlistName(env.watchlistPath);
    switch (command) {
      case "due":
        return due(env);
      case "bought":
        return bought(args, env);
      case "check":
        return await check(env);
      case "report": {
        const refused = args.filter((arg) => arg !== "--json");
        if (refused.length > 0) {
          env.print(`report takes only --json; refusing ${refused.join(" ")}.`);
          env.print(REPORT_USAGE);
          return 2;
        }
        return report(args.length > 0, env);
      }
      case "send": {
        const send = parseSend(args);
        if (send.kind === "refused") {
          env.print(`${send.reason} Nothing was sent.`);
          for (const line of SEND_USAGE) env.print(line);
          return 2;
        }
        return send.kind === "alerts" ? await sendAlerts(send, env) : await sendClaim(send, env);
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

/**
 * Every dropped watch, in one email (PRD watch-shop-a, "Send alerts"). A dry run prints it. A
 * confirmed send leaves out the watches of shops whose kill switch is on, sends the rest in one
 * message, and makes them `alerted` only once the SMTP server accepts it.
 */
async function sendAlerts(command: SendCommand & { kind: "alerts" }, env: CliEnv): Promise<number> {
  const watchlist = loadWatchlist(env.watchlistPath);
  const dropped = watchlist.watches.filter((watch) => watch.state === "dropped");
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
  // Each line's price is last_price, which check always sets on a dropped watch; a hand edit may
  // not. Refuse here, so building the email inside the guard cannot fail after the marker is gone.
  const unpriced = dropped.find((watch) => watch.last_price === undefined);
  if (unpriced !== undefined) {
    env.print(`${env.watchlistPath}: the dropped watch ${unpriced.shop} ${unpriced.product} has no last_price; nothing was sent.`);
    return 1;
  }
  const shopOf = (watch: Watch) => shops.get(watch.shop)!;
  const involved = names.map((name) => shops.get(name)!);
  if (!command.confirm) {
    for (const line of printableEmail(alertEmail(dropped, shopOf))) env.print(line);
  }

  // Read the settings before the guard, so a missing one refuses without using up the marker. A
  // send that the kill switch holds back entirely needs none.
  let settings: AlertSettings | undefined;
  if (command.confirm && involved.some((shop) => !killSwitchOn(shop))) {
    const read = readAlertSettings(env.vars);
    if ("error" in read) {
      env.print(`${read.error}; nothing was sent.`);
      return 1;
    }
    settings = read;
  }

  const result = guardedSend({ confirm: command.confirm, projectDir: env.projectDir, shops: involved }, (cleared) => {
    const included = dropped.filter((watch) => cleared.includes(shopOf(watch)));
    const email = alertEmail(included, shopOf);
    return { included, email, delivered: deliver(env.smtp, settings!, email) };
  });
  for (const line of result.lines) env.print(line);
  // A refusal sends nothing for any shop, so nothing is singled out as held back.
  const held = dropped.filter((watch) => killSwitchOn(shopOf(watch)));
  if (command.confirm && result.mode !== "refused" && held.length > 0) {
    env.print("Not sent (dry run), still dropped:");
    for (const watch of held) env.print(`  ${alertLine(watch, shopOf(watch))}`);
  }
  if (result.mode !== "confirmed") return result.mode === "dry-run" ? 0 : 1;

  const { included, email, delivered } = result.sent!;
  try {
    await delivered;
  } catch (error) {
    const reason = redact(error instanceof Error ? error.message : String(error), env.vars);
    env.print(`alert email not sent: ${reason}`);
    env.print(`No watch changed. A retry needs a new marker, ${MARKER}.`);
    return 1;
  }
  for (const watch of included) watch.state = "alerted";
  saveWatchlist(watchlist, env.watchlistPath);
  for (const line of printableEmail(email)) env.print(line);
  env.print(`Sent: ${included.length} ${included.length === 1 ? "watch" : "watches"} alerted.`);
  return 0;
}

/**
 * One claim, for one approval (PRD watch-shop-a, "Send claim"): checked again and filled first, so a
 * refusal never reaches the guard and never uses up the human's marker. A dry run prints the form; a
 * confirmed send submits it on the shop's page and records the outcome.
 */
async function sendClaim(command: SendCommand & { kind: "claim" }, env: CliEnv): Promise<number> {
  const shop = shopsByName(env).get(command.shop);
  if (shop === undefined) {
    env.print(`shop "${command.shop}" has no shop file in ${env.shopsDir}/; nothing was sent.`);
    return 1;
  }
  const label = `${shop.name} order ${command.orderNumber}`;
  const list = loadWatchlist(env.watchlistPath);
  const preparation = await prepareClaim(list, shop, command.orderNumber, env.today, env.fetch);
  if (!preparation.ok) {
    env.print(`${label}: ${preparation.reason}; nothing was sent.`);
    return 1;
  }
  const { prepared } = preparation;

  // Read the buyer before the guard, so a missing one refuses without using up the marker. It is read
  // only for a real send, and never written (decision 12). Without the marker the guard refuses first
  // (step 6), and the kill switch's dry run needs no buyer.
  let buyer: Buyer | undefined;
  if (command.confirm && !killSwitchOn(shop) && markerExists(env.projectDir)) {
    const read = buyerFrom(env.vars);
    if (!read.ok) {
      const [first, second] = read.unset;
      const unset = second === undefined ? `${first} is` : `${first} and ${second} are`;
      env.print(`${label}: ${unset} not set, so the claim cannot name the buyer; nothing was sent.`);
      return 1;
    }
    buyer = read.buyer;
  }

  const result = guardedSend({ confirm: command.confirm, projectDir: env.projectDir, shops: [shop] }, () =>
    submit(label, shop, prepared, buyer!, list, env),
  );
  if (result.mode === "dry-run") for (const line of formLines(shop, prepared)) env.print(line);
  for (const line of result.lines) env.print(line);
  if (result.mode !== "confirmed") return result.mode === "dry-run" ? 0 : 1;
  return await result.sent!;
}

/**
 * Submits a prepared claim on the shop's form and records the outcome (decision 20). A failure before
 * the click leaves the claim drafted. Once submit is clicked, the claim is written as sent before the
 * receipt is waited for, so stopping price-watch then cannot lead to a second send; the shop's
 * reference is added when the receipt shows one, and a loud warning is printed when it does not.
 */
async function submit(label: string, shop: Shop, prepared: PreparedClaim, buyer: Buyer, list: Watchlist, env: CliEnv): Promise<number> {
  const { form, receipt } = shop.claim;
  const driver = env.formDriver();
  try {
    const fields = prepared.withBuyer(buyer);
    const submission = await submitClaim(driver, { url: prepared.url, form, receipt, fields });
    if (!submission.clicked) {
      // A browser's error can quote what was filled in.
      env.print(`${label}: ${withoutBuyer(submission.reason, buyer)}; the claim was not submitted and stays drafted.`);
      env.print(`The confirmation is used up: create ${MARKER} again to retry.`);
      return 1;
    }
    const { claim } = prepared;
    claim.state = "sent";
    claim.sent = env.today;
    saveWatchlist(list, env.watchlistPath);
    env.print(`${label}: submitted; the claim is marked sent on ${env.today}. Waiting for the shop's receipt at ${receipt.selector}.`);

    const reference = await readReference(driver, receipt);
    if (reference !== undefined) {
      claim.reference = reference;
      saveWatchlist(list, env.watchlistPath);
      env.print(`${label}: the shop's reference is ${reference}.`);
      return 0;
    }
    // After the click the shop may have the claim, but nothing proves it.
    env.print(`WARNING: ${label} was submitted, but no reference matching ${receipt.reference_pattern} could be read at ${receipt.selector}.`);
    env.print(`WARNING: the claim is marked sent on ${env.today} without a reference, so it is not sent twice.`);
    env.print("WARNING: check with the shop by hand that it has the claim.");
    return 1;
  } finally {
    await driver.close().catch(() => undefined);
  }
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

const BOUGHT_USAGE = `usage: price-watch bought ${BOUGHT_ARGS}`;
const BOUGHT_FLAGS = ["--paid", "--order", "--date", "--target"] as const;
type BoughtFlag = (typeof BOUGHT_FLAGS)[number];

/** One purchase to record, read from the command line. */
interface BoughtCommand {
  purchase: Purchase;
  /** The target of a watch `bought` creates; undefined when no --target was given. */
  target: number | undefined;
}

/**
 * `bought`: records a purchase and makes sure a watch will check it for price protection. Creates a
 * watch when none exists; never creates a second one or changes an existing watch's target.
 */
function bought(args: string[], env: CliEnv): number {
  const parsed = parseBought(args, env.today);
  if ("refused" in parsed) {
    refuseBought(env, parsed.refused);
    if (!parsed.malformed) return 1;
    env.print(BOUGHT_USAGE);
    return 2;
  }
  const { purchase, target } = parsed;
  const shop = shopsByName(env).get(purchase.shop);
  if (shop === undefined) return refuseBought(env, `no shop file for "${purchase.shop}" in ${env.shopsDir}/`);
  try {
    // The shop file's own rule for which products its pages can name; `check` applies it too.
    productUrl(shop, purchase.product);
    productSelector(shop, purchase.product);
  } catch (error) {
    if (error instanceof ShopError) return refuseBought(env, error.message);
    throw error;
  }

  const watchlist = loadWatchlist(env.watchlistPath);
  if (watchlist.purchases.some((p) => purchaseKey(p) === purchaseKey(purchase))) {
    return refuseBought(env, `a purchase with ${purchase.shop} order number ${purchase.order_number} already exists`);
  }
  watchlist.purchases.push(purchase);
  const lines = [`purchase ${purchase.order_number} recorded; claimable until ${lastClaimable(purchase, shop)}`];
  const { product } = purchase;
  const existing = watchlist.watches.find((w) => w.shop === purchase.shop && w.product === product);
  if (existing === undefined) {
    const target_price = target ?? purchase.paid_price;
    watchlist.watches.push({ shop: purchase.shop, product, target_price, state: "watching", added: env.today });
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
 * Reads `bought <shop> <product> --paid <price> --order <n> [--date YYYY-MM-DD] [--target <price>]`,
 * with `today` as the date when --date is left out. Returns why the arguments were refused instead;
 * `malformed` when their shape is wrong (usage is printed), not just a value.
 */
function parseBought(args: string[], today: CalendarDate): BoughtCommand | { refused: string; malformed: boolean } {
  const malformed = (refused: string) => ({ refused, malformed: true });
  const positionals: string[] = [];
  const flags = new Map<BoughtFlag, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    if (!(BOUGHT_FLAGS as readonly string[]).includes(arg)) return malformed(`unknown flag ${arg}`);
    const flag = arg as BoughtFlag;
    if (flags.has(flag)) return malformed(`${flag} is given twice`);
    const value = args[i + 1];
    if (value === undefined || value === "" || value.startsWith("--")) return malformed(`${flag} needs a value`);
    flags.set(flag, value);
    i++;
  }
  if (positionals.length !== 2) return malformed(`needs <shop> <product>, got ${positionals.length} of them`);
  const [shop, product] = positionals;
  if (shop === "") return malformed("<shop> is empty");
  if (product === "") return malformed("<product> is empty");
  const order_number = flags.get("--order");
  const paidText = flags.get("--paid");
  if (order_number === undefined) return malformed("--order is required");
  if (paidText === undefined) return malformed("--paid is required");

  const notAPrice = (flag: BoughtFlag, text: string) => ({
    refused: `${flag} must be a price, such as 329.00, got ${JSON.stringify(text)}`,
    malformed: false,
  });
  const paid_price = parsePrice(paidText);
  if (paid_price === undefined) return notAPrice("--paid", paidText);
  const targetText = flags.get("--target");
  const target = targetText === undefined ? undefined : parsePrice(targetText);
  if (targetText !== undefined && target === undefined) return notAPrice("--target", targetText);
  const date = flags.get("--date") ?? today;
  if (!isCalendarDate(date)) {
    return { refused: `--date must be a calendar date, YYYY-MM-DD, got ${JSON.stringify(date)}`, malformed: false };
  }
  return { purchase: { shop, product, date, paid_price, order_number }, target };
}

/** Prints why `bought` refused and that nothing was recorded; returns exit code 1. */
function refuseBought(env: CliEnv, reason: string): number {
  env.print(`bought: ${reason}; nothing was recorded.`);
  return 1;
}

/** A price typed on the command line, 0 or more with at most two decimals: "329", "329.00". */
function parsePrice(text: string): number | undefined {
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : undefined;
}

function formatPrice(price: number): string {
  return formatCents(toCents(price));
}

/**
 * Prints the report: as text, or with `json` as one JSON array of `{ shop, line }`, one per report
 * line. Reads the watchlist and the shop files; writes nothing, sends nothing.
 */
function report(json: boolean, env: CliEnv): number {
  const watchlist = loadWatchlist(env.watchlistPath);
  const shops = shopsByName(env);
  // Every purchase's window comes from its shop file.
  for (const purchase of watchlist.purchases) {
    if (!shops.has(purchase.shop)) {
      env.print(`${env.watchlistPath}: a purchase names shop "${purchase.shop}", which has no shop file in ${env.shopsDir}/`);
      return 1;
    }
  }
  const entries = reportEntries(watchlist, (name) => shops.get(name)!, env.today);
  if (json) env.print(JSON.stringify(entries));
  else for (const { line } of entries) env.print(line);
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
    vars: process.env,
    smtp: (options) => nodemailer.createTransport(options),
    formDriver: playwrightDriver,
  };
}

/** Today's date on the user's own calendar, YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
