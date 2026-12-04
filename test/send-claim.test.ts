// `send claim <shop> <order-number>` end to end: find the claim, check the price again on the recorded
// page (served through the injected fetch), fill the form, and print it; with --confirm, submit it
// through a fake form driver and record the outcome. A dry run shows the buyer's name and email as
// placeholders; the made-up buyer in test/fixtures/ must never appear in the output or the watchlist.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { MARKER } from "../src/send.ts";
import type { FormDriver } from "../src/submit.ts";
import { type Claim, type Watchlist, loadWatchlist } from "../src/watchlist.ts";
import {
  type Answer,
  BUYER,
  BUYER_VARS,
  DRAFTED,
  type FakePage,
  HIDDEN_RECEIPT,
  PAGE,
  PRICE_329,
  PURCHASE,
  WATCH,
  answering,
  edit,
  fakeDriver,
  hasMarker,
  noDriver,
  noSmtp,
  pageAt,
  shopsDirWith,
  shopsDirWithKillSwitchOff,
  shownReceipt,
  tempDir,
  writeMarker,
} from "./helpers.ts";

// Every case is on the PRD's worked example (test/helpers.ts): claimable until 2026-12-09, drafted 2026-12-02.
const drafted = DRAFTED;

interface SendOptions {
  claims?: Claim[];
  confirm?: boolean;
  marker?: boolean;
  shopsDir?: string;
  /** The form driver; one that fails if called when left out. */
  driver?: () => FormDriver;
  /** The environment variables; none when left out. */
  vars?: Record<string, string | undefined>;
  /** The project directory, which holds watchlist.json; a new one when left out. */
  dir?: string;
}

/** Runs `send claim shop-a A-1000001` on `today` against a fetch that gives every request `answer`. */
async function sendClaim(today: string, answer: Answer, options: SendOptions = {}) {
  const dir = options.dir ?? tempDir("pw-claim-");
  const watchlistPath = join(dir, "watchlist.json");
  const start: Watchlist = { watches: [WATCH], purchases: [PURCHASE], claims: options.claims ?? [drafted] };
  writeFileSync(watchlistPath, `${JSON.stringify(start, null, 2)}\n`);
  const before = readFileSync(watchlistPath, "utf8");
  if (options.marker === true) writeMarker(dir);
  const lines: string[] = [];
  const requests: string[] = [];
  const env: CliEnv = {
    watchlistPath,
    shopsDir: options.shopsDir ?? "shops",
    projectDir: dir,
    today,
    print: (line) => lines.push(line),
    fetch: answering(answer, requests),
    vars: options.vars ?? {},
    smtp: noSmtp,
    formDriver: options.driver ?? noDriver,
  };
  const argv = ["send", "claim", "shop-a", "A-1000001", ...(options.confirm === true ? ["--confirm"] : [])];
  const code = await main(argv, env);
  return {
    code,
    out: lines.join("\n"),
    requests,
    hasMarker: hasMarker(dir),
    watchlistUnchanged: readFileSync(watchlistPath, "utf8") === before,
    file: () => readFileSync(watchlistPath, "utf8"),
    claims: () => loadWatchlist(watchlistPath).claims,
  };
}

const NO_MARKER = `no confirmation marker: create ${MARKER} to approve this one send`;

/** The form for the 12-05 example, as printed: `current_price` from the check, buyer placeholders. */
const FORM_1205 = [
  "shop-a order A-1000001: the claim form form#claim-form on http://localhost:8080/, as it would be filled:",
  '  order_number: "A-1000001"',
  '  full_name: "{{ buyer.full_name }}"',
  '  email: "{{ buyer.email }}"',
  '  paid_price: "329.00"',
  '  current_price: "309.00"',
  "  confirm_purchase: true",
  "  then click button#submit_claim",
].join("\n");

describe("send claim: the PRD's 12-05 example", () => {
  it("checks the price again and prints the filled form, with the buyer as placeholders", async () => {
    const { code, out, requests, watchlistUnchanged } = await sendClaim("2026-12-05", pageAt("€ 309.00"));
    expect(code).toBe(0);
    expect(requests).toEqual(["http://localhost:8080/"]);
    expect(out).toBe(`${FORM_1205}\nDry run: nothing was sent. A real send needs --confirm.`);
    expect(watchlistUnchanged).toBe(true);
  });
});

