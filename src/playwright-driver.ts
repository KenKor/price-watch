// The real form driver: Playwright with headless Chromium (PRD watch-shop-a, decision 11). Setup needs
// `npx playwright install chromium`. Playwright is loaded only when a confirmed send opens the page, so
// no other command pays for it. Tests never use this driver; the human tries it against `npm run site`.
import type { Browser, Page } from "playwright";
import type { FormDriver } from "./submit.ts";

/** How long one browser step may take, the wait for the receipt to be visible included. */
const STEP_TIMEOUT_MS = 30_000;

/** A form driver on a new headless Chromium, launched when the page is opened and closed with it. */
export function playwrightDriver(): FormDriver {
  let browser: Browser | undefined;
  let page: Page | undefined;
  const openPage = (): Page => {
    if (page === undefined) throw new Error("no page is open");
    return page;
  };
  return {
    async open(url) {
      const { chromium } = await import("playwright");
      browser = await chromium.launch();
      page = await browser.newPage();
      page.setDefaultTimeout(STEP_TIMEOUT_MS);
      const response = await page.goto(url);
      if (response !== null && !response.ok()) throw new Error(`HTTP ${response.status()}`);
    },
    async fill(formSelector, fields) {
      // Locators are strict: a selector that matches more than one element throws, and nothing is guessed.
      const form = openPage().locator(formSelector);
      for (const [name, value] of fields) {
        const field = form.locator(`[name="${cssString(name)}"]`);
        if (typeof value === "boolean") await field.setChecked(value);
        else await field.fill(value);
      }
    },
    async click(selector) {
      // Without noWaitAfter, click waits for a navigation the click started and can throw after the
      // shop has the claim; FormDriver.click throws only when the click did not happen. Playwright marks
      // the option deprecated because it will become the default; keep it until then.
      await openPage().locator(selector).click({ noWaitAfter: true });
    },
    async visibleText(selector) {
      const receipt = openPage().locator(selector);
      try {
        // The receipt may already be on the page, hidden, with a text that matches the pattern.
        await receipt.waitFor({ state: "visible" });
      } catch (error) {
        const { errors } = await import("playwright");
        if (error instanceof errors.TimeoutError) return undefined;
        throw error;
      }
      return receipt.innerText();
    },
    async close() {
      await browser?.close();
    },
  };
}

/** `text` escaped for a double-quoted CSS string. */
function cssString(text: string): string {
  return text.replace(/["\\]/g, "\\$&");
}
