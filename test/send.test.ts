// The send guard: a dry run unless confirmed, and always a dry run at a held shop.
import { describe, expect, it } from "vitest";
import { sendMode } from "../src/send.ts";
import { testCli } from "./support/cli-env.ts";

describe("the send guard", () => {
  it("is a dry run without --confirm", () => {
    expect(sendMode({ confirm: false, held: false })).toBe("dry-run");
  });

  it("is a dry run at a held shop, even with --confirm", () => {
    expect(sendMode({ confirm: true, held: true })).toBe("dry-run");
  });

  it("is a confirmed send only with --confirm at a released shop", () => {
    expect(sendMode({ confirm: true, held: false })).toBe("confirmed");
  });
});

describe("send on the command line", () => {
  it.each([
    ["plain send", ["send"]],
    ["an unknown subcommand", ["send", "everything"]],
    ["send alerts with an extra argument", ["send", "alerts", "shop-a"]],
    ["send claim without an order number", ["send", "claim", "shop-a"]],
    ["send claim with an extra argument", ["send", "claim", "shop-a", "A-1000001", "now"]],
  ])("prints its usage for %s, sends nothing and exits non-zero", async (_name, argv) => {
    const cli = testCli();
    const { code, out } = await cli.run(argv);
    expect(code).toBe(2);
    expect(out).toMatch(/usage: price-watch send alerts/);
    expect(out).toMatch(/send claim <shop> <order-number>/);
    expect(out).toMatch(/nothing was sent/i);
    expect(cli.requests).toEqual([]);
  });

  it.each([
    [["send", "alerts", "--confrim"]],
    [["send", "claim", "shop-a", "A-1000001", "--confrim"]],
    [["send", "--confrim", "alerts"]],
  ])("names a mistyped flag and says nothing was sent: %j", async (argv) => {
    const cli = testCli();
    const { code, out } = await cli.run(argv);
    expect(code).not.toBe(0);
    expect(out).toContain("--confrim");
    expect(out).toMatch(/nothing was sent/i);
    expect(cli.requests).toEqual([]);
  });
});