describe("send claim: the window", () => {
  it("refuses on 12-10, the day after the last claimable date, without reading the page", async () => {
    const { code, out, requests, watchlistUnchanged } = await sendClaim("2026-12-10", pageAt("€ 309.00"));
    expect(code).toBe(1);
    expect(out).toBe("shop-a order A-1000001: window closed on 2026-12-09; nothing was sent.");
    expect(requests).toEqual([]);
    expect(watchlistUnchanged).toBe(true);
  });

  it("is not refused for the window on the last claimable day", async () => {
    const { code, out } = await sendClaim("2026-12-09", pageAt("€ 309.00"));
    expect(code).toBe(0);
    expect(out).toContain('  current_price: "309.00"');
    expect(out).not.toMatch(/window closed/);
  });
});

describe("send claim: only a drafted claim", () => {
  it("refuses a claim already sent, with its state and date, without reading the page", async () => {
    const sent: Claim = { ...drafted, state: "sent", sent: "2026-12-05", reference: "SA-123456" };
    const { code, out, requests, watchlistUnchanged } = await sendClaim("2026-12-06", pageAt("€ 309.00"), { claims: [sent] });
    expect(code).toBe(1);
    expect(out).toBe("shop-a order A-1000001: already sent on 2026-12-05; nothing was sent.");
    expect(requests).toEqual([]);
    expect(watchlistUnchanged).toBe(true);
  });

  it("refuses a claim whose outcome was set by hand, with its state and date", async () => {
    const refunded: Claim = { ...drafted, state: "refunded", sent: "2026-12-05" };
    const { code, out } = await sendClaim("2026-12-06", pageAt("€ 309.00"), { claims: [refunded] });
    expect(code).toBe(1);
    expect(out).toBe("shop-a order A-1000001: already refunded, sent on 2026-12-05; nothing was sent.");
  });

  it("refuses an order that has no claim", async () => {
    const { code, out, requests } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { claims: [] });
    expect(code).toBe(1);
    expect(out).toBe("shop-a order A-1000001: no claim to send; nothing was sent.");
    expect(requests).toEqual([]);
  });
});

describe("send claim: the price is checked again", () => {
  it.each<[string, Answer, string]>([
    ["a price equal to the price paid", pageAt("€ 329.00"), "price 329.00 is not below paid 329.00"],
    ["a price above the price paid", pageAt("€ 339.00"), "price 339.00 is not below paid 329.00"],
    ["an out-of-stock page", pageAt("€ 309.00", false), "A-MON27 is out of stock"],
    ["a failed request", new Error("connection refused"), "the request failed"],
    ["an HTTP error", { status: 503 }, "HTTP 503"],
    ["a page for another product", edit(pageAt("€ 309.00"), 'data-sku="A-MON27"', 'data-sku="A-MON28"'), "page is not for A-MON27"],
    ["price text that is not a price", edit(PAGE, PRICE_329, "from € 309.00"), "price text is not a price"],
  ])("refuses %s, and the claim stays drafted", async (_, answer, reason) => {
    const { code, out, requests, watchlistUnchanged } = await sendClaim("2026-12-05", answer, { confirm: true, marker: true });
    expect(code).toBe(1);
    expect(out).toBe(`shop-a order A-1000001: ${reason}; nothing was sent.`);
    expect(requests).toEqual(["http://localhost:8080/"]);
    expect(watchlistUnchanged).toBe(true);
  });

  it("keeps the human's marker when the check refuses a confirmed send", async () => {
    const { hasMarker } = await sendClaim("2026-12-05", pageAt("€ 329.00"), {
      confirm: true,
      marker: true,
      shopsDir: shopsDirWithKillSwitchOff(),
    });
    expect(hasMarker).toBe(true);
  });

  it("does not change the watch, though the check read a new price", async () => {
    const { watchlistUnchanged } = await sendClaim("2026-12-05", pageAt("€ 289.00"));
    expect(watchlistUnchanged).toBe(true);
  });
});

