// Usage: node scripts/play.mjs <scenario|all> [--url http://localhost:5170/] [--w 1440 --h 900]
// Drives the real app with the mouse and writes a contact sheet to .shots/<scenario>.png, with frame times on stdout.
import { chromium } from "./silent.mjs";
import { mkdirSync } from "node:fs";

const [which = "all", ...rest] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? fallback : rest[i + 1];
};
const width = +opt("w", 1440), height = +opt("h", 900);
const cx = width / 2, cy = height / 2;

const glide = async (page, from, to, ms) => {
  const steps = Math.max(2, Math.round(ms / 16));
  const start = Date.now();
  for (let i = 0; i <= steps; i++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
    const wait = start + (ms * i) / steps - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
  }
};
const stroke = async (page, from, to, ms) => {
  await page.mouse.move(...from);
  await page.waitForTimeout(150);
  await page.mouse.down();
  await glide(page, from, to, ms);
};

const scenarios = {
  async chop({ page, shot }) {
    await page.keyboard.press("3");
    await stroke(page, [cx, cy - 230], [cx, cy + 20], 500);
    await shot();
    await glide(page, [cx, cy + 20], [cx, cy + 260], 500);
    await shot();
    await page.mouse.up();
    for (const ms of [150, 300, 800, 1500]) await page.waitForTimeout(ms), await shot();
  },
  async level({ page, shot }) {
    await page.keyboard.press("3");
    await stroke(page, [cx - 380, cy - 30], [cx, cy - 30], 500);
    await shot();
    await glide(page, [cx, cy - 30], [cx + 420, cy - 30], 500);
    await shot();
    await page.mouse.up();
    for (const ms of [150, 300, 800, 1500]) await page.waitForTimeout(ms), await shot();
  },
  async dice({ page, shot }) {
    await page.keyboard.press("3");
    for (const x of [-160, -60, 60, 160]) {
      await stroke(page, [cx + x, cy - 230], [cx + x, cy + 270], 350);
      await page.waitForTimeout(80);
      await page.mouse.up();
      await shot();
    }
    await stroke(page, [cx - 420, cy + 20], [cx + 480, cy + 20], 500);
    await page.mouse.up();
    await shot();
    await page.waitForTimeout(1500);
    await shot();
  },
  async half({ page, shot }) {
    await page.keyboard.press("3");
    await stroke(page, [cx, cy - 230], [cx, cy + 20], 500);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await shot();
    await page.keyboard.press("1");
    await stroke(page, [cx + 110, cy - 60], [cx + 420, cy - 120], 600);
    await shot();
    await page.waitForTimeout(600);
    await shot();
    await page.mouse.up();
    await page.waitForTimeout(1200);
    await shot();
  },
  async pull({ page, shot }) {
    await stroke(page, [cx, cy - 60], [cx + 150, cy - 160], 400);
    await shot();
    await page.mouse.up();
    for (const ms of [60, 90, 90, 90]) await page.waitForTimeout(ms), await shot();
    await page.waitForTimeout(1500);
    await shot();
  },
  async tear({ page, shot }) {
    await stroke(page, [cx + 60, cy - 60], [cx + 520, cy - 330], 500);
    await shot();
    await page.waitForTimeout(150);
    await shot();
    await page.waitForTimeout(400);
    await shot();
    await page.mouse.up();
    await page.waitForTimeout(400);
    await shot();
    await page.waitForTimeout(1500);
    await shot();
  },
  /** The same pull as `tear`, frame by frame around the moment it gives way. */
  async rip({ page, shot }) {
    await page.mouse.move(cx + 60, cy - 60);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.evaluate(({ from, to }) => {
      const canvas = document.querySelector("#scene");
      const start = performance.now();
      const pieces = window.lab.pieces.size;
      const step = window.lab.step.bind(window.lab);
      let torn = 0;
      window.lab.step = (dt, canTear) => {
        if (window.hold) return;
        step(dt, canTear);
        const t = Math.min(1, (performance.now() - start - (window.held ?? 0)) / 500);
        canvas.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: from[0] + (to[0] - from[0]) * t, clientY: from[1] + (to[1] - from[1]) * t }));
        if (window.lab.pieces.size > pieces) torn++;
        window.tornFrames = torn;
        window.frameCount = (window.frameCount ?? 0) + 1;
        if (window.frameCount % 5 === 0) (window.hold = true), (window.holdFrom = performance.now());
      };
    }, { from: [cx + 60, cy - 60], to: [cx + 520, cy - 330] });
    for (let i = 0; i < 14; i++) {
      await page.waitForFunction(() => window.hold);
      await shot();
      await page.evaluate(() => ((window.held = (window.held ?? 0) + performance.now() - window.holdFrom), (window.hold = false)));
    }
    await page.mouse.up();
    for (const ms of [300, 1500]) await page.waitForTimeout(ms), await page.evaluate(() => ((window.lab.pieces, (window.frameCount = 1)), (window.hold = false))), await shot();
  },
  async poke({ page, shot }) {
    await page.keyboard.press("2");
    await page.mouse.move(cx + 20, cy - 120);
    await page.waitForTimeout(250);
    await shot();
    await page.mouse.down();
    for (const ms of [80, 300]) await page.waitForTimeout(ms), await shot();
    await glide(page, [cx + 20, cy - 120], [cx + 140, cy - 40], 300);
    await shot();
    await page.mouse.up();
    await page.waitForTimeout(80);
    await shot();
    await page.waitForTimeout(600);
    await shot();
  },
  async smash({ page, shot }) {
    await page.keyboard.press("4");
    await page.mouse.move(cx, cy - 120);
    await page.waitForTimeout(250);
    await shot();
    await page.mouse.down();
    await page.mouse.up();
    for (const ms of [90, 60, 120, 300, 1500]) await page.waitForTimeout(ms), await shot();
  },
  async lift({ page, shot }) {
    await page.keyboard.press("5");
    await page.mouse.move(cx, cy + 40);
    await page.waitForTimeout(250);
    await shot();
    await page.mouse.down();
    await page.waitForTimeout(250);
    await shot();
    await glide(page, [cx, cy + 40], [cx, cy - 160], 500);
    await shot();
    await page.waitForTimeout(500);
    await shot();
    await glide(page, [cx, cy - 160], [cx, cy - 330], 90);
    await page.waitForTimeout(120);
    await shot();
    await page.mouse.up();
    await page.waitForTimeout(1200);
    await shot();
  },
  async rewind({ page, shot }) {
    await page.keyboard.press("4");
    await page.mouse.click(cx, cy - 120);
    await page.waitForTimeout(1400);
    await shot();
    await page.keyboard.press("6");
    await page.mouse.move(cx + 140, cy - 120);
    await page.mouse.down();
    for (let i = 0; i < 4; i++) await page.waitForTimeout(280), await shot();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await page.waitForTimeout(250);
    await shot();
  },
  async float({ page, shot }) {
    await page.keyboard.press("z");
    for (const ms of [400, 900]) await page.waitForTimeout(ms), await shot();
    await page.keyboard.press("4");
    await page.mouse.click(cx, cy - 100);
    for (const ms of [500, 1500, 3000]) await page.waitForTimeout(ms), await shot();
    await page.keyboard.press("z");
    await page.waitForTimeout(900);
    await shot();
  },
  async hole({ page, shot }) {
    await page.keyboard.press("b");
    await page.waitForTimeout(900);
    await shot();
    const at = await page.evaluate(() => {
      const p = window.project(1.9, 1.75, 0);
      return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
    });
    await page.mouse.move(...at);
    await page.mouse.down();
    await glide(page, at, [cx + 60, cy - 190], 900);
    await shot();
    for (const ms of [700, 1200, 3500]) await page.waitForTimeout(ms), await shot();
    await page.mouse.up();
    await page.keyboard.press("6");
    await page.mouse.move(cx + 150, cy + 80);
    await page.mouse.down();
    for (const ms of [900, 700, 2500]) await page.waitForTimeout(ms), await shot();
    await page.keyboard.press("b");
    await page.waitForTimeout(700);
    await page.mouse.up();
    await page.waitForTimeout(800);
    await shot();
  },
  async grinder({ page, shot }) {
    await page.keyboard.press("g");
    await page.waitForTimeout(1500);
    await shot();
    const [from, over] = await page.evaluate(() =>
      [[0, 0.5, 0], [-2.15, 2.9, -0.35]].map((at) => {
        const p = window.project(...at);
        return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
      }),
    );
    await page.keyboard.press("5");
    await page.mouse.move(...from);
    await page.waitForTimeout(200);
    await page.mouse.down();
    await glide(page, from, [from[0], over[1]], 900);
    await glide(page, [from[0], over[1]], over, 900);
    await page.waitForTimeout(400);
    await shot();
    await page.mouse.up();
    for (const ms of [700, 1000, 1500, 5000]) await page.waitForTimeout(ms), await shot();
    await page.keyboard.press("6");
    await page.mouse.move(cx + 200, cy - 100);
    await page.mouse.down();
    await page.waitForTimeout(1500);
    await shot();
    await page.waitForTimeout(6000);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await shot();
  },
  async stack({ page, shot }) {
    await page.keyboard.press("d");
    await page.waitForTimeout(500);
    await shot();
    await page.waitForTimeout(1500);
    await shot();
    await page.keyboard.press("d");
    for (const ms of [500, 1500, 1500, 1500]) await page.waitForTimeout(ms), await shot();
  },
};

