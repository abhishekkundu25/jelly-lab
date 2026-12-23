// Usage: node scripts/shot.mjs <url> <out.png> [--w 1280 --h 800] [--wait ms] [--eval "js"] [--steps file.mjs]
// Real GPU, headless Chrome. A steps file default-exports async (page, shot) => {}; shot(name) saves <out>-<name>.png.
import { chromium } from "./silent.mjs";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [url, out, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? fallback : rest[i + 1];
};
mkdirSync(dirname(resolve(out)), { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({
  viewport: { width: +opt("w", 1280), height: +opt("h", 800) },
  deviceScaleFactor: +opt("dpr", 1),
});
let failed = false;
page.on("console", (m) => {
  if (m.type() === "error") failed = true;
  console.log(`[${m.type()}] ${m.text()}`);
});
page.on("pageerror", (e) => {
  failed = true;
  console.log(`[pageerror] ${e.stack}`);
});
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(+opt("wait", 1500));
if (opt("eval")) console.log("eval:", JSON.stringify(await page.evaluate(opt("eval"))));
if (opt("steps")) {
  const { default: steps } = await import(pathToFileURL(resolve(opt("steps"))).href);
  await steps(page, (name) => page.screenshot({ path: out.replace(/\.png$/, `-${name}.png`) }));
}
await page.screenshot({ path: out });
await browser.close();
process.exit(failed ? 1 : 0);