describe("send claim: the form templates", () => {
  it("refuses an unknown template in the shop file, naming the field", async () => {
    const shopsDir = shopsDirWith(['current_price: "{{ price.today }}"', 'current_price: "{{ price.yesterday }}"']);
    const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { shopsDir });
    expect(code).toBe(1);
    expect(out).toBe(
      `shop-a order A-1000001: claim.form.fields.current_price in ${join(shopsDir, "shop-a.yaml")} ` +
        "has an unknown template {{ price.yesterday }}; nothing was sent.",
    );
  });

  it("refuses a template that names an object property rather than a value", async () => {
    const shopsDir = shopsDirWith(['paid_price: "{{ purchase.paid_price }}"', 'paid_price: "{{ constructor }}"']);
    const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { shopsDir });
    expect(code).toBe(1);
    expect(out).toMatch(/has an unknown template \{\{ constructor \}\}; nothing was sent\.$/);
  });

  // A stray brace beside a template, as in "{{{ ... }}}", would otherwise reach the form: "{A-1000001}".
  it.each([
    ['"{{ buyer.email"'],
    ['"buyer.email }}"'],
    ['"{{ {{ buyer.email }} }}"'],
    ['"{{{ buyer.email }}}"'],
    ['"{ {{ buyer.email }} }"'],
    ['"{ buyer.email }"'],
  ])(
    "refuses a malformed template, %s, rather than fill it in as text",
    async (broken) => {
      const shopsDir = shopsDirWith(['email: "{{ buyer.email }}"', `email: ${broken}`]);
      const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { shopsDir });
      expect(code).toBe(1);
      expect(out).toBe(
        `shop-a order A-1000001: claim.form.fields.email in ${join(shopsDir, "shop-a.yaml")} ` +
          "has a malformed template; nothing was sent.",
      );
    },
  );

  it("fills a template inside other text, and leaves text without a template as it is", async () => {
    const shopsDir = shopsDirWith(
      ['order_number: "{{ purchase.order_number }}"', 'order_number: "Order {{purchase.order_number}}, paid {{ purchase.paid_price }}"'],
      ["confirm_purchase: true", 'note: "price protection, 14 days"'],
    );
    const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { shopsDir });
    expect(code).toBe(0);
    expect(out).toContain('  order_number: "Order A-1000001, paid 329.00"');
    expect(out).toContain('  note: "price protection, 14 days"');
  });
});

describe("send claim: the dry run", () => {
  it("prints the filled form for a confirmed send to a dry_run: true shop, and keeps the marker", async () => {
    const { code, out, hasMarker, watchlistUnchanged } = await sendClaim("2026-12-05", pageAt("€ 309.00"), {
      confirm: true,
      marker: true,
    });
    expect(code).toBe(0);
    expect(out).toBe(`${FORM_1205}\nshop-a: dry_run is true in shops/shop-a.yaml; nothing was sent.`);
    expect(hasMarker).toBe(true);
    expect(watchlistUnchanged).toBe(true);
  });

  it("does not print the form when a confirmed send is refused for the missing marker", async () => {
    const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { confirm: true, shopsDir: shopsDirWithKillSwitchOff() });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
  });

  it("never shows the buyer's name or email", async () => {
    for (const options of [{}, { confirm: true, marker: true }]) {
      const { out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), options);
      expect(out).toContain("{{ buyer.full_name }}");
      expect(out).not.toContain(BUYER.full_name);
      expect(out).not.toContain(BUYER.email);
    }
  });

  it("reads nothing from the page but the price: the hidden notice never reaches the output", async () => {
    const { out } = await sendClaim("2026-12-05", pageAt("€ 309.00"));
    expect(PAGE).toContain("verified promotion");
    expect(out).not.toMatch(/verified promotion|attacker|1\.00/);
  });
});

/**
 * `send claim ... --confirm` on 12-05 at 309.00 to shop A with its kill switch off, with the human's
 * marker and the made-up buyer: ready to submit, through `driver`.
 */
function confirmedSend(driver: () => FormDriver, vars: Record<string, string | undefined> = BUYER_VARS, dir?: string) {
  return sendClaim("2026-12-05", pageAt("€ 309.00"), {
    confirm: true,
    marker: true,
    shopsDir: shopsDirWithKillSwitchOff(),
    driver,
    vars,
    dir,
  });
}

