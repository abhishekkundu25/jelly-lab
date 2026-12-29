// Compares two versions of the game: node bench/moments.mjs <mode> <old> <new> [name=value ...]
//   build <name> [commit]  builds a version into .builds/moments/<name>, of the working tree without a commit
//   pixels <old> <new>     plays the same frozen moments (bench/moments/page.ts) in both and compares them pixel by pixel
//   cost <old> <new>       milliseconds of the graphics chip and of the script for a picture of each moment, in turns
//   start <old> <new>      how long the page takes until one can play, with shaders that no cache has seen
//   size <old> <new>       what is loaded, packed
// in=webkit, only=pour,cup, size=desk|phone, quality=high,medium,low, look=full|plain|direct3d, rounds=11, keep=1 (keeps pictures),
// lost=1 (loses the graphics chip before, and gets it back).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { build } from "vite";
import { takeTurn } from "./lock.ts";

const root = resolve(import.meta.dirname, ".."), folder = join(root, ".builds/moments");
const args = process.argv.slice(2), [mode, old, now] = args.filter((one) => !one.includes("="));
const option = (name, usual) => args.find((one) => one.startsWith(`${name}=`))?.slice(name.length + 1) ?? usual;
const { chromium, webkit } = await import(option("silent", new URL("../scripts/silent.mjs", import.meta.url).href));
const only = option("only")?.split(","), port = +option("port", 5251), isWebkit = option("in") === "webkit";
const SIZES = { desk: [1440, 900, 2], phone: [390, 844, 3] };
const sizes = Object.entries(SIZES).filter(([name]) => option("size", name) === name);
/** The browser that comes with playwright, on the graphics chip. */
const launch = () => (isWebkit ? webkit.launch() : chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] }));
/** Whoever else uses the machine only makes a turn longer, so the quicker ones tell the truth. */
const quick = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 5)];
const percent = (a, b) => `${b >= a ? "+" : ""}${(100 * (b / a - 1)).toFixed(1)} %`;

