// Usage: node scripts/start.mjs [--in chrome|msedge] [--angle d3d11|d3d11-warp|gl|metal|swiftshader] [--size 1280x800] [--ratio 1]
//        [--sync] [--still] [--wait 120] [--folder dist] [--out .shots/start] [--port 5215]
// Opens the built page headless and writes down how it starts: every program with the time that it took to link and what the
// driver said, every draw, the errors, a lost GPU, pictures, and chrome://gpu as text. --sync waits for the GPU after each
// draw, so the times are those of the draws. Without it nothing is held up, as for a player. --still hides the loading screen, which costs much
// where the processor draws everything. Made for Windows.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { chromium } from "./silent.mjs";
import { squeeze } from "./squeeze.ts";

const args = process.argv.slice(2), option = (name, fallback) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : fallback);
const channel = option("--in", "chrome"), angle = option("--angle", process.platform === "win32" ? "d3d11" : "metal"), port = +option("--port", 5215), patience = +option("--wait", 120), ratio = +option("--ratio", 1);
const [width, height] = option("--size", "1280x800").split("x").map(Number), folder = resolve(option("--folder", "dist")), isSync = args.includes("--sync"), isStill = args.includes("--still");
const out = join(resolve(option("--out", ".shots/start")), `${channel}-${angle}${isSync ? "-sync" : ""}${isStill ? "-still" : ""}-${width}x${height}`), root = resolve(import.meta.dirname, "..");
mkdirSync(out, { recursive: true });
const lines = [], say = (text) => (lines.push(text), console.log(text));

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const server = createServer(({ url }, response) => {
  const { pathname } = new URL(url, "http://localhost"), file = join(folder, pathname === "/" ? "index.html" : pathname);
  if (!file.startsWith(folder) || !existsSync(file)) return response.writeHead(404).end();
  // With these two headers the clock is exact.
  response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(port, done));

/** Runs in the page before anything else. */
function watch(isSync) {
  const seen = (window.seen = { programs: [], draws: [], stuck: [] }), now = () => Math.round(performance.now() * 10) / 10;
  // Told as it happens, because a page that loads itself again forgets it.
  const tell = (...all) => console.info("start:", now(), ...all);
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    const gl = getContext.call(this, kind, options);
    if (kind !== "webgl2" || !gl || gl.watched) return gl;
    gl.watched = true;
    for (const type of ["webglcontextlost", "webglcontextrestored", "webglcontextcreationerror"]) this.addEventListener(type, ({ statusMessage }) => tell(type, statusMessage ?? ""));
    const real = Object.fromEntries(["shaderSource", "attachShader", "linkProgram", "useProgram", "getProgramParameter", "drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "clear"].map((name) => [name, gl[name].bind(gl)]));
    const sources = new Map(), known = new Map(), parallel = gl.getExtension("KHR_parallel_shader_compile");
    let current = null;
    const one = gl.createTexture(), frame = gl.createFramebuffer(), pixel = new Uint8Array(4);
    if (isSync) {
      gl.bindTexture(gl.TEXTURE_2D, one);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    /** Drawing a pixel and reading it back waits until all is done that was asked for before. */
    const settle = () => {
      const [reads, draws, cuts] = [gl.READ_FRAMEBUFFER_BINDING, gl.DRAW_FRAMEBUFFER_BINDING, gl.SCISSOR_TEST].map((name) => gl.getParameter(name)), masks = gl.getParameter(gl.COLOR_WRITEMASK);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.clearBufferfv(gl.COLOR, 0, [Math.random(), 0, 0, 1]);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (cuts) gl.enable(gl.SCISSOR_TEST);
      gl.colorMask(...masks);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, reads);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draws);
    };
    gl.shaderSource = (shader, text) => (sources.set(shader, text), real.shaderSource(shader, text));
    gl.attachShader = (program, shader) => {
      const one = known.get(program) ?? { sources: [] };
      one.sources.push(sources.get(shader));
      known.set(program, one);
      real.attachShader(program, shader);
    };
    gl.linkProgram = (program) => {
      const entry = Object.assign(known.get(program), { number: seen.programs.length, asked: now(), done: null, held: 0, log: null, size: 0 });
      entry.size = entry.sources.reduce((sum, text) => sum + text.length, 0);
      seen.programs.push(entry);
      real.linkProgram(program);
      if (!parallel) return;
      const look = setInterval(() => {
        if (entry.done === null && !gl.isContextLost() && !real.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return;
        entry.done ??= now();
        if (entry.done - entry.asked > 1000) tell(`program ${entry.number} of ${entry.size} characters${/#define PLAIN/.test(entry.sources[1]) ? ", PLAIN," : ""} was there after ${Math.round(entry.done - entry.asked)} ms`);
        clearInterval(look);
      }, 20);
    };
    gl.getProgramParameter = (program, name) => {
      const start = performance.now(), answer = real.getProgramParameter(program, name), entry = known.get(program), took = performance.now() - start;
      if (entry && name === gl.LINK_STATUS) {
        entry.done ??= now();
        entry.linked = answer;
        if (!answer) entry.log = gl.getProgramInfoLog(program);
      }
      if (entry) entry.held += took;
      if (took > 200) tell(`a question about program ${entry?.number} took ${Math.round(took)} ms`);
      return answer;
    };
    gl.useProgram = (program) => ((current = known.get(program) ?? null), real.useProgram(program));
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "clear"]) gl[name] = (...all) => {
      if (isSync) settle();
      const start = performance.now();
      real[name](...all);
      if (isSync) settle();
      if (seen.draws.length < 4000) seen.draws.push([now(), name === "clear" ? -1 : (current?.number ?? -2), name === "drawArrays" ? all[2] : name === "clear" ? 0 : all[1], [...gl.getParameter(gl.VIEWPORT)].slice(2).join("x"), Math.round((performance.now() - start) * 100) / 100]);
    };
    return gl;
  };
  // The first pictures: how long the page needs for one, and how long until the next can come.
  const next = requestAnimationFrame;
  let frames = 0, last = 0;
  window.requestAnimationFrame = (then) => next((time) => {
    const start = performance.now(), isOpen = !window.loading;
    then(time);
    if (isOpen && ++frames <= 12) tell(`picture ${frames}: ${Math.round(performance.now() - start)} ms of script, ${last ? Math.round(start - last) : "?"} ms after the one before`);
    last = start;
  });
  // Every wait of the page itself.
  new PerformanceObserver((list) => list.getEntries().forEach(({ startTime, duration }) => duration > 200 && seen.stuck.push([Math.round(startTime), Math.round(duration)]))).observe({ entryTypes: ["longtask"] });
}

