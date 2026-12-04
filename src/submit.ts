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
 * What submitting a claim came to. Not clicked: a step before the click failed, so the shop cannot
 * have the claim. Clicked: the shop may have it, whatever its receipt says later.
 */
export type Submission = { clicked: false; reason: string } | { clicked: true };

/** What to submit: the claim form filled in, on the page where it lives (decision 15). */
export interface ClaimSubmission {
  url: string;
  form: ClaimForm;
  receipt: Receipt;
  fields: FilledField[];
}

/**
 * Opens the page, fills the form and clicks submit. Returns as soon as the click is done, so the
 * caller can record the claim as sent before waiting for the receipt (readReference). Leaves the
 * driver open.
 */
export async function submitClaim(driver: FormDriver, submission: ClaimSubmission): Promise<Submission> {
  const before = await stepsBeforeClick(driver, submission);
  return before === undefined ? { clicked: true } : { clicked: false, reason: before };
}

/**
 * The shop's reference after a click: the match of `reference_pattern` in the receipt once it is
 * visible, or undefined when none can be read (decision 20). Only the receipt's text is read, and only
 * the match is returned: the page is untrusted.
 */
export async function readReference(driver: FormDriver, receipt: Receipt): Promise<string | undefined> {
  let text: string | undefined;
  try {
    text = await driver.visibleText(receipt.selector);
  } catch {
    return undefined;
  }
  return text === undefined ? undefined : new RegExp(receipt.reference_pattern).exec(text)?.[0];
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
