// Alerts: the email that tells the buyer which watched products dropped below their target price.
// It is built from watches alone, so it can carry no order number or price paid.
import type { MailMessage, Mailer } from "./env.ts";
import { formatCents } from "./money.ts";
import { SEND_VARS, type SendVars, dryRunNote, sendMode } from "./send.ts";
import { type Shop, isHeld } from "./shop.ts";
import type { Watch, Watchlist } from "./watchlist.ts";

export interface AlertItem {
  watch: Watch;
  shop: Shop;
}

export interface AlertEmail {
  subject: string;
  text: string;
}

/** One line per watch: shop, product, last price, target, the reading's date and the product page's URL. */
export function alertLine({ watch, shop }: AlertItem): string {
  const money = (cents: number | undefined) => (cents === undefined ? "?" : `${formatCents(cents)} ${shop.currency}`);
  return `${watch.shop}  ${watch.product}  ${money(watch.last_price)}, target ${money(watch.target_price)}, read ${watch.last_checked ?? "?"}  ${shop.price.url}`;
}

/** The alert email for the given dropped watches. */
export function buildAlertEmail(items: AlertItem[]): AlertEmail {
  const count = products(items.length);
  const text = [
    `Below your target price:`,
    "",
    ...items.map(alertLine),
    "",
    "Sent by price-watch.",
  ].join("\n");
  return { subject: `price-watch: ${count} below your target price`, text: `${text}\n` };
}

function products(count: number): string {
  return count === 1 ? "1 product" : `${count} products`;
}

export interface SendAlertsInput {
  watchlist: Watchlist;
  /** The shop file of every dropped watch's shop. */
  shops: Map<string, Shop>;
  confirm: boolean;
  vars: SendVars;
  mailer: Mailer;
  print: (line: string) => void;
}

/**
 * `send alerts`: one email for every dropped watch at a released shop. Watches at held shops are shown as a
 * dry run and stay dropped. Returns the exit code and, after a sent email, the watchlist to write.
 */
export async function sendAlerts(input: SendAlertsInput): Promise<{ code: number; watchlist?: Watchlist }> {
  const { watchlist, shops, confirm, vars, print } = input;
  const items = watchlist.watches.filter((w) => w.state === "dropped").map((watch) => ({ watch, shop: shops.get(watch.shop)! }));
  if (items.length === 0) {
    print("No alerts to send: no watch is dropped. Nothing was sent.");
    return { code: 0 };
  }

  const held = items.filter((item) => isHeld(item.shop));
  for (const shopName of new Set(held.map((item) => item.shop.name))) {
    const shop = shops.get(shopName)!;
    print(dryRunNote(shop, { confirm, held: true }));
    print("These alerts were not sent, and their watches stay dropped:");
    for (const item of held.filter((i) => i.shop.name === shopName)) print(`  ${alertLine(item)}`);
  }

  const released = items.filter((item) => !isHeld(item.shop));
  if (released.length === 0) return { code: 0 };
  const email = buildAlertEmail(released);
  if (sendMode({ confirm, held: false }) === "dry-run") {
    print(`To: ${vars.buyerEmail ?? `(not set: ${SEND_VARS.buyerEmail})`}`);
    print(`Subject: ${email.subject}`);
    print("");
    for (const line of email.text.trimEnd().split("\n")) print(line);
    print("");
    print("Dry run: nothing was sent. A real send needs --confirm.");
    return { code: 0 };
  }

  const missing = [
    ...(vars.smtpUrl === undefined ? [SEND_VARS.smtpUrl] : []),
    ...(vars.buyerEmail === undefined ? [SEND_VARS.buyerEmail] : []),
  ];
  if (missing.length > 0) {
    print(`The email was not sent: ${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not set. The watches stay dropped.`);
    return { code: 1 };
  }
  const message: MailMessage = {
    from: { ...(vars.buyerName === undefined ? {} : { name: vars.buyerName }), address: vars.buyerEmail! },
    to: vars.buyerEmail!,
    subject: email.subject,
    text: email.text,
  };
  try {
    await input.mailer.send(vars.smtpUrl!, message);
  } catch (error) {
    // The SMTP URL holds credentials, so an error's own message is never printed: only a short code.
    const code = (error as { code?: unknown }).code;
    const reason = typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code) ? ` (${code})` : "";
    print(`The email was not sent: the SMTP server refused it or could not be reached${reason}. The watches stay dropped.`);
    return { code: 1 };
  }
  const sent = new Set(released.map((item) => item.watch));
  print(`Sent one alert email to ${vars.buyerEmail} for ${products(released.length)}. Their watches are now alerted.`);
  return {
    code: 0,
    watchlist: { ...watchlist, watches: watchlist.watches.map((w) => (sent.has(w) ? { ...w, state: "alerted" } : w)) },
  };
}