const shaders = join(root, "src/render/shaders"), files = readdirSync(shaders).filter((name) => /\.(frag|vert)\.glsl$/.test(name)).map((name) => [name.replace(".glsl", ""), readFileSync(join(shaders, name), "utf8").replace(/\r/g, "").trim()]);
/** Which of our files a program is made of. A build squeezes them, and older ones did not. */
const nameOf = (sources) => {
  const [vertex, fragment] = sources.map((text) => text.replace(/\r/g, ""));
  const ours = files.filter(([name, text]) => [text, squeeze(text)].some((one) => (name.endsWith("vert") ? vertex : fragment).includes(one))).map(([name]) => name).filter((name) => name !== "fullscreen.vert");
  const extra = ["PANE", "PUDDLE", "BEHIND", "FRONT", "BEYOND", "JELLY", "PLAIN", "HOLLOW", "SOLID", "PEELED", "EVEN", "PICTURE", "SCRATCHED", "TINTED", "COATED", "BOTH_SIDES", "BLACK"].filter((name) => new RegExp(`#define ${name} `).test(fragment));
  return [...(ours.length ? ours : ["?"]), ...extra].join(" ");
};

const flags = [`--use-angle=${angle}`, "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", ...(angle === "swiftshader" ? ["--enable-unsafe-swiftshader"] : [])];
const browser = await chromium.launch({ channel, args: flags });
let failed = false;
try {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: ratio }), page = await context.newPage();
  page.on("pageerror", (error) => say(`page error: ${error.stack ?? error.message}`));
  page.on("console", (message) => message.text().startsWith("start:") && say(message.text()));
  page.on("console", (message) => !/X4000/.test(message.text()) && /error|warning/.test(message.type()) && say(`console ${message.type()}: ${message.text().slice(0, 4000)}`));
  page.on("crash", () => say("the page has crashed"));
  await page.addInitScript(watch, isSync);
  if (isStill) await page.route((url) => url.pathname === "/", async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace("</head>", "<style>#loading > * { display: none !important }</style></head>") });
  });
  const start = Date.now();
  await page.goto(`http://localhost:${port}/`);
  const isOpen = await page.waitForFunction(() => !window.loading, null, { timeout: 1000 * patience, polling: 250 }).then(() => true, () => false);
  say(`${channel} ${browser.version()} on ${angle}, ${width}x${height} at ${ratio}: ${isOpen ? "open" : "NOT OPEN"} after ${Date.now() - start} ms`);
  const shoot = (name) => page.screenshot({ path: join(out, `${name}.png`), timeout: 60000 }).catch((error) => say(`no picture: ${error.message.split("\n")[0]}`));
  await shoot("1-first");
  await page.waitForTimeout(5000);
  await shoot("2-later");
  // Until nothing is compiled any more.
  await page.waitForFunction(() => window.seen.programs.every(({ done }) => done !== null), null, { timeout: 1000 * patience, polling: 500 }).catch(() => say("some programs were never there"));
  await page.waitForTimeout(3000);
  await shoot("3-all");
  // A GPU that was lost meanwhile has had the time to come back.
  await page.waitForTimeout(20000);
  await shoot("4-end");
  const { seen, about } = await page.evaluate(() => {
    const canvas = document.querySelector("#scene"), gl = canvas.getContext("webgl2"), info = gl.getExtension("WEBGL_debug_renderer_info");
    const about = { lost: gl.isContextLost(), canvas: `${canvas.width}x${canvas.height}`, renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), text: document.body.innerText.slice(0, 500) };
    return { seen: window.seen, about };
  });
  failed = !isOpen || about.lost || seen.programs.some(({ linked }) => linked === false);
  say(JSON.stringify(about));
  for (const [at, time] of seen.stuck) say(`the page stood still at ${at} for ${time} ms`);
  const names = seen.programs.map(({ sources }) => nameOf(sources));
  say("\nprograms: number, name, characters, asked at, there after, held the page up for, linked");
  for (const { number, size, asked, done, held, linked, log } of [...seen.programs].sort((a, b) => (b.done ?? 1e9) - b.asked - (a.done ?? 1e9) + a.asked))
    say(`${number} ${names[number]}: ${size}, ${asked}, ${done === null ? "never" : `${Math.round(done - asked)} ms`}, ${Math.round(held)} ms, ${linked}${log ? `\n${log}` : ""}`);
  const label = (program) => (program === -1 ? "clear" : names[program] ?? "?"), sums = new Map();
  for (const [, program, count, size, time] of seen.draws) {
    const key = `${label(program)} at ${size}`, sum = sums.get(key) ?? { times: [], count: 0 };
    sum.times.push(time);
    sum.count = Math.max(sum.count, count);
    sums.set(key, sum);
  }
  say(`\ndraws, ${isSync ? "with the time of the GPU" : "only as the page sees them"}: name, how many, most vertices, first, longest, median, in ms`);
  for (const [key, { times, count }] of [...sums].sort((a, b) => Math.max(...b[1].times) - Math.max(...a[1].times)).slice(0, 45))
    say(`${key}: ${times.length}, ${count}, ${times[0]}, ${Math.max(...times)}, ${[...times].sort((a, b) => a - b)[times.length >> 1]}`);
  writeFileSync(join(out, "seen.json"), JSON.stringify({ ...seen, programs: seen.programs.map(({ sources, ...rest }) => ({ ...rest, name: names[rest.number] })) }));
  const gpu = await context.newPage();
  const text = await gpu.goto("chrome://gpu").then(async () => (await gpu.waitForTimeout(3000), gpu.evaluate(() => {
    const read = (node) => [...node.childNodes].map((one) => (one.nodeType === 3 ? one.textContent : (one.shadowRoot ? read(one.shadowRoot) : "") + read(one))).join(" ");
    return read(document.body).replace(/[ \t]+/g, " ").replace(/(\s*\n\s*)+/g, "\n");
  }))).catch((error) => `none: ${error.message}`);
  writeFileSync(join(out, "gpu.txt"), text);
} catch (error) {
  failed = true;
  say(`failed: ${error.stack}`);
} finally {
  writeFileSync(join(out, "log.txt"), lines.join("\n"));
  await browser.close().catch(() => {});
  server.closeAllConnections();
  server.close();
}
process.exitCode = failed ? 1 : 0;