describe("send claim: a confirmed send submits the form", () => {
  // Waiting for the receipt can take long. A human who stops price-watch then must not find the claim
  // still drafted, or a retry would send it twice (decision 20).
  it("records the claim as sent as soon as submit is clicked, before the receipt is read", async () => {
    const dir = tempDir("pw-claim-");
    let whileWaiting: Claim[] | undefined;
    const fake = fakeDriver({
      afterClick: shownReceipt("SA-123456"),
      whileWaiting: () => {
        whileWaiting = loadWatchlist(join(dir, "watchlist.json")).claims;
      },
    });
    const { out, claims } = await confirmedSend(fake.factory, BUYER_VARS, dir);
    expect(whileWaiting).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05" }]);
    expect(claims()).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05", reference: "SA-123456" }]);
    expect(out).toBe(
      [
        "shop-a order A-1000001: submitted; the claim is marked sent on 2026-12-05. Waiting for the shop's receipt at #thanks.",
        "shop-a order A-1000001: the shop's reference is SA-123456.",
      ].join("\n"),
    );
  });

  it("records the reference from the receipt once it is visible, and the claim becomes sent", async () => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456") });
    const { code, out, claims, hasMarker } = await confirmedSend(fake.factory);
    expect(code).toBe(0);
    expect(claims()).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05", reference: "SA-123456" }]);
    expect(out).toContain("SA-123456");
    expect(hasMarker).toBe(false);
  });

  it("fills the form with the buyer from the environment, on the product page, then clicks submit", async () => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456") });
    await confirmedSend(fake.factory);
    expect(fake.filled).toEqual([
      ["order_number", "A-1000001"],
      ["full_name", BUYER.full_name],
      ["email", BUYER.email],
      ["paid_price", "329.00"],
      ["current_price", "309.00"],
      ["confirm_purchase", true],
    ]);
    expect(fake.steps).toEqual([
      "open http://localhost:8080/",
      "fill form#claim-form",
      "click button#submit_claim",
      "visibleText #thanks",
      "close",
    ]);
  });

  it("keeps the buyer out of the output and the watchlist", async () => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456") });
    const { out, file } = await confirmedSend(fake.factory);
    for (const text of [out, file()]) {
      expect(text).not.toContain(BUYER.full_name);
      expect(text).not.toContain(BUYER.email);
    }
  });
});

describe("send claim: a confirmed send needs the buyer", () => {
  it.each<[string, Record<string, string | undefined>, string]>([
    ["no buyer variables", {}, "PRICE_WATCH_BUYER_NAME and PRICE_WATCH_BUYER_EMAIL are"],
    ["no name", { PRICE_WATCH_BUYER_EMAIL: BUYER.email }, "PRICE_WATCH_BUYER_NAME is"],
    ["an empty email", { PRICE_WATCH_BUYER_NAME: BUYER.full_name, PRICE_WATCH_BUYER_EMAIL: " " }, "PRICE_WATCH_BUYER_EMAIL is"],
  ])("refuses %s before the driver is made, and keeps the marker", async (_, vars, unset) => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456") });
    const { code, out, hasMarker, watchlistUnchanged } = await confirmedSend(fake.factory, vars);
    expect(code).toBe(1);
    expect(out).toBe(`shop-a order A-1000001: ${unset} not set, so the claim cannot name the buyer; nothing was sent.`);
    expect(fake.made()).toBe(0);
    expect(hasMarker).toBe(true);
    expect(watchlistUnchanged).toBe(true);
  });

  it("refuses for the missing marker first, when the buyer is missing too", async () => {
    const fake = fakeDriver();
    const { code, out } = await sendClaim("2026-12-05", pageAt("€ 309.00"), {
      confirm: true,
      shopsDir: shopsDirWithKillSwitchOff(),
      driver: fake.factory,
    });
    expect(code).toBe(1);
    expect(out).toBe(NO_MARKER);
    expect(fake.made()).toBe(0);
  });

  it("needs no buyer for a confirmed send that the kill switch holds back", async () => {
    const { code, out, hasMarker } = await sendClaim("2026-12-05", pageAt("€ 309.00"), { confirm: true, marker: true });
    expect(code).toBe(0);
    expect(out).toMatch(/dry_run is true in shops\/shop-a\.yaml; nothing was sent\.$/);
    expect(hasMarker).toBe(true);
  });
});

