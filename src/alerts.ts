// The alert email: one message listing every dropped watch (PRD watch-shop-a, decision 10). This
// module builds the message and reads the SMTP settings from environment variables; the send guard
// (src/send.ts) decides whether it goes out, and an injected SMTP transport sends it, so no test
// uses the network or a mail server.
import type { Shop } from "./shop.ts";
import { type Watch, formatCents, toCents } from "./watchlist.ts";

/** How output names the recipient: logs carry no personal data, so never the address itself. */
export const RECIPIENT_SHOWN = "$PRICE_WATCH_ALERT_TO";

/** The alert's content: its subject and one line per dropped watch. */
export interface AlertEmail {
  subject: string;
  lines: string[];
}

/** The alert as handed to the SMTP transport. */
export interface AlertMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
}

/** One line of the email: `Shop A  A-MON27  289.00 (target 299.00)`. */
export function alertLine(watch: Watch, shop: Shop): string {
  // A dropped watch always has last_price: it is the in-stock price that made it dropped.
  const price = formatCents(toCents(watch.last_price!));
  return `${shop.display_name}  ${watch.product}  ${price} (target ${formatCents(toCents(watch.target_price))})`;
}

/** The subject and body of the email for `watches`, each with its shop. */
export function alertEmail(watches: Watch[], shopOf: (watch: Watch) => Shop): AlertEmail {
  const count = watches.length;
  return {
    subject: `price-watch: ${count} ${count === 1 ? "price" : "prices"} below target`,
    lines: watches.map((watch) => alertLine(watch, shopOf(watch))),
  };
}

/** The email as the human sees it: the recipient as `$PRICE_WATCH_ALERT_TO`, never the address. */
export function printableEmail(email: AlertEmail): string[] {
  return [`To: ${RECIPIENT_SHOWN}`, `Subject: ${email.subject}`, "", ...email.lines, ""];
}

/** The subset of nodemailer's SMTP options price-watch sets. */
export interface SmtpOptions {
  host: string;
  port: number;
  /** TLS from the start (port 465); otherwise STARTTLS. */
  secure: boolean;
  /** Refuse to send credentials over a connection that did not upgrade to TLS. */
  requireTLS: boolean;
  auth?: { user: string; pass: string };
}

/** What the transport reports for an accepted message. */
export interface SendInfo {
  accepted?: unknown[];
  rejected?: unknown[];
}

export interface MailTransport {
  sendMail(message: AlertMessage): Promise<SendInfo>;
}

/** Opens an SMTP transport; `nodemailer.createTransport` in production, a fake in tests. */
export type Smtp = (options: SmtpOptions) => MailTransport;

/** The environment variables a confirmed alert reads (PRD watch-shop-a, decision 10). */
export const ALERT_VARS = {
  host: "PRICE_WATCH_SMTP_HOST",
  port: "PRICE_WATCH_SMTP_PORT",
  user: "PRICE_WATCH_SMTP_USER",
  pass: "PRICE_WATCH_SMTP_PASS",
  from: "PRICE_WATCH_ALERT_FROM",
  to: "PRICE_WATCH_ALERT_TO",
} as const;

/** Submission with STARTTLS, when PRICE_WATCH_SMTP_PORT is unset. */
const DEFAULT_PORT = 587;
/** The port for TLS from the start (SMTPS). */
const SMTPS_PORT = 465;

export interface AlertSettings {
  smtp: SmtpOptions;
  from: string;
  to: string;
}

type Vars = Record<string, string | undefined>;

/** Reads the SMTP settings and the recipient, or says which variable is missing or wrong. */
export function readAlertSettings(vars: Vars): AlertSettings | { error: string } {
  const get = (name: string) => (vars[name] === "" ? undefined : vars[name]);
  const host = get(ALERT_VARS.host);
  const to = get(ALERT_VARS.to);
  const user = get(ALERT_VARS.user);
  const pass = get(ALERT_VARS.pass);
  const portText = get(ALERT_VARS.port);
  const unset = [host === undefined && ALERT_VARS.host, to === undefined && ALERT_VARS.to].filter(Boolean);
  if (unset.length > 0) return { error: `${unset.join(" and ")} ${unset.length === 1 ? "is" : "are"} not set` };
  const port = portText === undefined ? DEFAULT_PORT : Number(portText);
  if (!/^\d+$/.test(portText ?? String(DEFAULT_PORT)) || port < 1 || port > 65535) {
    return { error: `${ALERT_VARS.port} must be a port number from 1 to 65535` };
  }
  if ((user === undefined) !== (pass === undefined)) {
    return { error: `${ALERT_VARS.user} and ${ALERT_VARS.pass} must be set together` };
  }
  const auth = user === undefined ? undefined : { user, pass: pass! };
  const secure = port === SMTPS_PORT;
  return {
    smtp: { host: host!, port, secure, requireTLS: !secure && auth !== undefined, ...(auth && { auth }) },
    from: get(ALERT_VARS.from) ?? to!,
    to: to!,
  };
}

/**
 * Hands the email to the SMTP server. Resolves once the server accepts it; rejects on any failure,
 * including a server that answers but rejects the recipient.
 */
export async function deliver(smtp: Smtp, settings: AlertSettings, email: AlertEmail): Promise<void> {
  const transport = smtp(settings.smtp);
  const info = await transport.sendMail({
    from: settings.from,
    to: settings.to,
    subject: email.subject,
    text: email.lines.map((line) => `${line}\n`).join(""),
  });
  if ((info.rejected?.length ?? 0) > 0 || info.accepted?.length === 0) {
    throw new Error(`the SMTP server did not accept ${RECIPIENT_SHOWN}`);
  }
}

/**
 * `text` with every credential and address from the alert variables replaced by the variable's
 * name, plainly and base64-encoded as SMTP AUTH sends them, so an error never shows one.
 */
export function redact(text: string, vars: Vars): string {
  const secrets: [string, string][] = [];
  const user = vars[ALERT_VARS.user];
  const pass = vars[ALERT_VARS.pass];
  for (const name of [ALERT_VARS.user, ALERT_VARS.pass, ALERT_VARS.from, ALERT_VARS.to]) {
    const value = vars[name];
    if (value === undefined || value === "") continue;
    secrets.push([value, `$${name}`], [base64(value), `base64($${name})`]);
  }
  if (user && pass) secrets.push([base64(`\0${user}\0${pass}`), "base64(AUTH PLAIN credentials)"]);
  // Longest first, so a value that contains another is replaced whole.
  secrets.sort(([a], [b]) => b.length - a.length);
  return secrets.reduce((out, [value, name]) => out.split(value).join(name), text);
}

function base64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}
