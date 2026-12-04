// Submitting one claim on the shop's web form (PRD watch-shop-a, Send claim steps 6 to 8; decisions
// 11, 15, 20). The browser sits behind FormDriver: src/playwright-driver.ts is the real one, and
// tests inject fakes, so no test opens a browser.
import type { FilledField } from "./claim.ts";
import type { ClaimForm, Receipt } from "./shop.ts";

/** One browser page, driven step by step. Each step throws when it cannot be done. */
export interface FormDriver {
  /** Opens `url` in a new page. */
  open(url: string): Promise<void>;
  /** Fills each named field inside the form at `formSelector`; `true` ticks a checkbox, `false` clears it. */
  fill(formSelector: string, fields: FilledField[]): Promise<void>;
  /**
   * Clicks the element at `selector`. Throws only when the click did not happen, so that a throw means
   * the shop cannot have the claim; once the click is done, it returns without waiting for what follows.
   */
  click(selector: string): Promise<void>;
  /**
   * Waits until the element at `selector` is visible and returns its text, or undefined when it does
   * not become visible in time. A hidden element is never read.
   */
  visibleText(selector: string): Promise<string | undefined>;
  /** Closes the page and its browser. */
  close(): Promise<void>;
}

/**
 * What submitting a claim came to.
 * - Not clicked: a step before the click failed, so the shop cannot have the claim.
 * - Clicked: the shop may have the claim. `reference` is the match of the shop's
 *   `reference_pattern` in the visible receipt, or undefined when none could be read.
 */
export type Submission =
  | { clicked: false; reason: string }
  | { clicked: true; reference: string | undefined };

/** What to submit: the claim form filled in, on the page where it lives (decision 15). */
export interface ClaimSubmission {
  url: string;
  form: ClaimForm;
  receipt: Receipt;
  fields: FilledField[];
}

/**
 * Opens the page, fills the form, clicks submit, and reads the reference from the receipt once it is
 * visible. Only the receipt's text is read, and only the match is returned: the page is untrusted.
 * Leaves the driver open, so the caller can record the outcome before closing it.
 */
export async function submitClaim(driver: FormDriver, submission: ClaimSubmission): Promise<Submission> {
  const before = await stepsBeforeClick(driver, submission);
  if (before !== undefined) return { clicked: false, reason: before };
  const { receipt } = submission;
  let text: string | undefined;
  try {
    text = await driver.visibleText(receipt.selector);
  } catch {
    text = undefined; // the click happened; an unreadable receipt is a missing reference (decision 20)
  }
  const match = text === undefined ? null : new RegExp(receipt.reference_pattern).exec(text);
  return { clicked: true, reference: match?.[0] };
}

/** Opens, fills and clicks; returns why a step failed, or undefined once the click is done. */
async function stepsBeforeClick(driver: FormDriver, { url, form, fields }: ClaimSubmission): Promise<string | undefined> {
  const steps: [string, () => Promise<void>][] = [
    [`could not open ${url}`, () => driver.open(url)],
    [`could not fill the form ${form.selector}`, () => driver.fill(form.selector, fields)],
    [`could not click ${form.submit}`, () => driver.click(form.submit)],
  ];
  for (const [failed, step] of steps) {
    try {
      await step();
    } catch (error) {
      return `${failed}: ${firstLine(error)}`;
    }
  }
  return undefined;
}

/** An error's first line: a browser's error can go on with a call log that quotes the page. */
function firstLine(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split("\n")[0]!.trim();
}
