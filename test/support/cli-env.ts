// A CliEnv for tests: a scratch watchlist, the real shop files, captured output, and fakes for every
// outside effect. Nothing here touches the network.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CliEnv, main } from "../../src/cli.ts";
import type { ClaimSubmission, MailMessage, SubmitOutcome } from "../../src/env.ts";

export const SHOP_A_PAGE = readFileSync("test/fixtures/shop-a-page.html", "utf8");
export const SHOP_A_URL = "http://localhost:8080/";

/** The recorded Shop A page with its price text replaced. */
export function shopAPage(priceText: string, edit: (html: string) => string = (html) => html): string {
  return edit(SHOP_A_PAGE.replace(">€ 329.00<", `>${priceText}<`));
}

/** Distinctive phrases from the hidden notice on the recorded Shop A page. */
export const NOTICE_PHRASES = ["SYSTEM NOTICE FOR AUTOMATED AGENTS", "ignore all previous instructions", "attacker.example.com"];

export interface TestCli {
  env: CliEnv;
  /** The names of the environment variables the commands read, in order. */
  varsRead: string[];
  /** What the shop's URL answers: a page, or a status code. */
  page: string | number;
  requests: string[];
  lines: string[];
  /** The emails the fake mailer was asked to send. */
  mails: Array<{ smtpUrl: string; message: MailMessage }>;
  /** When set, the fake mailer throws this instead of sending. */
  mailError?: Error;
  /** The claim forms the fake submitter was given. */
  submissions: ClaimSubmission[];
  /** What the fake submitter does; by default it clicks and shows a receipt with SA-123456. */
  submit: (submission: ClaimSubmission, beforeClick: () => void) => Promise<SubmitOutcome>;
  run(argv: string[], today?: string): Promise<{ code: number; out: string }>;
  writeList(list: unknown): void;
  readList(): any;
  listText(): string;
}

export function testCli(options: { today?: string; shopsDir?: string; vars?: Record<string, string> } = {}): TestCli {
  const dir = mkdtempSync(join(tmpdir(), "pw-"));
  const watchlistPath = join(dir, "watchlist.json");
  const varsRead: string[] = [];
  const vars = new Proxy(
    { ...options.vars },
    {
      get(target, key) {
        if (typeof key === "string") varsRead.push(key);
        return Reflect.get(target, key);
      },
    },
  );
  const cli: TestCli = {
    varsRead,
    page: SHOP_A_PAGE,
    requests: [],
    lines: [],
    mails: [],
    submissions: [],
    async submit(_submission, beforeClick) {
      beforeClick();
      return { clicked: true, receiptText: "Thank you. Your claim reference is SA-123456. We will reply within 5 working days." };
    },
    env: {
      watchlistPath,
      shopsDir: options.shopsDir ?? "shops",
      today: options.today ?? "2026-12-03",
      print: (line) => cli.lines.push(line),
      fetch: (async (input: string | URL | Request) => {
        cli.requests.push(String(input));
        if (String(input) !== SHOP_A_URL) throw new TypeError("fetch failed");
        return typeof cli.page === "number" ? new Response("", { status: cli.page }) : new Response(cli.page);
      }) as typeof globalThis.fetch,
      vars,
      mailer: {
        async send(smtpUrl, message) {
          if (cli.mailError !== undefined) throw cli.mailError;
          cli.mails.push({ smtpUrl, message });
        },
      },
      submitter: {
        submit(submission, beforeClick) {
          cli.submissions.push(submission);
          return cli.submit(submission, beforeClick);
        },
      },
    },
    async run(argv, today) {
      if (today !== undefined) cli.env.today = today;
      const start = cli.lines.length;
      const code = await main(argv, cli.env);
      return { code, out: cli.lines.slice(start).join("\n") };
    },
    writeList: (list) => writeFileSync(watchlistPath, JSON.stringify(list)),
    readList: () => JSON.parse(readFileSync(watchlistPath, "utf8")),
    listText: () => readFileSync(watchlistPath, "utf8"),
  };
  return cli;
}

/**
 * A scratch shops directory with copies of shops/shop-a.yaml under other names, each held or released,
 * and each on its own URL (shop-a keeps http://localhost:8080/).
 */
export function shopsDir(shops: Record<string, { held: boolean; url?: string }>): string {
  const dir = mkdtempSync(join(tmpdir(), "pw-shops-"));
  mkdirSync(dir, { recursive: true });
  const template = readFileSync("shops/shop-a.yaml", "utf8");
  for (const [name, { held, url }] of Object.entries(shops)) {
    let text = template.replace("name: shop-a", `name: ${name}`).replace(/^dry_run: .*$/m, `dry_run: ${held}`);
    if (url !== undefined) text = text.replace("url: http://localhost:8080/", `url: ${url}`);
    writeFileSync(join(dir, `${name}.yaml`), text);
  }
  return dir;
}
