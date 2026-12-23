// Usage: node scripts/press.mjs [url]
// Presses the bear while the loading screen turns into the game, at the first picture, when it is full and while it
// fades, and drags. Fails if the jelly does not come along. Needs a page with `lab` on window, as `npm run dev` has it.
import { chromium, webkit } from "./silent.mjs";

const url = process.argv[2] ?? "http://localhost:5173/";
const moments = {
  "at the first picture": () => window.lab && window.loading?.rises === 1,
  "when it is full": () => window.lab && window.loading?.full() === 1,
  "while it fades": () => window.lab && +getComputedStyle(document.querySelector("#loading")).opacity < 0.8,
};
let failed = false;
for (const [name, browser] of [
  ["Chrome", await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] })],
  ["WebKit", await webkit.launch()],
]) {
  for (const [moment, comes] of Object.entries(moments)) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      let loading;
      Object.defineProperty(window, "loading", {
        configurable: true,
        get: () => loading,
        set(value) {
          loading = value;
          const { rise } = value;
          value.rise = (goal, time) => rise((value.rises = goal), time);
        },
      });
      addEventListener("pointerdown", () => (window.early = document.querySelector("#loading") !== null), true);
    });
    await page.goto(url);
    await page.mouse.move(730, 420);
    await page.waitForFunction(comes, null, { polling: "raf" });
    await page.mouse.down();
    await page.mouse.move(950, 350, { steps: 12 });
    await page.waitForTimeout(300);
    const { early, x } = await page.evaluate(() => ({ early: window.early, x: window.lab.middle.x }));
    const good = early && x > 0.3;
    failed ||= !good;
    console.log(`${name}, pressed ${moment}: ${good ? "held" : early ? "NOT HELD" : "too late to tell"}`);
    await page.close();
  }
  await browser.close();
}
process.exit(failed ? 1 : 0);
