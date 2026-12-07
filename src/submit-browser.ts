// The real submitter: fills in and submits a shop's claim form in headless Chromium, with Playwright.
// The browser decides nothing: it types fixed values, clicks, and reads the receipt element's text.
// The browser context aborts the HTTP(S) requests that go through its route handler to another origin than
// the product page's, closes the WebSockets to one that the page opens with `new WebSocket(url)` and uses
// normally, blocks service workers, and removes Worker and SharedWorker from every page and frame
// (routeWebSocket doesn't see a WebSocket opened inside a worker). These blocks are a tripwire, not a wall:
// a hostile page can get around them (_apiConnect(), speculation-rules prefetch or prerender, a same-origin
// redirect to another site, DNS prefetch, WebRTC). The held shop and the confirmed send only decide whether
// this browser starts; once it does, a hostile page can send the buyer's details elsewhere. A proxy that
// lets only the shop's origin through, which would make this a wall, is #42.
// Playwright is imported only when a claim is actually submitted.
import type { ClaimSubmission, SubmitOutcome, Submitter } from "./env.ts";

/** How long to wait for the receipt after clicking submit. */
export const RECEIPT_TIMEOUT_MS = 10_000;

/**
 * Runs before any page script in every page and frame: removes Worker and SharedWorker, and makes sure the
 * page can't put them back. routeWebSocket only sees WebSockets the page itself opens.
 */
const REMOVE_WORKERS = `for (const name of ["Worker", "SharedWorker"]) {
  delete globalThis[name];
  Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false });
}`;

/** How long opening the product page may take. */
const PAGE_TIMEOUT_MS = 30_000;

export function createBrowserSubmitter(options: { receiptTimeoutMs?: number } = {}): Submitter {
  const receiptTimeout = options.receiptTimeoutMs ?? RECEIPT_TIMEOUT_MS;
  return {
    async submit(submission: ClaimSubmission, beforeClick: () => void): Promise<SubmitOutcome> {
      const { chromium } = await import("playwright");
      let browser: Awaited<ReturnType<typeof chromium.launch>>;
      try {
        browser = await chromium.launch({ headless: true });
      } catch {
        return { clicked: false, reason: "the browser could not be started (is Chromium installed? npx playwright install chromium)" };
      }
      try {
        const origin = new URL(submission.url).origin;
        const context = await browser.newContext({ serviceWorkers: "block" });
        await context.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"),
        );
        await context.addInitScript(REMOVE_WORKERS);
        await context.routeWebSocket(
          (url) => httpOrigin(url) !== origin,
          (socket) => socket.close({ code: 1008, reason: "blocked by price-watch" }),
        );
        const page = await context.newPage();
        try {
          const response = await page.goto(submission.url, { timeout: PAGE_TIMEOUT_MS });
          if (response !== null && !response.ok()) return { clicked: false, reason: `HTTP ${response.status()}` };
        } catch {
          return { clicked: false, reason: "page could not be opened" };
        }

        const forms = page.locator(submission.formSelector);
        if ((await forms.count()) === 0) return { clicked: false, reason: "claim form not found" };
        const form = forms.first();
        for (const field of submission.fields) {
          const inputs = form.locator(`[name="${cssString(field.name)}"]`);
          if ((await inputs.count()) === 0) return { clicked: false, reason: `form field ${field.name} not found` };
          if (typeof field.value === "boolean") await inputs.first().setChecked(field.value);
          else await inputs.first().fill(field.value);
        }
        const buttons = form.locator(submission.submitSelector);
        if ((await buttons.count()) === 0) return { clicked: false, reason: "submit button not found" };

        beforeClick();
        await buttons.first().click();
        const receipt = page.locator(submission.receiptSelector).first();
        try {
          await receipt.waitFor({ state: "visible", timeout: receiptTimeout });
        } catch {
          return { clicked: true };
        }
        return { clicked: true, receiptText: (await receipt.textContent()) ?? "" };
      } finally {
        await browser.close();
      }
    },
  };
}

/** The origin a WebSocket URL would have over HTTP: ws://host:1 is http://host:1, wss:// is https://. */
function httpOrigin(url: URL): string {
  const http = new URL(url.href);
  if (http.protocol === "ws:") http.protocol = "http:";
  if (http.protocol === "wss:") http.protocol = "https:";
  return http.origin;
}

/** A value for a double-quoted CSS attribute selector. */
function cssString(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}
