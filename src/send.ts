// The send guard. Every outward send (an alert, a claim) is a dry run unless the command carries --confirm,
// and every send for a held shop is a dry run even then. The guard decides the mode; channels do the sending.
import type { Shop } from "./shop.ts";

export type SendMode = "dry-run" | "confirmed";

export interface SendOptions {
  /** True only when the human passed --confirm on this command. */
  confirm: boolean;
  /** True when the shop file holds the shop (it does not set `dry_run: false`). */
  held: boolean;
}

/** The mode a send runs in: a dry run unless confirmed, and always a dry run at a held shop. */
export function sendMode(options: SendOptions): SendMode {
  return options.confirm === true && options.held === false ? "confirmed" : "dry-run";
}

/** What an unconfirmed dry run says. */
export const DRY_RUN_UNCONFIRMED = "Dry run: nothing was sent. A real send needs --confirm.";

/** What a dry run says about why nothing was sent. */
export function dryRunNote(shop: Shop, options: SendOptions): string {
  if (options.held) {
    return `Dry run: ${shop.name} is held (its shop file keeps it in dry run), so nothing was sent${options.confirm ? ", even with --confirm" : ""}. Only you release a held shop.`;
  }
  return DRY_RUN_UNCONFIRMED;
}

/** The environment variables a send reads. Nothing else reads them, and nothing writes them anywhere. */
export const SEND_VARS = {
  buyerName: "PRICE_WATCH_BUYER_NAME",
  buyerEmail: "PRICE_WATCH_BUYER_EMAIL",
  smtpUrl: "PRICE_WATCH_SMTP_URL",
} as const;

export type SendVars = Partial<Record<keyof typeof SEND_VARS, string>>;

/** The buyer's name and email and the SMTP URL, as set in the environment. Unset or blank ones are left out. */
export function readSendVars(vars: Record<string, string | undefined>): SendVars {
  const read: SendVars = {};
  for (const [key, name] of Object.entries(SEND_VARS) as Array<[keyof typeof SEND_VARS, string]>) {
    const value = vars[name]?.trim();
    if (value) read[key] = value;
  }
  return read;
}
