// `npm run site`: serves the fictitious shop A on localhost:8080. Node 22.18+ strips the types.
// It serves its one page and nothing else; the claim form's receipt is shown by the page's own script.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const PORT = 8080;
const indexHtml = readFileSync(new URL("index.html", import.meta.url), "utf8");

const server = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (request.method === "GET" && (path === "/" || path === "/index.html")) {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(indexHtml);
  } else {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found\n");
  }
});

server.listen(PORT, "localhost", () => {
  console.log(`Shop A (fictitious) on http://localhost:${PORT}/`);
});