mkdirSync(".shots", { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
let failed = false;
for (const name of which === "all" ? Object.keys(scenarios) : which.split(",")) {
  const page = await browser.newPage({ viewport: { width, height } });
  const report = (text) => ((failed = true), console.log(`${name}: ${text}`));
  page.on("console", (m) => m.type() === "error" && report(m.text()));
  page.on("pageerror", (e) => report(e.stack));
  await page.goto(opt("url", "http://localhost:5170/"), { waitUntil: "load" });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    window.frameTimes = [];
    let last = performance.now();
    const tick = (now) => (window.frameTimes.push(now - last), (last = now), requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  });
  const frames = [];
  const shot = async () => frames.push((await page.screenshot({ type: "jpeg", quality: 90 })).toString("base64"));
  await scenarios[name]({ page, shot });
  const times = await page.evaluate(() => {
    const t = window.frameTimes.slice(1).sort((a, b) => a - b);
    return { median: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)], max: t.at(-1), pieces: window.lab?.pieces.size, welds: window.lab?.physics.weldCount };
  });
  console.log(name, JSON.stringify(times, (_, v) => (typeof v === "number" ? +v.toFixed(1) : v)));
  const columns = 2, scale = 960 / width;
  const sheet = await browser.newPage({ viewport: { width: columns * 960, height: Math.ceil(frames.length / columns) * Math.round(height * scale) } });
  await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${columns},960px)">${frames.map((f) => `<img style="width:960px;display:block" src="data:image/jpeg;base64,${f}">`).join("")}`);
  await sheet.screenshot({ path: `.shots/${name}.png` });
  await sheet.close();
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
