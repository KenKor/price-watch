// Money: prices are whole cents inside price-watch, and euros (or the shop's currency) in files and output.

/** A price in whole cents of the shop's currency. */
export type Cents = number;

/** Cents from a number such as 329 or 329.5, or undefined when it is negative or has more than two decimals. */
export function centsFromNumber(value: unknown): Cents | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  const cents = Math.round(value * 100);
  if (Math.abs(cents - value * 100) > 1e-6 || !Number.isSafeInteger(cents)) return undefined;
  return cents;
}

/** Cents from text such as "329", "329.5" or "329.00", or undefined when it is not such an amount. */
export function centsFromText(text: string): Cents | undefined {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (match === null) return undefined;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : undefined;
}

/** The number written to the watchlist: 32950 becomes 329.5. */
export function toAmount(cents: Cents): number {
  return cents / 100;
}

/** An amount with two decimals: 32950 becomes "329.50". */
export function formatCents(cents: Cents): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
