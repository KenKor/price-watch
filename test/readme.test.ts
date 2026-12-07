// The README's send examples, run as written through the CLI with fakes for SMTP and the browser.
// An agent's shell may not run `send` (the deny-outward-send hook), so these tests are how the documented
// output is checked. A fake can't send anything; each test also checks that nothing was sent.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUYER_VARS } from "./fixtures/buyer.ts";
import { shopsDir, testCli } from "./support/cli-env.ts";

const README = readFileSync("README.md", "utf8");

/** The command and output of the console block after `<!-- example: name -->` in the README. */
function readmeExample(name: string): { argv: string[]; lines: string[] } {
  const block = new RegExp(`<!-- example: ${name} -->\\n\`\`\`console\\n([\\s\\S]*?)\\n\`\`\``).exec(README);
  if (block === null) throw new Error(`README has no example "${name}"`);
  const [command, ...lines] = block[1]!.split("\n");
  const argv = command!.replace(/^\$ npx price-watch /, "").split(" ");
  return { argv, lines };
}

const dropped = (shop: string, product: string) => ({
  shop,
  product,
  target_price: 299,
  state: "dropped",
  added: "2026-12-01",
  last_price: 289,
  last_checked: "2026-12-16",
});

describe("README examples", () => {
  it("alerts-dry-run: a dry run at a released shop", async () => {
    const { argv, lines } = readmeExample("alerts-dry-run");
    const cli = testCli({ shopsDir: shopsDir({ "shop-b": { held: false, url: "http://localhost:8081/" } }), vars: BUYER_VARS });
    cli.writeList({ watches: [dropped("shop-b", "B-MON27")] });
    const { code, out } = await cli.run(argv, "2026-12-16");
    expect(code).toBe(0);
    expect(out.split("\n")).toEqual(lines);
    expect(cli.mails).toEqual([]);
  });

  it("claim-bought, claim-check, claim-dry-run: against the page npm run site serves", async () => {
    const cli = testCli({ vars: BUYER_VARS, today: "2026-12-10" });
    cli.page = readFileSync("sites/shop-a/index.html", "utf8");
    for (const name of ["claim-bought", "claim-check", "claim-dry-run"]) {
      const { argv, lines } = readmeExample(name);
      const { code, out } = await cli.run(argv);
      expect({ name, code }).toEqual({ name, code: 0 });
      expect(out.split("\n"), name).toEqual(lines);
    }
    expect(cli.submissions).toEqual([]);
    expect(cli.readList().claims).toEqual([{ shop: "shop-a", order_number: "A-1000001", state: "drafted", drafted: "2026-12-10" }]);
  });

  it("report: against the sample watchlist in test/fixtures on 2026-12-14", async () => {
    const { argv, lines } = readmeExample("report");
    const cli = testCli({ today: "2026-12-14" });
    cli.writeList(JSON.parse(readFileSync("test/fixtures/report-watchlist.json", "utf8")));
    const { code, out } = await cli.run(argv);
    expect(code).toBe(0);
    expect(out.split("\n")).toEqual(lines);
  });

  it("alerts-held: a confirmed send at held Shop A", async () => {
    const { argv, lines } = readmeExample("alerts-held");
    const cli = testCli({ vars: BUYER_VARS });
    cli.writeList({ watches: [dropped("shop-a", "A-MON27")] });
    const { code, out } = await cli.run(argv, "2026-12-16");
    expect(code).toBe(0);
    expect(out.split("\n")).toEqual(lines);
    expect(cli.mails).toEqual([]);
  });
});
