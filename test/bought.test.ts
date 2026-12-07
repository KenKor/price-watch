// `price-watch bought`: the purchases-spec scenarios through the CLI.
import { describe, expect, it } from "vitest";
import { testCli } from "./support/cli-env.ts";

const BUY = ["bought", "shop-a", "A-MON27", "--paid", "329.00", "--order", "A-1000001"];
const purchase = { shop: "shop-a", product: "A-MON27", date: "2026-12-01", paid_price: 329, order_number: "A-1000001" };
const watch = { shop: "shop-a", product: "A-MON27", target_price: 299, state: "watching", added: "2026-11-20" };

describe("bought records a purchase", () => {
  it("records a purchase dated today, and creates a watch with the price paid as target", async () => {
    const cli = testCli({ today: "2026-12-01" });
    const { code, out } = await cli.run(BUY);
    expect(code).toBe(0);
    expect(cli.readList()).toEqual({
      watches: [{ shop: "shop-a", product: "A-MON27", target_price: 329, state: "watching", added: "2026-12-01" }],
      purchases: [purchase],
      claims: [],
    });
    expect(out).toContain("A-1000001");
    expect(out).toContain("2026-12-15");
    expect(out).not.toMatch(/warning/i);
  });

  it("takes the target from --target when it creates the watch", async () => {
    const cli = testCli({ today: "2026-12-01" });
    expect((await cli.run([...BUY, "--target", "299"])).code).toBe(0);
    expect(cli.readList().watches[0].target_price).toBe(299);
  });

  it("takes the date from --date", async () => {
    const cli = testCli({ today: "2026-12-03" });
    expect((await cli.run([...BUY, "--date", "2026-12-01"])).code).toBe(0);
    expect(cli.readList().purchases).toEqual([purchase]);
  });

  it("records a purchase past its window, warning that its window closed", async () => {
    const cli = testCli({ today: "2026-12-20" });
    const { code, out } = await cli.run([...BUY, "--date", "2026-12-01"]);
    expect(code).toBe(0);
    expect(cli.readList().purchases).toEqual([purchase]);
    expect(out).toMatch(/warning.*claim window.*closed on 2026-12-15/i);
  });
});

describe("bought and an existing watch", () => {
  it("records only the purchase when the product has a watch", async () => {
    const cli = testCli({ today: "2026-12-01" });
    cli.writeList({ watches: [watch], purchases: [], claims: [] });
    expect((await cli.run(BUY)).code).toBe(0);
    expect(cli.readList()).toEqual({ watches: [watch], purchases: [purchase], claims: [] });
  });

  it("refuses --target with an existing watch, says where to change it, and records nothing", async () => {
    const cli = testCli({ today: "2026-12-01" });
    cli.writeList({ watches: [watch], purchases: [], claims: [] });
    const before = cli.listText();
    const { code, out } = await cli.run([...BUY, "--target", "279"]);
    expect(code).toBe(1);
    expect(out).toMatch(/target is 299\.00/);
    expect(out).toContain("watchlist");
    expect(cli.listText()).toBe(before);
  });

  it("moves a gone watch back to watching", async () => {
    const cli = testCli({ today: "2026-12-01" });
    cli.writeList({ watches: [{ ...watch, state: "gone" }], purchases: [], claims: [] });
    expect((await cli.run(BUY)).code).toBe(0);
    expect(cli.readList().watches).toEqual([watch]);
    expect(cli.readList().purchases).toEqual([purchase]);
  });
});

describe("bought refuses bad input and changes nothing", () => {
  const existing = { watches: [watch], purchases: [purchase], claims: [] };

  it.each([
    ["a shop without a shop file", ["bought", "shop-z", "A-MON27", "--paid", "329", "--order", "A-2"], /shop-z/],
    ["an empty product", ["bought", "shop-a", "", "--paid", "329", "--order", "A-2"], /product/],
    ["a product name with a quote", ["bought", "shop-a", 'A-MON27"]', "--paid", "329", "--order", "A-2"], /product/],
    ["a price paid of zero", ["bought", "shop-a", "A-MON27", "--paid", "0", "--order", "A-2"], /--paid/],
    ["a price paid that is not a price", ["bought", "shop-a", "A-MON27", "--paid", "€329", "--order", "A-2"], /--paid/],
    ["a price paid with three decimals", ["bought", "shop-a", "A-MON27", "--paid", "329.001", "--order", "A-2"], /--paid/],
    ["a target that is not a price", ["bought", "shop-a", "A-MON28", "--paid", "329", "--order", "A-2", "--target", "cheap"], /--target/],
    ["a missing --paid", ["bought", "shop-a", "A-MON27", "--order", "A-2"], /--paid/],
    ["a missing --order", ["bought", "shop-a", "A-MON27", "--paid", "329"], /--order/],
    ["an empty --order", ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", ""], /--order/],
    ["a date that is not a calendar date", ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", "A-2", "--date", "2026-11-31"], /2026-11-31/],
    ["a future date", ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", "A-2", "--date", "2026-12-04"], /2026-12-04/],
    ["a mistyped flag", ["bought", "shop-a", "A-MON27", "--paid", "329", "--order", "A-2", "--taget", "299"], /--taget/],
    ["a missing product", ["bought", "shop-a", "--paid", "329", "--order", "A-2"], /usage/],
    ["a second product on the same order", ["bought", "shop-a", "A-MON28", "--paid", "99", "--order", "A-1000001"], /A-1000001/],
  ])("refuses %s", async (_name, argv, message) => {
    const cli = testCli({ today: "2026-12-03" });
    cli.writeList(existing);
    const before = cli.listText();
    const { code, out } = await cli.run(argv);
    expect(code).not.toBe(0);
    expect(out).toMatch(message);
    expect(cli.listText()).toBe(before);
  });

  it("names the date when it is in the future", async () => {
    const cli = testCli({ today: "2026-12-01" });
    const { code, out } = await cli.run([...BUY, "--date", "2026-12-02"]);
    expect(code).toBe(1);
    expect(out).toContain("2026-12-02");
    expect(() => cli.listText()).toThrow(/ENOENT/);
  });
});
