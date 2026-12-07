// `send alerts`: the alerts-spec and send-guard scenarios through the CLI, with a fake mailer.
import { describe, expect, it } from "vitest";
import { BUYER, BUYER_VARS } from "./fixtures/buyer.ts";
import { shopsDir, testCli } from "./support/cli-env.ts";

const SMTP_URL = BUYER_VARS.PRICE_WATCH_SMTP_URL!;
const dropped = (shop: string, product: string) => ({
  shop,
  product,
  target_price: 299,
  state: "dropped",
  added: "2026-12-01",
  last_price: 289,
  last_checked: "2026-12-05",
});
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-12-01", paid_price: 329, order_number: "A-1000001" };

function cliWith(shops: Record<string, { held: boolean; url?: string }>, watches: unknown[], vars = BUYER_VARS) {
  const cli = testCli({ shopsDir: shopsDir(shops), vars, today: "2026-12-06" });
  cli.writeList({ watches, purchases: [purchase], claims: [] });
  return cli;
}
const states = (cli: ReturnType<typeof testCli>) => cli.readList().watches.map((w: { state: string }) => w.state);

describe("send alerts", () => {
  it("sends one email listing two dropped watches at released shops, and both become alerted", async () => {
    const cli = cliWith(
      { "shop-a": { held: false }, "shop-b": { held: false, url: "http://localhost:8081/" } },
      [dropped("shop-a", "A-MON27"), dropped("shop-b", "B-MON27")],
    );
    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
    expect(code).toBe(0);
    expect(cli.mails).toHaveLength(1);
    const { smtpUrl, message } = cli.mails[0]!;
    expect(smtpUrl).toBe(SMTP_URL);
    expect(message.to).toBe(BUYER.email);
    expect(message.from).toEqual({ name: BUYER.full_name, address: BUYER.email });
    expect(message.text).toContain("shop-a  A-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-05  http://localhost:8080/");
    expect(message.text).toContain("shop-b  B-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-05  http://localhost:8081/");
    expect(states(cli)).toEqual(["alerted", "alerted"]);
    expect(out).toContain(BUYER.email);
    expect(out).not.toContain(SMTP_URL);
  });

  it("says there are no alerts to send when no watch is dropped, and exits 0", async () => {
    const cli = cliWith({ "shop-a": { held: false } }, [{ ...dropped("shop-a", "A-MON27"), state: "alerted" }]);
    const before = cli.listText();
    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
    expect(code).toBe(0);
    expect(out).toMatch(/no alerts to send/i);
    expect(cli.mails).toEqual([]);
    expect(cli.listText()).toBe(before);
  });

  it("is a dry run without --confirm: shows recipient, subject and body, sends nothing, changes nothing", async () => {
    const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")]);
    const before = cli.listText();
    const { code, out } = await cli.run(["send", "alerts"]);
    expect(code).toBe(0);
    expect(out).toContain(`To: ${BUYER.email}`);
    expect(out).toContain("Subject: price-watch: 1 product below your target price");
    expect(out).toContain("shop-a  A-MON27  289.00 EUR, target 299.00 EUR");
    expect(out).toMatch(/dry run: nothing was sent/i);
    expect(out).not.toContain(SMTP_URL);
    expect(cli.mails).toEqual([]);
    expect(cli.listText()).toBe(before);
  });
});

describe("send alerts at held shops", () => {
  it("only held shops: shows the alert as a dry run, sends nothing, and the watches stay dropped", async () => {
    const cli = cliWith({ "shop-a": { held: true } }, [dropped("shop-a", "A-MON27"), dropped("shop-a", "A-MON28")]);
    const before = cli.listText();
    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
    expect(code).toBe(0);
    expect(out).toContain("shop-a  A-MON27  289.00 EUR, target 299.00 EUR");
    expect(out).toContain("shop-a  A-MON28");
    expect(out).toMatch(/dry run: shop-a is held/i);
    expect(out).toMatch(/nothing was sent/i);
    expect(cli.mails).toEqual([]);
    expect(cli.listText()).toBe(before);
  });

  it("held and released: the email lists only the released shop's watch; the held one stays dropped", async () => {
    const cli = cliWith(
      { "shop-a": { held: true }, "shop-b": { held: false, url: "http://localhost:8081/" } },
      [dropped("shop-a", "A-MON27"), dropped("shop-b", "B-MON27")],
    );
    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
    expect(code).toBe(0);
    expect(cli.mails).toHaveLength(1);
    expect(cli.mails[0]!.message.text).toContain("shop-b  B-MON27");
    expect(cli.mails[0]!.message.text).not.toContain("shop-a");
    expect(states(cli)).toEqual(["dropped", "alerted"]);
    expect(out).toMatch(/shop-a is held/);
  });
});

describe("what an alert carries", () => {
  it("mentions no order number or price paid for a watch with a purchase, in the email or the dry run", async () => {
    for (const confirm of [[], ["--confirm"]]) {
      const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")]);
      const { out } = await cli.run(["send", "alerts", ...confirm]);
      const seen = out + JSON.stringify(cli.mails.map((m) => [m.message.subject, m.message.text]));
      expect(seen).not.toContain("A-1000001");
      expect(seen).not.toContain("329");
    }
  });

  it("puts the buyer's address only in the recipient and sender, never in the subject or body", async () => {
    const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")]);
    await cli.run(["send", "alerts", "--confirm"]);
    const { message } = cli.mails[0]!;
    expect(message.subject + message.text).not.toContain(BUYER.email);
    expect(message.subject + message.text).not.toContain(BUYER.full_name);
  });
});

describe("a failed email changes nothing", () => {
  it("fails when the SMTP server cannot be reached, says the email was not sent, and the watches stay dropped", async () => {
    const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")]);
    cli.mailError = Object.assign(new Error(`connect ECONNREFUSED to ${SMTP_URL}`), { code: "ECONNREFUSED" });
    const before = cli.listText();
    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
    expect(code).toBe(1);
    expect(out).toMatch(/email was not sent/i);
    expect(out).toContain("ECONNREFUSED");
    expect(out).not.toContain(SMTP_URL);
    expect(out).not.toContain("not-a-real-secret");
    expect(cli.listText()).toBe(before);
  });

  it.each(["PRICE_WATCH_SMTP_URL", "PRICE_WATCH_BUYER_EMAIL"])(
    "fails before sending when %s is missing, and the watches stay dropped",
    async (missing) => {
      const vars = { ...BUYER_VARS };
      delete vars[missing];
      const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")], vars);
      const before = cli.listText();
      const { code, out } = await cli.run(["send", "alerts", "--confirm"]);
      expect(code).toBe(1);
      expect(out).toMatch(/email was not sent/i);
      expect(out).toContain(missing);
      expect(cli.mails).toEqual([]);
      expect(cli.listText()).toBe(before);
    },
  );

  it("shows a dry run without buyer details, with the recipient as not set", async () => {
    const cli = cliWith({ "shop-a": { held: false } }, [dropped("shop-a", "A-MON27")], {});
    const { code, out } = await cli.run(["send", "alerts"]);
    expect(code).toBe(0);
    expect(out).toMatch(/To: \(not set: PRICE_WATCH_BUYER_EMAIL\)/);
  });
});
