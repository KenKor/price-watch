// A made-up buyer for tests. Invented name, reserved example domain (RFC 2606): no real person.
export const BUYER = {
  full_name: "Robin Example",
  email: "robin@example.com",
} as const;

/** The environment variables a send reads the buyer's details from, plus an invented SMTP URL. */
export const BUYER_VARS: Record<string, string> = {
  PRICE_WATCH_BUYER_NAME: BUYER.full_name,
  PRICE_WATCH_BUYER_EMAIL: BUYER.email,
  PRICE_WATCH_SMTP_URL: "smtps://robin:not-a-real-secret@smtp.example.com:465",
};
