// A small MCP server for the Foundations course (block F5). One tool, get_price, that reads a
// shop's saved product page from sites/<shop>/index.html. Speaks MCP over stdio: one JSON-RPC
// message per line. No dependencies, so the course can show all of it.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const tool = {
  name: "get_price",
  description: "Price of a product on a shop's product page. format 'price' returns only the price; 'page' returns the whole page.",
  inputSchema: {
    type: "object",
    properties: {
      shop: { type: "string", description: "Shop name, e.g. shop-a" },
      product: { type: "string", description: "Product code (SKU), e.g. A-MON27" },
      format: { type: "string", enum: ["price", "page"], default: "price" },
    },
    required: ["shop", "product"],
  },
};

function getPrice({ shop, product, format = "price" }) {
  if (!/^[a-z0-9-]+$/.test(shop)) throw new Error(`unknown shop ${shop}`);
  const page = readFileSync(new URL(`../sites/${shop}/index.html`, import.meta.url), "utf8");
  if (!page.includes(`data-sku="${product}"`)) throw new Error(`${product} is not on ${shop}'s page`);
  if (format === "page") return page;
  const m = page.match(/id="price"[^>]*>([^<]+)</);
  if (!m) throw new Error(`no price element on ${shop}'s page`);
  return JSON.stringify({ shop, product, price: m[1].trim() });
}

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return; // a notification: nothing to answer
  if (method === "initialize") {
    send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: "price-watch-prices", version: "0.1.0" } } });
  } else if (method === "tools/list") {
    send({ id, result: { tools: [tool] } });
  } else if (method === "tools/call") {
    try {
      send({ id, result: { content: [{ type: "text", text: getPrice(params.arguments ?? {}) }] } });
    } catch (e) {
      send({ id, result: { content: [{ type: "text", text: String(e.message) }], isError: true } });
    }
  } else {
    send({ id, error: { code: -32601, message: `no method ${method}` } });
  }
});