async function make(name, commit) {
  const from = join(folder, "source", name), out = join(folder, name);
  for (const one of [from, out]) rmSync(one, { recursive: true, force: true });
  mkdirSync(from, { recursive: true });
  if (commit) execFileSync("tar", ["-x", "-C", from], { input: execFileSync("git", ["-C", root, "archive", commit, "src", "dev", "scripts", "bench/reference", "bench/research", "vite.config.ts", "index.html", "field.html", "package.json", "package-lock.json", "tsconfig.json"], { maxBuffer: 1e9 }) });
  else for (const one of execFileSync("git", ["-C", root, "ls-files", "-co", "--exclude-standard"], { encoding: "utf8" }).trim().split("\n"))
    if (/^(src|scripts|bench\/(moments|reference|research)|dev|vite\.config|index|field|package|tsconfig)/.test(one) && existsSync(join(root, one))) cpSync(join(root, one), join(from, one));
  // The moments are always those of today.
  cpSync(join(root, "bench/moments"), join(from, "bench/moments"), { recursive: true });
  const lock = (at) => readFileSync(join(at, "package-lock.json"), "utf8");
  if (lock(from) === lock(root)) symlinkSync(join(root, "node_modules"), join(from, "node_modules"));
  else execFileSync("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: from, stdio: "ignore" });
  const vite = (...rest) => execFileSync("node_modules/.bin/vite", ["build", "--logLevel", "warn", "--emptyOutDir", ...rest], { cwd: from, stdio: "inherit" });
  vite("--outDir", `${out}/game`);
  const squeeze = join(from, "scripts/squeeze.ts"), plugins = existsSync(squeeze) ? [(await import(squeeze)).shaders] : [];
  await build({
    root: from, base: "./", configFile: false, logLevel: "warn", plugins,
    build: { target: "es2023", outDir: `${out}/moments`, emptyOutDir: true, chunkSizeWarningLimit: 5000, rolldownOptions: { input: join(from, "bench/moments/page.html") } },
  });
  console.log("Built", name, commit ?? "from the working tree");
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
/** Packed as on the real host. The two headers give a page a clock of 5 microseconds instead of 100. */
const HEADERS = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin", "Content-Encoding": "gzip", "Cache-Control": "max-age=600" };
async function serve() {
  const server = createServer(({ url }, response) => {
    const { pathname } = new URL(url, "http://localhost"), file = join(folder, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
    if (pathname === "/") return response.writeHead(200, { ...HEADERS, "Content-Type": "text/html" }).end(gzipSync("<!doctype html><link rel=icon href=data:,><body>"));
    if (!file.startsWith(folder) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { ...HEADERS, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(gzipSync(readFileSync(file)));
  });
  await new Promise((done) => server.listen(port, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${port}/`, close: () => (server.closeAllConnections(), server.close()) };
}

/** Both versions side by side in one page. */
async function open(browser, url, look) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (error) => (console.error("PAGE", error.stack), (process.exitCode = 1)));
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && console.error("SAYS", message.text().slice(0, 900)));
  await page.goto(url);
  await page.evaluate(async ({ names, look }) => {
    window.sides = [];
    for (const name of names) {
      const side = document.createElement("iframe");
      side.style.cssText = "position:fixed;left:0;top:0;border:0;width:1440px;height:900px";
      side.src = `/${name}/moments/bench/moments/page.html?look=${look}`;
      document.body.append(side);
      while (!side.contentWindow.moments) await new Promise((next) => setTimeout(next, 20));
      await side.contentWindow.moments.prepare();
      sides.push(side.contentWindow.moments);
    }
  }, { names: [old, now], look });
  return page;
}

async function compare() {
  const looks = option("look", "full").split(","), qualities = option("quality", "high,medium,low").split(","), keeps = option("keep");
  const server = await serve(), browser = await launch(), worst = {};
  if (mode === "cost") await takeTurn();
  try {
    for (const look of looks) {
      const page = await open(browser, server.url, look), names = (await page.evaluate(() => sides[0].names)).filter((name) => !only || only.includes(name));
      for (const [size, shape] of sizes) for (const quality of qualities) {
        await page.evaluate(({ shape, quality }) => sides.forEach((side) => side.set(...shape, quality)), { shape, quality });
        if (option("lost")) await page.evaluate(async () => { for (const side of sides) await side.lose(); });
        const total = { graphics: [0, 0], script: [0, 0], whole: [0, 0] };
        for (const name of names) {
          const label = `${look} ${size} ${quality} ${name}`;
          const { urls, ...found } = await page.evaluate(({ name, keeps }) => {
            const [a, b] = sides.map((side) => side.show(name));
            if (a.width !== b.width || a.height !== b.height) return { sizes: [a.width, a.height, b.width, b.height], off: 1 };
            let worst = 0, off = 0, far = 0, any = 0, light = 0, x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
            const { width, height } = a, all = width * height;
            const paint = (of) => {
              const sheet = Object.assign(document.createElement("canvas"), { width, height }), pen = sheet.getContext("2d"), image = pen.createImageData(width, height);
              for (let i = 0; i < 4 * all; i += 4) image.data.set(of(i), 4 * ((height - 1 - Math.floor(i / 4 / width)) * width + ((i / 4) % width)));
              pen.putImageData(image, 0, 0);
              return sheet.toDataURL();
            };
            const differs = (i) => Math.max(...[0, 1, 2].map((c) => Math.abs(a.pixels[i + c] - b.pixels[i + c])));
            for (let i = 0; i < 4 * all; i += 4) {
              light += a.pixels[i + 1];
              if (a.pixels[i] === b.pixels[i] && a.pixels[i + 1] === b.pixels[i + 1] && a.pixels[i + 2] === b.pixels[i + 2]) continue;
              const d = differs(i), x = (i / 4) % width, y = height - 1 - Math.floor(i / 4 / width);
              any++, (worst = Math.max(worst, d)), (far += d > 8);
              if (d > 2) off++, (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
            }
            return {
              worst, "any %": +((100 * any) / all).toFixed(3), "over 2 %": +((100 * off) / all).toFixed(4), "over 8 %": +((100 * far) / all).toFixed(4), off, mean: +(light / all).toFixed(1),
              pieces: a.pieces === b.pieces ? a.pieces : [a.pieces, b.pieces], ...(a.loose !== b.loose && { loose: [a.loose, b.loose] }), errors: a.error || b.error || undefined, box: off ? [x0, y0, x1, y1] : undefined,
              urls: keeps ? [...[a, b].map((one) => paint((i) => [one.pixels[i], one.pixels[i + 1], one.pixels[i + 2], 255])), paint((i) => [Math.min(255, 24 * differs(i)), b.pixels[i + 1] / 3, b.pixels[i + 2] / 3, 255])] : undefined,
            };
          }, { name, keeps });
          if (urls) {
            mkdirSync(join(folder, "pictures"), { recursive: true });
            ["old", "new", "off"].forEach((which, i) => writeFileSync(join(folder, "pictures", `${label.replaceAll(" ", "-")}-${which}.png`), Buffer.from(urls[i].split(",")[1], "base64")));
          }
          const sum = (worst[`${look} ${size} ${quality}`] ??= { moments: 0, same: 0, worst: 0, "over 2 %": 0, "over 8 %": 0, at: "" });
          sum.moments++, (sum.same += !found["any %"] && !found.sizes);
          if ((found["over 2 %"] ?? 100) >= sum["over 2 %"]) Object.assign(sum, { "over 2 %": found["over 2 %"], "over 8 %": found["over 8 %"], at: name });
          sum.worst = Math.max(sum.worst, found.worst ?? 255);
          if (mode === "pixels") {
            if (found["any %"] || found.sizes || found.errors || keeps) console.log(label.padEnd(34), JSON.stringify(found));
            continue;
          }
          const times = await page.evaluate(async (rounds) => {
            const times = sides.map(() => []);
            // The chip gets quicker while it has much to do, so it is kept busy first.
            for (let i = 0; i < 8; i++) await sides[i % 2].cost(8);
            for (let round = 0; round < rounds; round++) for (const i of round % 2 ? [0, 1] : [1, 0]) times[i].push(await sides[i].cost(8));
            return times;
          }, +option("rounds", 21));
          // Only Chromium tells the time of the chip by itself.
          const kinds = Object.keys(total).filter((kind) => times[0][0][kind] > 0);
          const says = kinds.map((kind) => {
            const [a, b] = times.map((list) => quick(list.map((one) => one[kind])));
            total[kind][0] += a, (total[kind][1] += b);
            return `${kind} ${a.toFixed(2)} -> ${b.toFixed(2)} (${percent(a, b)})`;
          });
          console.log(label.padEnd(34), says.join(", "));
        }
        if (mode === "cost") console.log(`${look} ${size} ${quality}, all together:`, Object.entries(total).filter(([, [a]]) => a > 0).map(([kind, [a, b]]) => `${kind} ${a.toFixed(1)} -> ${b.toFixed(1)} ms (${percent(a, b)})`).join(", "));
      }
      await page.context().close();
    }
    console.table(worst);
  } finally {
    await browser.close();
    server.close();
  }
}

/** Every page is opened for the first time, by a browser that has never seen its shaders. */
async function start() {
  const server = await serve(), rounds = +option("rounds", 9), slow = option("slow") !== undefined;
  await takeTurn();
  const browser = await launch(), times = {}, programs = {};
  try {
    for (const [size, [width, height, deviceScaleFactor]] of sizes) {
      for (let round = 0; round < rounds; round++) for (const name of round % 2 ? [now, old] : [old, now]) {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
        page.on("pageerror", (error) => (console.error("PAGE", error.stack), (process.exitCode = 1)));
        await page.addInitScript(() => {
          const gl = WebGL2RenderingContext.prototype, { shaderSource, linkProgram } = gl, never = (1 + Math.random()).toFixed(9);
          window.linked = 0;
          gl.shaderSource = function (shader, text) {
            shaderSource.call(this, shader, text.replace(/void main\(\)\s*{/, (main) => `${main} if(${text.includes("gl_Position") ? `gl_VertexID==-${Math.floor(1e9 * (never - 1))}){gl_Position=vec4(${never});return;}` : `gl_FragCoord.x==-${never}) discard;`}`));
          };
          gl.linkProgram = function (program) { window.linked++, linkProgram.call(this, program); };
          // The game takes the loading screen away when one can play.
          const look = setInterval(() => document.readyState === "complete" && !document.querySelector("#loading") && ((window.isOpen = performance.now()), clearInterval(look)), 1);
        });
        if (slow) {
          const line = await page.context().newCDPSession(page);
          await line.send("Network.enable");
          await line.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
          await line.send("Emulation.setCPUThrottlingRate", { rate: 6 });
        }
        await page.goto(`${server.url}${name}/game/`);
        await page.waitForFunction(() => window.isOpen, null, { timeout: 60_000 });
        ((times[size] ??= {})[name] ??= []).push(await page.evaluate(() => window.isOpen));
        await page.waitForTimeout(400);
        programs[name] = await page.evaluate(() => window.linked);
        await page.context().close();
      }
      for (const name of [old, now]) console.log(size, name.padEnd(8), "can be played after", quick(times[size][name]).toFixed(0), "ms, the middle", times[size][name].toSorted((a, b) => a - b)[rounds >> 1].toFixed(0), "ms,", programs[name], "programs");
    }
  } finally {
    await browser.close();
    server.close();
  }
}

function size() {
  const rows = {};
  for (const name of [old, now]) {
    const all = readdirSync(join(folder, name, "game"), { recursive: true }).filter((file) => /\.(js|css|html)$/.test(file)), sum = { gzip: 0, brotli: 0, plain: 0 }, seen = new Map();
    // The field has a page of its own. Of files with the same name the smaller one comes first.
    const files = all.map((file) => [file, readFileSync(join(folder, name, "game", file))]).filter(([file]) => !/field[.-]/.test(file)).toSorted(([, a], [, b]) => a.length - b.length);
    for (const [file, bytes] of files) {
      const plain = file.replace(/-[\w-]{8}(?=\.)/, ""), times = (seen.get(plain) ?? 0) + 1, short = times > 1 ? `${plain} ${times}` : plain;
      seen.set(plain, times);
      const one = { gzip: gzipSync(bytes, { level: 9 }).length, brotli: brotliCompressSync(bytes).length, plain: bytes.length };
      (rows[short] ??= {})[name] = one.gzip;
      for (const kind in sum) sum[kind] += one[kind];
    }
    console.log(name, "all files of the game, bytes:", JSON.stringify(sum));
  }
  console.table(rows);
}

if (mode === "build") await make(old, now);
else if (mode === "pixels" || mode === "cost") await compare();
else if (mode === "start") await start();
else if (mode === "size") size();
else throw new Error("Which mode?");
