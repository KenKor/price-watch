// The SMTP mailer adapter, with nodemailer's JSON transport in place of a server: the message it builds
// matches what the fake-mailer tests expect, and the SMTP URL appears in no output.
import nodemailer from "nodemailer";
import { describe, expect, it } from "vitest";
import { type SmtpMessage, createSmtpMailer } from "../src/mail-smtp.ts";
import { BUYER, BUYER_VARS } from "./fixtures/buyer.ts";
import { shopsDir, testCli } from "./support/cli-env.ts";

const SMTP_URL = BUYER_VARS.PRICE_WATCH_SMTP_URL!;
const watch = {
  shop: "shop-a",
  product: "A-MON27",
  target_price: 299,
  state: "dropped",
  added: "2026-12-01",
  last_price: 289,
  last_checked: "2026-12-05",
};

function jsonTransport() {
  const urls: string[] = [];
  const sent: any[] = [];
  const make = (url: string) => {
    urls.push(url);
    const transport = nodemailer.createTransport({ jsonTransport: true });
    return {
      async sendMail(message: SmtpMessage) {
        const info = await transport.sendMail(message);
        sent.push(JSON.parse(info.message as unknown as string));
        return info;
      },
    };
  };
  return { make, urls, sent };
}

describe("the SMTP mailer", () => {
  it("sends from and to the buyer, with the alert as its body, through the SMTP URL", async () => {
    const transport = jsonTransport();
    const cli = testCli({ shopsDir: shopsDir({ "shop-a": { held: false } }), vars: BUYER_VARS, today: "2026-12-06" });
    cli.env.mailer = createSmtpMailer(transport.make);
    cli.writeList({ watches: [watch], purchases: [], claims: [] });

    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);

    expect(code).toBe(0);
    expect(transport.urls).toEqual([SMTP_URL]);
    expect(transport.sent).toHaveLength(1);
    const message = transport.sent[0];
    expect(message.from).toEqual({ address: BUYER.email, name: BUYER.full_name });
    expect(message.to).toEqual([{ address: BUYER.email, name: "" }]);
    expect(message.subject).toBe("price-watch: 1 product below your target price");
    expect(message.text).toContain("shop-a  A-MON27  289.00 EUR, target 299.00 EUR, read 2026-12-05  http://localhost:8080/");
    expect(cli.readList().watches[0].state).toBe("alerted");
    expect(out).not.toContain(SMTP_URL);
    expect(out).not.toContain("not-a-real-secret");
  });

  it("does not print the SMTP URL when the server cannot be reached", async () => {
    const failing = createSmtpMailer(() => ({
      sendMail: () => Promise.reject(Object.assign(new Error(`connect ECONNREFUSED ${SMTP_URL}`), { code: "ESOCKET" })),
    }));
    const cli = testCli({ shopsDir: shopsDir({ "shop-a": { held: false } }), vars: BUYER_VARS, today: "2026-12-06" });
    cli.env.mailer = failing;
    cli.writeList({ watches: [watch], purchases: [], claims: [] });

    const { code, out } = await cli.run(["send", "alerts", "--confirm"]);

    expect(code).toBe(1);
    expect(out).toContain("ESOCKET");
    expect(out).not.toContain(SMTP_URL);
    expect(out).not.toContain("not-a-real-secret");
    expect(cli.readList().watches[0].state).toBe("dropped");
  });
});
