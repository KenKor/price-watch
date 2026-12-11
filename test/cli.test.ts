import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fetch } from "../src/check.ts";
import { type CliEnv, main } from "../src/cli.ts";
import type { FormDriver } from "../src/submit.ts";
import {
  BUYER,
  BUYER_VARS,
  DRAFTED,
  type FakeSmtp,
  PURCHASE,
  SMTP_VARS,
  answering,
  fakeDriver,
  fakeSmtp,
  hasMarker,
  noDriver,
  noFetch,
  pageAt,
  shopsDirWithKillSwitchOff,
  shopsDirWithShopB,
  shownReceipt,
  tempDir,
  writeMarker,
} from "./helpers.ts";

interface RunOptions {
  /** Create the human's marker in the temporary project directory first. */
  marker?: boolean;
  shopsDir?: string;
  /** The whole watchlist, instead of `watches` alone. */
  list?: object;
  fetch?: Fetch;
  /** Environment variables; the made-up SMTP settings by default. */
  vars?: Record<string, string | undefined>;
  /** The SMTP transport; one that accepts every message by default. */
  smtp?: FakeSmtp;
  /** The form driver; one that fails if called by default. */
  formDriver?: () => FormDriver;
}

/** Runs one command in a temporary project directory. */
async function run(argv: string[], watches: unknown[] = [], options: RunOptions = {}) {
  const dir = tempDir();
  const watchlistPath = join(dir, "watchlist.json");
  if (options.list !== undefined) writeFileSync(watchlistPath, JSON.stringify(options.list));
  else if (watches.length > 0) writeFileSync(watchlistPath, JSON.stringify({ watches, claims: [] }));
  if (options.marker === true) writeMarker(dir);
  const lines: string[] = [];
  const smtp = options.smtp ?? fakeSmtp();
  const env: CliEnv = {
    watchlistPath,
    shopsDir: options.shopsDir ?? "shops",
    projectDir: dir,
    today: "2026-12-03",
    print: (line) => lines.push(line),
    fetch: options.fetch ?? noFetch,
    vars: options.vars ?? SMTP_VARS,
    smtp: smtp.open,
    formDriver: options.formDriver ?? noDriver,
  };
  const code = await main(argv, env);
  const watchlist = () => JSON.parse(readFileSync(watchlistPath, "utf8")) as { watches: { product: string; state: string }[] };
  return { code, out: lines.join("\n"), hasMarker: hasMarker(dir), smtp, watchlist };
}

const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-12-01" };

