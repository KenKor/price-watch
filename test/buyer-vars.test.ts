// The buyer's details and the SMTP settings come from the environment, are read only by a send, and are
// never written to the watchlist.
import { describe, expect, it } from "vitest";
import { readSendVars } from "../src/send.ts";
import { BUYER, BUYER_VARS } from "./fixtures/buyer.ts";
import { type TestCli, shopAPage, shopsDir, testCli } from "./support/cli-env.ts";

const BUY = ["bought", "shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001", "--date", "2026-12-01"];

/** Runs every non-send command on one watchlist: a purchase, a check that drafts a claim, due, report. */
async function runNonSendCommands(cli: TestCli) {
  const results = [];
  results.push(await cli.run(BUY, "2026-12-01"));
  cli.page = shopAPage("€ 309.00");
  results.push(await cli.run(["check"], "2026-12-02"));
  results.push(await cli.run(["due"], "2026-12-02"));
  results.push(await cli.run(["report"], "2026-12-14"));
  return results;
}

describe("buyer details and SMTP settings", () => {
  it("reads them from the environment variables", () => {
    expect(readSendVars(BUYER_VARS)).toEqual({
      buyerName: BUYER.full_name,
      buyerEmail: BUYER.email,
      smtpUrl: BUYER_VARS.PRICE_WATCH_SMTP_URL,
    });
  });

  it("treats a missing or empty variable as not set", () => {
    expect(readSendVars({ PRICE_WATCH_BUYER_NAME: "  " })).toEqual({});
  });

  it("are not needed by bought, check, due or report, which read no environment variable", async () => {
    const cli = testCli();
    const results = await runNonSendCommands(cli);
    expect(results.map((r) => r.code)).toEqual([0, 0, 0, 0]);
    expect(results[3]!.out).toContain("Closing soon:");
    expect(cli.readList().claims).toHaveLength(1);
    expect(cli.varsRead).toEqual([]);
  });

  it("never end up in a watchlist written by bought or check, or in report's output", async () => {
    const cli = testCli({ vars: BUYER_VARS });
    const results = await runNonSendCommands(cli);
    const text = cli.listText() + results.map((r) => r.out).join("\n");
    expect(text).not.toContain(BUYER.full_name);
    expect(text).not.toContain(BUYER.email);
    expect(text).not.toContain("smtp");
  });

  it("never end up in the watchlist after a claim has been sent", async () => {
    const cli = testCli({ vars: BUYER_VARS, shopsDir: shopsDir({ "shop-a": { held: false } }) });
    await runNonSendCommands(cli);
    const { code } = await cli.run(["send", "claim", "shop-a", "A-1000001", "--confirm"], "2026-12-03");
    expect(code).toBe(0);
    expect(cli.submissions[0]!.fields).toContainEqual({ name: "email", value: BUYER.email });
    const text = cli.listText();
    expect(cli.readList().claims[0]).toMatchObject({ state: "sent", reference: "SA-123456" });
    expect(text).not.toContain(BUYER.full_name);
    expect(text).not.toContain(BUYER.email);
    expect(text).not.toMatch(/@/);
  });
});
