// Setup shared by the CLI tests: a temporary project directory, the human's marker, shop A with its
// kill switch off or otherwise edited (and a shop B beside it), the recorded page of shop A and
// variants of it, fetches that serve them or read no page, the made-up SMTP settings and buyer, fake
// SMTP transports, and fake form drivers.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Fetch } from "../src/check.ts";
import type { Buyer, FilledField } from "../src/claim.ts";
import type { AlertMessage, Smtp, SmtpOptions } from "../src/alerts.ts";
import { MARKER } from "../src/send.ts";
import { loadShops, type Shop } from "../src/shop.ts";
import type { FormDriver } from "../src/submit.ts";
import type { Claim, Purchase, Watch } from "../src/watchlist.ts";

/** The permission bits of the file at `path`, such as 0o600. */
export function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

/** A new, empty temporary directory. */
export function tempDir(prefix = "pw-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** A watchlist path in a fresh temporary directory, with no file there yet. */
export function tempPath(): string {
  return join(tempDir(), "watchlist.json");
}

// The PRD's worked example: a watch with target 299, and order A-1000001 bought 2026-11-25 at 329.00.
// Shop A's window_days is 14, so it is claimable until 2026-12-09; check drafts its claim on 2026-12-02.
export const WATCH: Watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-25" };
export const PURCHASE: Purchase = { shop: "shop-a", product: "A-MON27", date: "2026-11-25", paid_price: 329, order_number: "A-1000001" };
export const DRAFTED: Claim = { shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-02" };

/** Creates the human's marker in `projectDir`, as the human would before a confirmed send. */
export function writeMarker(projectDir: string): void {
  mkdirSync(dirname(join(projectDir, MARKER)), { recursive: true });
  writeFileSync(join(projectDir, MARKER), "");
}

export function hasMarker(projectDir: string): boolean {
  return existsSync(join(projectDir, MARKER));
}

/** Shop A as loaded from shops/: its kill switch is on. */
export function shopA(): Shop {
  return loadShops("shops").find((s) => s.name === "shop-a")!;
}

/** A shops directory holding shop A's file with its kill switch off. */
export function shopsDirWithKillSwitchOff(): string {
  return shopsDirWith(["\ndry_run: true", "\ndry_run: false"]);
}

/** The fetch for a command that reads no product page: fails if called, so no test uses the network. */
export const noFetch: Fetch = () => Promise.reject(new Error("this command reads no product page"));

/** The made-up buyer from test/fixtures/buyer.json, the only buyer tests use. */
export const BUYER = JSON.parse(readFileSync(join("test", "fixtures", "buyer.json"), "utf8")) as Buyer;

/** The environment variables a confirmed claim send reads the made-up buyer from. */
export const BUYER_VARS: Record<string, string> = {
  PRICE_WATCH_BUYER_NAME: BUYER.full_name,
  PRICE_WATCH_BUYER_EMAIL: BUYER.email,
};

/**
 * Made-up SMTP settings, with the made-up buyer as the recipient. The server uses the reserved
 * .invalid domain; the credentials are recognisable, so a test can show they never reach the output.
 */
export const SMTP_VARS: Record<string, string> = {
  PRICE_WATCH_SMTP_HOST: "smtp.example.invalid",
  PRICE_WATCH_SMTP_PORT: "587",
  PRICE_WATCH_SMTP_USER: "test-smtp-user",
  PRICE_WATCH_SMTP_PASS: "test-smtp-password",
  PRICE_WATCH_ALERT_TO: BUYER.email,
};

/** A fake SMTP transport: records the options it was opened with and every message given to it. */
export interface FakeSmtp {
  open: Smtp;
  opened: SmtpOptions[];
  messages: AlertMessage[];
}

/** The SMTP transport for a command that sends no email: fails if opened, so no test uses a server. */
export const noSmtp: Smtp = () => {
  throw new Error("this command sends no email");
};

/**
 * A fake SMTP transport. By default it accepts every message; `fail` makes it throw that error,
 * and `"reject recipient"` makes it answer but reject the recipient.
 */
export function fakeSmtp(fail?: Error | "reject recipient"): FakeSmtp {
  const fake: FakeSmtp = {
    opened: [],
    messages: [],
    open: (options) => {
      fake.opened.push(options);
      return {
        sendMail: async (message) => {
          fake.messages.push(message);
          if (fail instanceof Error) throw fail;
          if (fail === "reject recipient") return { accepted: [], rejected: [message.to] };
          return { accepted: [message.to], rejected: [] };
        },
      };
    },
  };
  return fake;
}

/** A shops directory with shop A as it is (dry_run: true) and a shop B with dry_run: false. */
export function shopsDirWithShopB(): string {
  const dir = tempDir("pw-shops-");
  const text = readFileSync(join("shops", "shop-a.yaml"), "utf8");
  writeFileSync(join(dir, "shop-a.yaml"), text);
  const shopB = text
    .replace(/^name: shop-a$/m, "name: shop-b")
    .replace(/^display_name: Shop A$/m, "display_name: Shop B")
    .replace(/^dry_run: true/m, "dry_run: false");
  writeFileSync(join(dir, "shop-b.yaml"), shopB);
  return dir;
}

/** The form driver for a command that submits nothing: fails if called, so no test opens a browser. */
export const noDriver = (): FormDriver => {
  throw new Error("this command submits no form");
};

/** The element at a shop's receipt selector: its text, and whether a person could see it. */
export interface ReceiptElement {
  text: string;
  visible: boolean;
}

// Shop A's receipt as the recorded page holds it before a submit: hidden, with a placeholder reference
// that matches the shop file's pattern (test/fixtures/shop-a-page.html, #thanks).
const RECEIPT_TEXT = "Thank you. Your claim reference is SA-000000. We will reply to the email address on the order within 5 working days.";
export const HIDDEN_RECEIPT: ReceiptElement = { text: RECEIPT_TEXT, visible: false };

/** Shop A's receipt as its submit handler shows it, with `reference` in it. */
export function shownReceipt(reference: string): ReceiptElement {
  return { text: edit(RECEIPT_TEXT, "SA-000000", reference), visible: true };
}

/** How a fake form driver's page behaves. */
export interface FakePage {
  /** The receipt element before the click; shop A's hidden receipt when left out. */
  receipt?: ReceiptElement;
  /** The receipt element once the submit button is clicked; unchanged when left out. */
  afterClick?: ReceiptElement;
  /** A step that throws, as a browser step does when it cannot be done. */
  failAt?: "open" | "fill" | "click" | "visibleText";
  /** The message the failing step throws; "<step> failed" when left out. */
  error?: string;
  /** Called while the receipt is being waited for: what the human would see if they stopped there. */
  whileWaiting?: () => void;
}

/**
 * A form driver over a fake page: no browser, no network. It records each step it was asked for,
 * the fields it filled, and how many drivers were made.
 */
export function fakeDriver(page: FakePage = {}) {
  const steps: string[] = [];
  const filled: FilledField[] = [];
  let made = 0;
  let receipt = page.receipt ?? HIDDEN_RECEIPT;
  const step = (name: NonNullable<FakePage["failAt"]>, detail: string) => {
    steps.push(`${name} ${detail}`);
    if (page.failAt === name) throw new Error(page.error ?? `${name} failed`);
  };
  const driver: FormDriver = {
    async open(url) {
      step("open", url);
    },
    async fill(formSelector, fields) {
      step("fill", formSelector);
      filled.push(...fields);
    },
    async click(selector) {
      step("click", selector);
      receipt = page.afterClick ?? receipt;
    },
    async visibleText(selector) {
      step("visibleText", selector);
      page.whileWaiting?.();
      return receipt.visible ? receipt.text : undefined;
    },
    async close() {
      steps.push("close");
    },
  };
  return {
    factory: (): FormDriver => {
      made++;
      return driver;
    },
    steps,
    filled,
    made: () => made,
  };
}

/** Shop A's recorded product page. It is untrusted content, hidden notice block included. */
export const PAGE = readFileSync("test/fixtures/shop-a-page.html", "utf8");
export const PRICE_329 = "€ 329.00";
const STOCK = '<p id="stock" class="small">In stock</p>';

/** `text` with `from` replaced by `to`; fails if `from` is not in it, so a variant never goes stale silently. */
export function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`the text has no ${JSON.stringify(from)}`);
  return text.replace(from, to);
}

/** The recorded page at another price, in stock or not. Each variant keeps the rest of the real page. */
export function pageAt(price: string, inStock = true): string {
  const priced = edit(PAGE, PRICE_329, price);
  return inStock ? priced : edit(priced, STOCK, "");
}

/** A shops directory holding shop A's file with each `from` replaced by its `to`. */
export function shopsDirWith(...edits: [from: string, to: string][]): string {
  const dir = tempDir("pw-shops-");
  const text = edits.reduce((yaml, [from, to]) => edit(yaml, from, to), readFileSync(join("shops", "shop-a.yaml"), "utf8"));
  writeFileSync(join(dir, "shop-a.yaml"), text);
  return dir;
}

/** What a fake fetch answers: a page with status 200, another status, or a failed request. */
export type Answer = string | { status: number; body?: string } | Error;

/** A fetch that gives every request `answer`, and records each URL in `requests`. */
export function answering(answer: Answer, requests: string[] = []): Fetch {
  return async (url) => {
    requests.push(url);
    if (answer instanceof Error) throw answer;
    if (typeof answer === "string") return new Response(answer, { status: 200 });
    return new Response(answer.body ?? "", { status: answer.status });
  };
}
