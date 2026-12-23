// Usage: node scripts/tough.mjs [--in chrome|webkit] [--no-build] [--port 5215] [part of a name ...]
// Tries what goes wrong with a GPU, without a window: it is lost and comes back or not, the full jelly takes long to compile or
// is too much for the driver, there is no GPU at all, pictures come very late, a frame fails. Prints "ok" or "BROKEN" for each,
// and fails if anything is broken. How the page starts on Windows is for scripts/start.mjs.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { build } from "vite";
import { chromium, webkit } from "./silent.mjs";

const args = process.argv.slice(2), option = (name, fallback) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : fallback);
const isWebkit = option("--in", "chrome") === "webkit", port = +option("--port", 5215), isBuilt = args.includes("--no-build"), wanted = args.filter((name) => !name.startsWith("--"));
const root = resolve(import.meta.dirname, ".."), folder = join(root, ".shots/tough");

// The page as it is, but with its insides in the window.
const open = { name: "open", enforce: "pre", transform: (code, id) => (id.endsWith("/src/main.ts") ? `${code}\nObject.assign(window, { lab, stage, governor });` : null) };
if (!isBuilt) await build({ root, plugins: [open], logLevel: "error", build: { outDir: folder, emptyOutDir: true, minify: false } });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(({ url }, response) => {
  const { pathname } = new URL(url, "http://localhost"), file = join(folder, pathname === "/" ? "index.html" : pathname);
  if (!file.startsWith(folder) || !existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(port, done));
const browser = await (isWebkit ? webkit.launch() : chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] }));

/** Runs in the page before anything else. `window.full` tells about the programs of the full jelly. */
function watch() {
  const { attachShader, shaderSource, useProgram, getProgramParameter } = WebGL2RenderingContext.prototype, G = WebGL2RenderingContext.prototype;
  const sources = new WeakMap(), full = (window.full = { programs: new Set(), used: 0, isSlow: false, isTooMuch: false });
  G.shaderSource = function (shader, text) {
    sources.set(shader, text);
    return shaderSource.call(this, shader, text);
  };
  G.attachShader = function (program, shader) {
    const text = sources.get(shader);
    if (text.includes("traceInside") && !text.includes("#define PLAIN")) full.programs.add(program);
    return attachShader.call(this, program, shader);
  };
  G.getProgramParameter = function (program, name) {
    return name === 0x91b1 && full.isSlow && full.programs.has(program) ? false : getProgramParameter.call(this, program, name);
  };
  G.useProgram = function (program) {
    if (full.programs.has(program) && full.used++ === 0 && full.isTooMuch) setTimeout(() => lose(500), 50);
    return useProgram.call(this, program);
  };
  /** Takes the GPU away, and gives it back after so many milliseconds, if at all. */
  window.lose = (time) => {
    const gpu = document.querySelector("#scene").getContext("webgl2").getExtension("WEBGL_lose_context");
    gpu.loseContext();
    if (time !== undefined) setTimeout(() => gpu.restoreContext(), time);
  };
}

const wait = (page, time) => page.waitForTimeout(time);
async function start(before = () => {}, time = 20000) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 700 } })).newPage();
  page.errors = [];
  page.on("pageerror", ({ message }) => page.errors.push(message));
  await page.addInitScript(watch);
  await page.addInitScript(before);
  await page.goto(`http://localhost:${port}/`);
  page.isOpen = await page.waitForFunction(() => window.stage && !window.loading, null, { timeout: time }).then(() => true, () => false);
  return page;
}
const told = (page) => page.evaluate(() => document.querySelector("#trouble h2")?.textContent ?? "");
/** Whether the jelly is in the picture: something colourful in the middle, on a table that is not black. */
const isSeen = (page) => page.evaluate(() => {
  const canvas = document.querySelector("#scene"), small = Object.assign(document.createElement("canvas"), { width: 100, height: 70 }), c = small.getContext("2d");
  for (let i = 0; i < 3; i++) stage.clearDebris(), stage.render(0);
  c.drawImage(canvas, 0, 0, 100, 70);
  const { data } = c.getImageData(0, 0, 100, 70), at = (x, y) => data.slice(4 * (y * 100 + x), 4 * (y * 100 + x) + 3);
  const spread = (rgb) => Math.max(...rgb) - Math.min(...rgb);
  return Math.min(...at(10, 60)) > 60 && Array.from({ length: 30 }, (_, i) => spread(at(50, 25 + i))).filter((s) => s > 60).length > 8;
});

