// Setup shared by the CLI tests: a temporary project directory, the human's marker, shop A with its
// kill switch off (and a shop B beside it), a fetch for commands that read no page, the made-up SMTP
// settings, and fake SMTP transports.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Fetch } from "../src/check.ts";
import type { AlertMessage, Smtp, SmtpOptions } from "../src/alerts.ts";
import { MARKER } from "../src/send.ts";
import { loadShops, type Shop } from "../src/shop.ts";

/** A new, empty temporary directory. */
export function tempDir(prefix = "pw-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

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
  const dir = tempDir("pw-shops-");
  const text = readFileSync(join("shops", "shop-a.yaml"), "utf8").replace(/^dry_run: true/m, "dry_run: false");
  writeFileSync(join(dir, "shop-a.yaml"), text);
  return dir;
}

/** The fetch for a command that reads no product page: fails if called, so no test uses the network. */
export const noFetch: Fetch = () => Promise.reject(new Error("this command reads no product page"));

/** The made-up buyer from test/fixtures/buyer.json, the only buyer tests use. */
export const BUYER = JSON.parse(readFileSync(join("test", "fixtures", "buyer.json"), "utf8")) as { full_name: string; email: string };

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