describe("due", () => {
  it("says nothing is due on an empty watchlist", async () => {
    const { code, out } = await run(["due"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("lists a watch that has never been checked", async () => {
    const { out } = await run(["due"], [watch]);
    expect(out).toContain("shop-a");
    expect(out).toContain("A-MON27");
    expect(out).not.toMatch(/nothing is due/);
  });

  it("does not list a watch checked today on a shop checked every day", async () => {
    const { out } = await run(["due"], [{ ...watch, last_checked: "2026-12-03" }]);
    expect(out).toMatch(/nothing is due/);
  });

  it("lists a watch checked yesterday on a shop checked every day", async () => {
    const { out } = await run(["due"], [{ ...watch, last_checked: "2026-12-02" }]);
    expect(out).toContain("A-MON27");
  });

  it("does not list a product the shop no longer sells", async () => {
    const { out } = await run(["due"], [{ ...watch, state: "gone" }]);
    expect(out).toMatch(/nothing is due/);
  });

  it("ignores a gone watch whose shop file has been removed", async () => {
    const { code, out } = await run(["due"], [{ ...watch, shop: "shop-z", state: "gone" }]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("fails clearly on a watch for a shop without a shop file", async () => {
    const { code, out } = await run(["due"], [{ ...watch, shop: "shop-z" }]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
  });
});

describe("send: arguments", () => {
  it("prints usage for a bare send and sends nothing", async () => {
    const { code, out } = await run(["send"]);
    expect(code).toBe(2);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toContain("send claim <shop> <order-number> [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  it("prints usage for an unknown send sub-command", async () => {
    const { code, out } = await run(["send", "foo"]);
    expect(code).toBe(2);
    expect(out).toContain('"foo"');
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 5: the mistyped flag is now on
  // `send alerts`, and the refusal prints usage and exits 2 (was `send --confrim`, exit 1).
  it("refuses a mistyped flag rather than reading it as a dry run", async () => {
    const { code, out } = await run(["send", "alerts", "--confrim"]);
    expect(code).toBe(2);
    expect(out).toMatch(/--confrim/);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });

  it.each([
    [["claim"]],
    [["claim", "shop-a"]],
    [["claim", "shop-a", "A-1000001", "A-1000002"]],
    [["claim", "shop-a", "A-1000001", "--confrim"]],
    [["claim", "--confirm", "shop-a"]],
    [["alerts", "shop-a"]],
  ])("prints usage for send %j and sends nothing", async (args) => {
    const { code, out } = await run(["send", ...args]);
    expect(code).toBe(2);
    expect(out).toContain("usage: price-watch send alerts [--confirm]");
    expect(out).toMatch(/nothing was sent/i);
  });
});

/** The SMTP timeouts every transport is opened with, so a stalled server cannot hang a send. */
const TIMEOUTS = { connectionTimeout: 30_000, greetingTimeout: 30_000, socketTimeout: 60_000 };

const NO_MARKER = "no confirmation marker: create .price-watch/confirmed to approve this one send";
const KILL_SWITCH = "shop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.";

describe("send claim", () => {
  const claim = ["send", "claim", "shop-a", "A-1000001"];
  // Changed under docs/prds/completed/watch-shop-a.md, plan item 7: send claim now finds a drafted
  // claim and checks its price again, so each case has one and a page below the price paid.
  const claimable = {
    list: {
      watches: [watch],
      purchases: [PURCHASE],
      claims: [DRAFTED],
    },
    fetch: answering(pageAt("€ 309.00")),
  };

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 5: a dry run is now
  // `send claim <shop> <order-number>` (was bare `send`).
  it("sends nothing without --confirm and says so", async () => {
    const { code, out } = await run(claim, [], claimable);
    expect(code).toBe(0);
    expect(out).toMatch(/dry run/i);
    expect(out).toMatch(/nothing was sent/i);
  });

  it("leaves an existing marker in place on a dry run", async () => {
    const { hasMarker } = await run(claim, [], { ...claimable, marker: true, shopsDir: shopsDirWithKillSwitchOff() });
    expect(hasMarker).toBe(true);
  });

  it("refuses a confirmed send without the marker", async () => {
    const { code, out } = await run([...claim, "--confirm"], [], { ...claimable, shopsDir: shopsDirWithKillSwitchOff() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
  });

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 7: the kill switch's dry run now
  // prints the filled form first (was exactly the kill-switch line); test/send-claim.test.ts has the form.
  it("holds a confirmed send back for a shop with dry_run: true, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run([...claim, "--confirm"], [], { ...claimable, marker: true });
    expect(code).toBe(0);
    expect(out.endsWith(`\n${KILL_SWITCH}`)).toBe(true);
    expect(hasMarker).toBe(true);
  });

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 5: a confirmed send is now
  // `send claim ... --confirm` and needs the marker and a shop with dry_run: false (was `send --confirm`).
  // Changed under docs/prds/completed/watch-shop-a.md, plan item 8: the confirmed send now submits the
  // claim through the form driver, with the buyer from the environment (was "sends nothing with
  // --confirm either, because no channel sends yet": exit 1, "nothing was sent"). Item 5 says its
  // placeholder lasts "until items 6 and 8 land". The marker is still used up.
  it("submits the claim with --confirm, and uses up the marker", async () => {
    const driver = fakeDriver({ afterClick: shownReceipt("SA-123456") });
    const { code, out, hasMarker } = await run([...claim, "--confirm"], [], {
      ...claimable,
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      vars: BUYER_VARS,
      formDriver: driver.factory,
    });
    expect(code).toBe(0);
    expect(out).toBe(
      "shop-a order A-1000001: submitted; the claim is marked sent on 2026-12-03. Waiting for the shop's receipt at #thanks.\n" +
        "shop-a order A-1000001: the shop's reference is SA-123456.",
    );
    expect(driver.made()).toBe(1);
    expect(hasMarker).toBe(false);
  });

  it("refuses a shop without a shop file, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "claim", "shop-z", "A-1000001", "--confirm"], [], { marker: true });
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
    expect(out).toMatch(/nothing was sent/i);
    expect(hasMarker).toBe(true);
  });
});

describe("send alerts", () => {
  const dropped = { ...watch, state: "dropped", last_checked: "2026-12-03", last_price: 289 };

  it("says no alerts are pending when no watch has dropped, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [watch], { marker: true });
    expect(code).toBe(0);
    expect(out).toBe("no alerts pending");
    expect(hasMarker).toBe(true);
  });

  it("sends nothing without --confirm, and leaves an existing marker in place", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts"], [dropped], { marker: true, shopsDir: shopsDirWithKillSwitchOff() });
    expect(code).toBe(0);
    expect(out).toMatch(/dry run: nothing was sent/i);
    expect(hasMarker).toBe(true);
  });

  it("refuses a confirmed send without the marker", async () => {
    const { code, out } = await run(["send", "alerts", "--confirm"], [dropped], { shopsDir: shopsDirWithKillSwitchOff() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
  });

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 6 (#13): the held watches are now
  // listed as dry run after the kill-switch line (was the kill-switch line alone).
  it("holds a confirmed send back for a shop with dry_run: true, and keeps the marker", async () => {
    const { code, out, hasMarker, smtp, watchlist } = await run(["send", "alerts", "--confirm"], [dropped], { marker: true });
    expect(code).toBe(0);
    expect(out).toBe([KILL_SWITCH, "Not sent (dry run), still dropped:", "  Shop A  A-MON27  289.00 (target 299.00)"].join("\n"));
    expect(hasMarker).toBe(true);
    expect(smtp.opened).toEqual([]);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped"]);
  });

  // Changed under docs/prds/completed/watch-shop-a.md, plan item 6 (#13): a confirmed send now sends
  // the email and exits 0 (was: deletes the marker, says nothing was sent, exits 1, until item 6).
  it("deletes the marker on a confirmed send, and sends the email", async () => {
    const { code, out, hasMarker, smtp } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
    });
    expect(code).toBe(0);
    expect(out).toMatch(/^Sent: 1 watch alerted\.$/m);
    expect(smtp.messages).toHaveLength(1);
    expect(hasMarker).toBe(false);
  });

  it("fails clearly on a dropped watch for a shop without a shop file, and keeps the marker", async () => {
    const { code, out, hasMarker } = await run(["send", "alerts", "--confirm"], [{ ...dropped, shop: "shop-z" }], {
      marker: true,
    });
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
    expect(hasMarker).toBe(true);
  });
});

describe("send alerts: the email", () => {
  const dropped = { ...watch, state: "dropped", last_checked: "2026-12-03", last_price: 289 };
  const dropped2 = { ...dropped, product: "A-MON32", target_price: 450, last_price: 419.5 };

  it("prints the email on a dry run, one line per dropped watch, and changes nothing", async () => {
    const { code, out, smtp, watchlist } = await run(["send", "alerts"], [dropped, watch, dropped2]);
    expect(code).toBe(0);
    expect(out).toBe(
      [
        "To: $PRICE_WATCH_ALERT_TO",
        "Subject: price-watch: 2 prices below target",
        "",
        "Shop A  A-MON27  289.00 (target 299.00)",
        "Shop A  A-MON32  419.50 (target 450.00)",
        "",
        "Dry run: nothing was sent. A real send needs --confirm.",
      ].join("\n"),
    );
    expect(out).not.toContain(SMTP_VARS.PRICE_WATCH_ALERT_TO);
    expect(smtp.opened).toEqual([]);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped", "watching", "dropped"]);
  });

  it("sends one message over SMTP on a confirmed send, then makes exactly those watches alerted", async () => {
    const { code, out, smtp, watchlist } = await run(["send", "alerts", "--confirm"], [dropped, watch, dropped2], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
    });
    expect(code).toBe(0);
    expect(smtp.opened).toEqual([
      {
        host: "smtp.example.invalid",
        port: 587,
        secure: false,
        requireTLS: true,
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 60_000,
        auth: { user: "test-smtp-user", pass: "test-smtp-password" },
      },
    ]);
    expect(smtp.messages).toEqual([
      {
        from: BUYER.email,
        to: BUYER.email,
        subject: "price-watch: 2 prices below target",
        text: "Shop A  A-MON27  289.00 (target 299.00)\nShop A  A-MON32  419.50 (target 450.00)\n",
      },
    ]);
    expect(out).toBe(
      [
        "To: $PRICE_WATCH_ALERT_TO",
        "Subject: price-watch: 2 prices below target",
        "",
        "Shop A  A-MON27  289.00 (target 299.00)",
        "Shop A  A-MON32  419.50 (target 450.00)",
        "",
        "Sent: 2 watches alerted.",
      ].join("\n"),
    );
    expect(watchlist().watches.map((w) => w.state)).toEqual(["alerted", "watching", "alerted"]);
  });

  it("leaves out the watches of a dry_run: true shop, lists them as dry run, and keeps them dropped", async () => {
    const shopB = { ...dropped, shop: "shop-b", product: "B-TV55", target_price: 600, last_price: 549 };
    const { code, out, hasMarker, smtp, watchlist } = await run(["send", "alerts", "--confirm"], [dropped, shopB], {
      marker: true,
      shopsDir: shopsDirWithShopB(),
    });
    expect(code).toBe(0);
    expect(smtp.messages.map((m) => m.text)).toEqual(["Shop B  B-TV55  549.00 (target 600.00)\n"]);
    expect(out).toMatch(/^shop-a: dry_run is true in \S+shop-a\.yaml; nothing was sent\.$/m);
    expect(out).toContain(["Not sent (dry run), still dropped:", "  Shop A  A-MON27  289.00 (target 299.00)"].join("\n"));
    expect(out).not.toContain("Shop A  A-MON27  289.00 (target 299.00)\n\nSent");
    expect(out).toMatch(/^Sent: 1 watch alerted\.$/m);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped", "alerted"]);
    expect(hasMarker).toBe(false);
  });

  it("refuses without the marker before listing anything as dry run, when one shop is held back", async () => {
    const shopB = { ...dropped, shop: "shop-b", product: "B-TV55", target_price: 600, last_price: 549 };
    const { code, out, smtp } = await run(["send", "alerts", "--confirm"], [dropped, shopB], { shopsDir: shopsDirWithShopB() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
    expect(smtp.opened).toEqual([]);
  });

  it("changes no watch when the transport fails, and shows no credential in the error", async () => {
    const failure = new Error(
      `Invalid login for test-smtp-user: 535 rejected AHRlc3Qtc210cC11c2VyAHRlc3Qtc210cC1wYXNzd29yZA== ` +
        `(test-smtp-password) for ${BUYER.email}`,
    );
    const { code, out, hasMarker, smtp, watchlist } = await run(["send", "alerts", "--confirm"], [dropped, dropped2], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      smtp: fakeSmtp(failure),
    });
    expect(code).toBe(1);
    expect(smtp.messages).toHaveLength(1);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped", "dropped"]);
    expect(out).toMatch(/alert email not sent: Invalid login for \$PRICE_WATCH_SMTP_USER/);
    expect(out).toMatch(/no watch changed/i);
    for (const secret of ["test-smtp-user", "test-smtp-password", BUYER.email, "AHRlc3Qtc210cC11c2Vy"]) {
      expect(out).not.toContain(secret);
    }
    expect(hasMarker).toBe(false); // a failed send does not restore it (D-4)
  });

  it("redacts the recipient when the server echoes it in other capitals", async () => {
    const shouted = BUYER.email.toUpperCase();
    const failure = new Error(`Can't send mail - all recipients were rejected: 550 5.1.1 <${BUYER.email}>: Recipient address rejected`);
    const { code, out } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      vars: { ...SMTP_VARS, PRICE_WATCH_ALERT_TO: shouted },
      smtp: fakeSmtp(failure),
    });
    expect(code).toBe(1);
    expect(out).toContain("<$PRICE_WATCH_ALERT_TO>: Recipient address rejected");
    expect(out.toLowerCase()).not.toContain(BUYER.email);
  });

  it("refuses a confirmed send on a dropped watch without last_price, before using up the marker", async () => {
    const { last_price: _price, ...noPrice } = dropped;
    const { code, out, hasMarker, smtp } = await run(["send", "alerts", "--confirm"], [noPrice], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
    });
    expect(code).toBe(1);
    expect(out).toMatch(/watchlist\.json: the dropped watch shop-a A-MON27 has no last_price; nothing was sent\.$/);
    expect(hasMarker).toBe(true);
    expect(smtp.opened).toEqual([]);
  });

  it("changes no watch when the server answers but rejects the recipient", async () => {
    const rejecting = fakeSmtp("reject recipient");
    const { code, out, watchlist } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      smtp: rejecting,
    });
    expect(code).toBe(1);
    expect(out).toContain("alert email not sent: the SMTP server did not accept $PRICE_WATCH_ALERT_TO");
    expect(out).not.toContain(BUYER.email);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped"]);
  });

  it.each([
    [{ PRICE_WATCH_SMTP_HOST: undefined }, "PRICE_WATCH_SMTP_HOST is not set"],
    [{ PRICE_WATCH_ALERT_TO: "" }, "PRICE_WATCH_ALERT_TO is not set"],
    [{ PRICE_WATCH_SMTP_HOST: undefined, PRICE_WATCH_ALERT_TO: undefined }, "PRICE_WATCH_SMTP_HOST and PRICE_WATCH_ALERT_TO are not set"],
    [{ PRICE_WATCH_SMTP_PORT: "25x" }, "PRICE_WATCH_SMTP_PORT must be a port number from 1 to 65535"],
    [{ PRICE_WATCH_SMTP_PORT: "70000" }, "PRICE_WATCH_SMTP_PORT must be a port number from 1 to 65535"],
    [{ PRICE_WATCH_SMTP_PASS: undefined }, "PRICE_WATCH_SMTP_USER and PRICE_WATCH_SMTP_PASS must be set together"],
    [{ PRICE_WATCH_ALERT_TO: `Test Buyer <${BUYER.email}>` }, "PRICE_WATCH_ALERT_TO must be one bare address, such as name@example.org"],
    [{ PRICE_WATCH_ALERT_TO: `${BUYER.email}, other@example.invalid` }, "PRICE_WATCH_ALERT_TO must be one bare address, such as name@example.org"],
    [{ PRICE_WATCH_ALERT_FROM: `Alerts <alerts@example.invalid>` }, "PRICE_WATCH_ALERT_FROM must be one bare address, such as name@example.org"],
  ])("refuses a confirmed send with %j before using up the marker", async (change, reason) => {
    const { code, out, hasMarker, smtp, watchlist } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      vars: { ...SMTP_VARS, ...change },
    });
    expect(code).toBe(1);
    expect(out).toBe(`${reason}; nothing was sent.`);
    expect(hasMarker).toBe(true);
    expect(smtp.opened).toEqual([]);
    expect(watchlist().watches.map((w) => w.state)).toEqual(["dropped"]);
  });

  it("needs no SMTP settings when every dropped watch's shop is dry run", async () => {
    const { code, hasMarker, smtp } = await run(["send", "alerts", "--confirm"], [dropped], { marker: true, vars: {} });
    expect(code).toBe(0);
    expect(hasMarker).toBe(true);
    expect(smtp.opened).toEqual([]);
  });

  it("uses TLS from the start on port 465, a sender of its own, and no login when none is set", async () => {
    const { PRICE_WATCH_SMTP_USER: _user, PRICE_WATCH_SMTP_PASS: _pass, ...noLogin } = SMTP_VARS;
    const { code, smtp } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      vars: { ...noLogin, PRICE_WATCH_SMTP_PORT: "465", PRICE_WATCH_ALERT_FROM: "alerts@example.invalid" },
    });
    expect(code).toBe(0);
    expect(smtp.opened).toEqual([{ host: "smtp.example.invalid", port: 465, secure: true, requireTLS: false, ...TIMEOUTS }]);
    expect(smtp.messages.map((m) => [m.from, m.to])).toEqual([["alerts@example.invalid", BUYER.email]]);
  });

  it("uses port 587 when none is set", async () => {
    const { PRICE_WATCH_SMTP_PORT: _port, ...noPort } = SMTP_VARS;
    const { smtp } = await run(["send", "alerts", "--confirm"], [dropped], {
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      vars: noPort,
    });
    expect(smtp.opened.map((o) => o.port)).toEqual([587]);
  });
});

describe("report --json", () => {
  it("prints the report's lines as one JSON array, each with its shop", async () => {
    // Bought 2026-11-20 at shop A (window_days 14): claimable until 2026-12-04, within 3 days of today.
    const list = {
      watches: [{ ...watch, state: "stale", last_checked: "2026-11-30" }],
      purchases: [{ ...PURCHASE, date: "2026-11-20" }],
      claims: [DRAFTED],
    };
    const json = await run(["report", "--json"], [], { list });
    const text = await run(["report"], [], { list });
    expect(json.code).toBe(0);
    expect(json.out.split("\n")).toHaveLength(1);
    const entries = JSON.parse(json.out) as { shop: string | null; line: string }[];
    expect(entries).toEqual([
      { shop: null, line: "2026-12-03 report" },
      { shop: null, line: "Claims closing within 3 days:" },
      { shop: "shop-a", line: "  shop-a  A-MON27  order A-1000001  drafted 2026-12-02  claimable until 2026-12-04" },
      { shop: null, line: "Window closed, not sent:" },
      { shop: null, line: "  none" },
      { shop: null, line: "Stale watches:" },
      { shop: "shop-a", line: "  shop-a  A-MON27  last good check 2026-11-30" },
      { shop: null, line: "Purchases in their window without a claim: 0" },
    ]);
    expect(entries.map((entry) => entry.line).join("\n")).toBe(text.out);
  });

  it.each([["--jsno"], ["--json", "--verbose"], ["json"]])("refuses %s with the usage, and prints no report", async (...args) => {
    const { code, out } = await run(["report", ...args]);
    expect(code).toBe(2);
    expect(out).toMatch(/report takes only --json; refusing/);
    expect(out).toMatch(/usage: price-watch report \[--json\]/);
    expect(out).not.toMatch(/ report$/m);
  });
});

describe("check and unknown commands", () => {
  it("check says nothing is due on an empty watchlist, and reads no page", async () => {
    const { code, out } = await run(["check"]);
    expect(code).toBe(0);
    expect(out).toMatch(/nothing is due/);
  });

  it("check fails clearly on a watch for a shop without a shop file", async () => {
    const { code, out } = await run(["check"], [{ ...watch, shop: "shop-z" }]);
    expect(code).toBe(1);
    expect(out).toMatch(/shop-z/);
  });

  it("prints usage for an unknown command", async () => {
    const { code, out } = await run(["frobnicate"]);
    expect(code).toBe(2);
    expect(out).toMatch(/usage: price-watch/);
  });
});