const checks = {
  async "the GPU is lost and comes back"(say) {
    const page = await start();
    // Or the full jelly would be blamed for it.
    await wait(page, 6000);
    const before = await page.evaluate(() => [lab.pieces.size, lab.middle.y]);
    await page.evaluate(() => lose(1500));
    await wait(page, 900);
    say((await told(page)).includes("was reset"), "the page says so", await told(page));
    await wait(page, 3000);
    const after = await page.evaluate(() => [lab.pieces.size, lab.middle.y]);
    say((await isSeen(page)) && (await told(page)) === "", "the picture is back, and the notice gone");
    say(before[0] === after[0] && Math.abs(before[1] - after[1]) < 0.5, "with the same jelly on the table");
    say(page.errors.length === 0, "without an error", page.errors.join());
    await wait(page, 5000);
    await page.evaluate(() => lose(300));
    await wait(page, 1500);
    say((await told(page)).includes("too much"), "the second time it offers a simpler picture", await told(page));
    const many = () => page.evaluate(() => { const [, , width, height] = document.querySelector("#scene").getContext("webgl2").getParameter(0x0ba2); return width * height; });
    const usual = await many();
    await page.click("#trouble button");
    await page.waitForFunction(() => window.stage && !window.loading, null, { timeout: 20000 });
    await wait(page, 500);
    say((await isSeen(page)) && (await many()) < 0.7 * usual, "which has fewer pixels");
    await page.context().close();
  },
  async "the GPU never comes back"(say) {
    const page = await start();
    await wait(page, 6000);
    await page.evaluate(() => ((window.isOld = true), lose()));
    await wait(page, 7000);
    say(await page.evaluate(() => !window.isOld && !!window.stage?.isAlive), "the page is loaded again");
    await wait(page, 6000);
    await page.evaluate(() => ((window.isOld = true), lose()));
    await wait(page, 7000);
    say((await page.evaluate(() => window.isOld)) && (await told(page)).includes("too much"), "but not again and again", await told(page));
    await page.context().close();
  },
  async "the full jelly takes long to compile"(say) {
    const page = await start(() => (full.isSlow = true));
    say(page.isOpen && (await isSeen(page)) && (await page.evaluate(() => full.used)) === 0, "it opens with the simple one");
    await page.evaluate(() => (full.isSlow = false));
    await wait(page, 1500);
    say((await page.evaluate(() => full.used)) > 0 && (await isSeen(page)), "and changes over when it is there");
    await page.context().close();
  },
  async "the full jelly is too much for the driver"(say) {
    const page = await start(() => (full.isTooMuch = true));
    await wait(page, 4000);
    say((await page.evaluate(() => stage.isAlive && stage.isPlain)) && (await isSeen(page)) && (await told(page)) === "", "it goes on with the simple one");
    await page.reload();
    await page.waitForFunction(() => window.stage && !window.loading);
    await wait(page, 1500);
    say((await page.evaluate(() => full.programs.size)) === 0, "and does not ask for the full one the next time");
    await page.context().close();
  },
  async "there is no GPU"(say) {
    const page = await start(() => {
      const { getParameter } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.getParameter = function (name) { return name === 0x9246 ? "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)" : getParameter.call(this, name); };
    });
    say(page.isOpen && (await isSeen(page)) && (await page.evaluate(() => stage.isPlain && full.programs.size === 0 && governor.quality === "low")), "it draws little, and never the full jelly");
    await page.context().close();
  },
  async "pictures come very late"(say) {
    const page = await start();
    await wait(page, 2500);
    const before = await page.evaluate(() => governor.quality);
    await page.evaluate(() => {
      const next = requestAnimationFrame;
      let slow = 1;
      window.requestAnimationFrame = (then) => (slow-- > 0 ? setTimeout(() => next(then), 600) : next(then));
    });
    await wait(page, 1500);
    const after = await page.evaluate(() => governor.quality);
    say(before === "high" && after === "medium", "one is enough for a simpler picture", `${before}, then ${after}`);
    await page.context().close();
  },
  async "a frame fails"(say) {
    const page = await start();
    const fail = (times) => page.evaluate((times) => {
      const { step } = lab;
      lab.step = (...all) => {
        if (times-- > 0) throw new Error("on purpose");
        lab.step = step;
        return step.apply(lab, all);
      };
    }, times);
    await fail(5);
    await wait(page, 800);
    say((await told(page)) === "" && (await isSeen(page)), "a few times, and it goes on");
    await fail(Infinity);
    await wait(page, 2500);
    say((await told(page)).includes("stuck"), "again and again, and it offers to start again", await told(page));
    await page.context().close();
  },
  async "nothing can be stored"(say) {
    const page = await start(() => {
      for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get() { throw new Error("forbidden"); } });
    });
    say(page.isOpen && (await isSeen(page)), "it opens all the same", page.errors.join());
    await page.context().close();
  },
};

let broken = 0;
try {
  for (const [name, check] of Object.entries(checks)) {
    if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
    console.log(name);
    await check((ok, what, more = "") => {
      if (!ok) broken++;
      console.log(`  ${ok ? "ok    " : "BROKEN"} ${what}${ok || !more ? "" : `: ${more}`}`);
    });
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
if (broken) console.log(`${broken} broken`);
process.exitCode = broken ? 1 : 0;