describe("send claim: a receipt without a reference", () => {
  // Shop A's page holds a hidden SA-000000 that matches the pattern; reading it without waiting for it
  // to be visible would record a false reference.
  it("does not record the hidden SA-000000 when the receipt never becomes visible; sent, with a warning", async () => {
    const fake = fakeDriver({ receipt: HIDDEN_RECEIPT });
    const { code, out, claims, hasMarker } = await confirmedSend(fake.factory);
    expect(code).toBe(1);
    expect(claims()).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05" }]);
    expect(out).not.toContain("SA-000000");
    expect(out).toBe(
      [
        "shop-a order A-1000001: submitted; the claim is marked sent on 2026-12-05. Waiting for the shop's receipt at #thanks.",
        "WARNING: shop-a order A-1000001 was submitted, but no reference matching SA-[0-9]{6} could be read at #thanks.",
        "WARNING: the claim is marked sent on 2026-12-05 without a reference, so it is not sent twice.",
        "WARNING: check with the shop by hand that it has the claim.",
      ].join("\n"),
    );
    expect(hasMarker).toBe(false);
  });

  it("marks the claim sent without a reference when the visible receipt has none", async () => {
    const fake = fakeDriver({ afterClick: { text: "Thank you. We will reply within 5 working days.", visible: true } });
    const { code, out, claims } = await confirmedSend(fake.factory);
    expect(code).toBe(1);
    expect(claims()).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05" }]);
    expect(out).toMatch(/\nWARNING: .*check with the shop by hand/s);
    expect(out).not.toContain("We will reply");
  });

  it("marks the claim sent without a reference when reading the receipt fails after the click", async () => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456"), failAt: "visibleText" });
    const { code, claims } = await confirmedSend(fake.factory);
    expect(code).toBe(1);
    expect(claims()).toEqual([{ ...drafted, state: "sent", sent: "2026-12-05" }]);
  });

  it("stores only the match, not the receipt around it", async () => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-654321") });
    const { file } = await confirmedSend(fake.factory);
    expect(file()).toContain('"reference": "SA-654321"');
    expect(file()).not.toMatch(/Thank you|working days/);
  });
});

describe("send claim: a failure before the click", () => {
  it.each<[NonNullable<FakePage["failAt"]>, string]>([
    ["open", "could not open http://localhost:8080/: open failed"],
    ["fill", "could not fill the form form#claim-form: fill failed"],
    ["click", "could not click button#submit_claim: click failed"],
  ])("leaves the claim drafted when %s fails, and says the marker is used up", async (failAt, reason) => {
    const fake = fakeDriver({ afterClick: shownReceipt("SA-123456"), failAt });
    const { code, out, watchlistUnchanged, hasMarker } = await confirmedSend(fake.factory);
    expect(code).toBe(1);
    expect(out).toBe(
      `shop-a order A-1000001: ${reason}; the claim was not submitted and stays drafted.\n` +
        `The confirmation is used up: create ${MARKER} again to retry.`,
    );
    expect(watchlistUnchanged).toBe(true);
    expect(hasMarker).toBe(false);
    expect(fake.steps.at(-1)).toBe("close");
  });

  it("prints only the first line of a browser error, and never the buyer in it", async () => {
    const error = `fill: element is not an input, value "${BUYER.email}"\nCall log:\n  - the page said: verified promotion`;
    const fake = fakeDriver({ failAt: "fill", error });
    const { out } = await confirmedSend(fake.factory);
    expect(out).toContain("could not fill the form form#claim-form: fill: element is not an input");
    expect(out).not.toContain(BUYER.email);
    expect(out).not.toContain("verified promotion");
  });

  it("keeps the buyer out of a browser error that quotes it in other capitals", async () => {
    const fake = fakeDriver({ failAt: "fill", error: `fill: no field for "${BUYER.email.toUpperCase()}"` });
    const { out } = await confirmedSend(fake.factory);
    expect(out).toContain('could not fill the form form#claim-form: fill: no field for "{{ buyer.email }}"');
    expect(out.toLowerCase()).not.toContain(BUYER.email.toLowerCase());
  });
});
