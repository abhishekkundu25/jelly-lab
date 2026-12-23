// Usage: node scripts/loading.mjs
// Draws the pictures of the loading screen again and writes them into index.html, with the places of all that moves.
// Run it when the first jelly, the table, the light or the camera at the start have changed, and look at the result.
import { chromium } from "./silent.mjs";
import { createServer } from "vite";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../index.html", import.meta.url);
const server = await createServer({ server: { port: 5199 }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });

async function take(query, name) {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error.stack));
  await page.goto(`${server.resolvedUrls.local[0]}dev/loading.html${query}`);
  await page.waitForFunction((name) => name in window, name);
  return page.evaluate((name) => window[name](), name);
}
const { images, frame, lit, parts } = await take("", "pictures");
const table = await take("?table", "table");
await browser.close();
await server.close();

const all = Object.entries({ ...table.images, ...images });
for (const [name, url] of all) console.log(name, `${((0.75 * url.length) / 1000).toFixed(1)} kB`);
const style = `#loading{${all.map(([name, url]) => `--${name}:url(${url})`).join(";")}}`;
const page = readFileSync(FILE, "utf8")
  .replace(/(<style>\/\* The pictures, from scripts\/loading\.mjs\. \*\/).*?(<\/style>)/s, (_, start, end) => `${start}${style}${end}`)
  .replace(/(const SHAPE = ).*?;\n/s, (_, start) => `${start}${JSON.stringify({ table: table.frame, frame, lit, parts })};\n`);
writeFileSync(FILE, page);
