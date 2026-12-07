// The command line's seam to the outside world. Every outside effect (clock, output, HTTP, and later SMTP
// and the browser) enters through CliEnv, so tests pass fakes and touch no network.
export interface CliEnv {
  watchlistPath: string;
  /** The directory of shop files, shops/<name>.yaml. */
  shopsDir: string;
  /** ISO calendar date, YYYY-MM-DD. */
  today: string;
  print: (line: string) => void;
  /** Plain HTTP for reading product pages. */
  fetch: typeof globalThis.fetch;
  /** Sends one email over SMTP. */
  mailer: Mailer;
  /** Fills in and submits a shop's claim form in a browser. */
  submitter: Submitter;
  /** Environment variables. Only a send reads them: the buyer's name and email, and the SMTP URL. */
  vars: Record<string, string | undefined>;
}

export interface MailMessage {
  from: { name?: string; address: string };
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  /** Sends one message through the SMTP server at `smtpUrl`. Throws when it is not sent. */
  send(smtpUrl: string, message: MailMessage): Promise<void>;
}

/** What the browser is asked to do: fill a claim form with fixed values, submit it, and read the receipt. */
export interface ClaimSubmission {
  /** The product page that holds the claim form. */
  url: string;
  formSelector: string;
  /** Fields by `name` inside the form: a string is typed in, true ticks a checkbox, false leaves it unticked. */
  fields: Array<{ name: string; value: string | boolean }>;
  submitSelector: string;
  receiptSelector: string;
}

/**
 * Either the form was not submitted (a fixed reason, never page text), or the submit button was clicked,
 * with the receipt element's text when one became visible.
 */
export type SubmitOutcome = { clicked: false; reason: string } | { clicked: true; receiptText?: string };

export interface Submitter {
  /**
   * Fills in and submits the form. Calls `beforeClick` right before clicking submit; when it throws, nothing
   * is clicked and the error propagates.
   */
  submit(submission: ClaimSubmission, beforeClick: () => void): Promise<SubmitOutcome>;
}

/** A command refused what it was asked to do; its message says why. Exit code 1. */
export class Refusal extends Error {}

/** A command was called the wrong way; its message says how to call it. Exit code 2. */
export class UsageError extends Error {}
