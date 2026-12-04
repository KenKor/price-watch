// `send claim <shop> <order-number>` end to end, up to the dry run: find the claim, check the price
// again on the recorded page (served through the injected fetch), fill the form, and print it. The
// buyer's name and email stay placeholders; the made-up buyer in test/fixtures/ must never appear.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliEnv, main } from "../src/cli.ts";
import { MARKER } from "../src/send.ts";
import type { Claim, Watchlist } from "../src/watchlist.ts";
import {
  type Answer,
  DRAFTED,
  PAGE,
  PRICE_329,
  PURCHASE,
  WATCH,
  answering,
  edit,
  hasMarker,
  noSmtp,
  pageAt,
  shopsDirWith,
  shopsDirWithKillSwitchOff,
  tempDir,
  writeMarker,
} from "./helpers.ts";

const BUYER = JSON.parse(readFileSync("test/fixtures/buyer.json", "utf8")) as { full_name: string; email: string };

// Every case is on the PRD's worked example (test/helpers.ts): claimable until 2026-12-09, drafted 2026-12-02.
const drafted = DRAFTED;

interface SendOptions {
  claims?: Claim[];
  confirm?: boolean;
  marker?: boolean;
  shopsDir?: string;
}

/** Runs `send claim shop-a A-1000001` on `today` against a fetch that gives every request `answer`. */
async function sendClaim(today: string, answer: Answer, options: SendOptions = {}) {
  const dir = tempDir("pw-claim-");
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
    vars: {},
    smtp: noSmtp,
  };
  const argv = ["send", "claim", "shop-a", "A-1000001", ...(options.confirm === true ? ["--confirm"] : [])];
  const code = await main(argv, env);
  return {
    code,
    out: lines.join("\n"),
    requests,
    hasMarker: hasMarker(dir),
    watchlistUnchanged: readFileSync(watchlistPath, "utf8") === before,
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
