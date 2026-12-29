// Frozen moments of the game, the same in every version, for bench/moments.mjs. The real app plays them without a clock,
// without chance, without sound and without workers. Parameters: look (plain or direct3d).
import { createFloat } from "../../src/app/float";
import { createGrinder } from "../../src/app/grinder";
import { createHand } from "../../src/app/hand";
import { createHole } from "../../src/app/hole";
import { Lab } from "../../src/app/lab";
import { createMallet } from "../../src/app/mallet";
import { createPoke } from "../../src/app/poke";
import { createSpatula } from "../../src/app/spatula";
import { createStone } from "../../src/app/stone";
import { createSwipe } from "../../src/app/swipe";
import type { Bench, Pointer, Tool } from "../../src/app/tool";
import { View } from "../../src/app/view";
import { GRINDER } from "../../src/core/grinder";
import type { MouldId, Vec3 } from "../../src/core/types";
import { createStage, FLAVOURS, LIQUIDS, type Quality } from "../../src/render";

const look = new URLSearchParams(location.search).get("look");
const STEP = 1 / 60;
const clock = performance.now.bind(performance);
/** Milliseconds that the moments have taken so far. Whoever asks for the time gets this. */
let now = 1000, seed = 1;
performance.now = () => now;
Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// The painted textures of the tools take their numbers from Math.random too, and other things in between must not change them.
const { createElement } = document;
document.createElement = (tag: string) => ((seed = 1), createElement.call(document, tag));
Object.assign(window, { Worker: undefined });
if (look === "direct3d") {
  const { getParameter } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.getParameter = function (key: number) {
    return key === 0x9246 ? "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)" : getParameter.call(this, key);
  };
}

const canvas = document.querySelector("canvas")!, gl = () => canvas.getContext("webgl2")!;
const silent = new Proxy({}, { get: () => () => {} }) as never;
const stage = createStage(canvas, look === "plain");
let size: readonly [width: number, height: number, ratio: number] = [1440, 900, 2], quality: Quality = "high";

type ToolName = "hand" | "poke" | "slice" | "hammer" | "spatula" | "time";
type GadgetName = "hole" | "grinder" | "float";
type Point = readonly [x: number, y: number];

/** One game from the start, played by a script. Places are pixels from the middle of the picture, for a window 900 high. */
class Game {
  readonly view = new View(stage.camera, canvas);
  readonly lab = new Lab(stage, silent, this.view, null);
  private readonly bench: Bench = { lab: this.lab, view: this.view, stage, audio: silent };
  private readonly tools: Record<ToolName, Tool> = {
    hand: createHand(this.bench), poke: createPoke(this.bench), slice: createSwipe(this.bench),
    hammer: createMallet(this.bench), spatula: createSpatula(this.bench), time: createStone(this.bench),
  };
  private readonly gadgets = { hole: createHole(this.bench), grinder: createGrinder(this.bench), float: createFloat(this.bench) };
  private name: ToolName = "hand";
  private hover: Pointer | null = null;
  private held = false;

  constructor() {
    this.view.zoom(1 + 1e-9);
    Object.assign(this.lab.physics.material, { firmness: 0.415, damping: 0.247 });
  }

  /** A new jelly. */
  jelly(mould: MouldId, flavour: string, filling: string | null = null): this {
    this.lab.fill(LIQUIDS.find(({ id }) => id === filling) ?? null);
    this.lab.reset(mould, flavourOf(flavour), 0.3);
    return this;
  }
  drop(mould: MouldId, flavour: string): this {
    this.lab.drop(mould, flavourOf(flavour));
    this.view.widen(9.5);
    return this;
  }
  use(name: ToolName, at: Point | null = null): this {
    this.name = name;
    this.hover = at && pointer(at);
    return this;
  }
  turn(gadget: GadgetName, on = true): this {
    this.gadgets[gadget].on = on;
    if (on && gadget !== "float") this.view.widen(gadget === "grinder" ? 10.5 : 8.8);
    return this;
  }
  wait(frames: number): this {
    for (let i = 0; i < frames; i++) this.frame();
    return this;
  }
  press(at: Point): this {
    this.hover = pointer(at);
    this.held = this.tools[this.name].press(this.hover);
    return this;
  }
  /** Moves the pointer there in so many frames. */
  drag(to: Point, frames: number): this {
    const from = { ...this.hover! }, { x, y } = pointer(to);
    for (let i = 1; i <= frames; i++) {
      this.hover = { x: from.x + ((x - from.x) * i) / frames, y: from.y + ((y - from.y) * i) / frames };
      this.tools[this.name].drag(this.hover);
      this.frame();
    }
    return this;
  }
  lift(): this {
    this.tools[this.name].lift();
    this.held = false;
    return this;
  }
  /** Takes the jelly somewhere in so many frames, and lets go. */
  carry([x, y, z]: Vec3, frames: number): this {
    const { physics, pieces } = this.lab, id = [...pieces.keys()][0]!, from = this.lab.centre(id), grab = physics.grab(id, [from.x, from.y, from.z], 1.2);
    for (let i = 1; i <= frames; i++) {
      const up = Math.min(1, (2 * i) / frames), across = Math.max(0, (2 * i) / frames - 1);
      physics.moveGrab(grab, [from.x + (x - from.x) * across, from.y + (y - from.y) * up, from.z + (z - from.z) * across]);
      this.frame();
    }
    physics.releaseGrab(grab);
    return this;
  }
  swipe(from: Point, to: Point, frames = 10): this {
    return this.use("slice", from).press(from).drag(to, frames).lift();
  }

  /** The same as in src/main.ts. */
  frame(dt = STEP): void {
    now += 1000 * dt;
    // Each frame begins with a seed of its own, because a version can take numbers for something else while it draws.
    seed = 1 + (Math.round(7.919 * now) % 2147483646);
    const { lab, view, gadgets } = this, tool = this.tools[this.name], machines = Object.values(gadgets);
    if (!this.held) {
      if (gadgets.grinder.on) {
        const middle = lab.middle.clampLength(0, 2.5), [x, , z] = GRINDER.place;
        middle.x += 0.6 * (x - middle.x), middle.z += 0.6 * (z - middle.z);
        view.follow(middle, dt, 1.15);
      } else view.follow(lab.middle, dt);
    }
    view.update(dt);
    lab.begin();
    tool.update(dt, this.hover);
    for (const gadget of machines) gadget.update(lab.rewinding ? 0 : dt, dt);
    lab.physics.tools = [...tool.colliders, ...machines.flatMap((gadget) => gadget.colliders)];
    lab.step(dt, this.name === "hand");
    tool.expect?.();
    for (const gadget of machines) gadget.expect?.();
    lab.prepare();
    stage.setTool(tool.visual);
    if (this.name === "time") (tool as ReturnType<typeof createStone>).show(stage);
    else stage.setStone(null);
    for (const gadget of machines) gadget.show(stage);
    stage.render(dt);
  }

  /** Nothing is left on the table for the next game. */
  end(): void {
    for (const id of [...this.lab.pieces.keys()]) stage.removeBody(id);
    stage.setHole(null), stage.setGrinder(null), stage.setStone(null), stage.setTool({ type: "none" });
  }
}
const flavourOf = (id: string) => FLAVOURS.find((one) => one.id === id)!;
const pointer = ([x, y]: Point): Pointer => ({ x: size[0] / 2 + (x * size[1]) / 900, y: size[1] / 2 + (y * size[1]) / 900 });

const TOP: Point = [0, -60], MIDDLE: Point = [0, 40];
const moments: Record<string, () => Game> = {
  // The tools.
  first: () => new Game().jelly("bear", "sunset").wait(90),
  landing: () => new Game().jelly("pudding", FLAVOURS[0]!.id).wait(12),
  stretch: () => new Game().jelly("pudding", FLAVOURS[1]!.id).wait(60).use("hand").press(TOP).drag([150, -130], 20).wait(4),
  tear: () => new Game().jelly("ring", FLAVOURS[2]!.id).wait(60).use("hand").press([0, 90]).drag([420, -300], 14).wait(20),
  poke: () => new Game().jelly("dome", FLAVOURS[3]!.id).wait(60).use("poke").press(MIDDLE).wait(10),
  slice: () => new Game().jelly("cube", FLAVOURS[4]!.id).wait(60).swipe([-250, 20], [250, 40]).wait(8),
  slices: () => new Game().jelly("pudding", FLAVOURS[5]!.id).wait(60).swipe([-250, 30], [250, 30]).wait(20).swipe([0, -220], [10, 220]).wait(40),
  hammer: () => new Game().jelly("heart", FLAVOURS[6]!.id).wait(60).use("hammer", MIDDLE).wait(20),
  smash: () => new Game().jelly("pudding", FLAVOURS[7]!.id).wait(60).use("hammer", MIDDLE).wait(10).press(MIDDLE).wait(22),
  crumbs: () => new Game().jelly("star", FLAVOURS[0]!.id).wait(60).use("hammer", MIDDLE).wait(10).press(MIDDLE).wait(150),
  spatula: () => new Game().jelly("duck", FLAVOURS[1]!.id).wait(60).use("spatula", [60, 60]).wait(25),
  lifted: () => new Game().jelly("bunny", FLAVOURS[2]!.id).wait(60).use("spatula", MIDDLE).wait(10).press(MIDDLE).drag([40, -160], 30).wait(10),
  stone: () => new Game().jelly("octopus", FLAVOURS[3]!.id).wait(70).use("time", [180, 0]).wait(30),
  rewind: () => new Game().jelly("pudding", FLAVOURS[4]!.id).wait(60).swipe([-250, 30], [250, 30]).wait(40).use("time", [100, 0]).press([100, 0]).wait(25),
  // The gadgets.
  hole: () => new Game().jelly("pudding", FLAVOURS[5]!.id).wait(40).turn("hole").wait(48),
  eaten: () => new Game().jelly("cube", FLAVOURS[6]!.id).wait(40).turn("hole").wait(170),
  grinder: () => new Game().jelly("wheel", "clementine").wait(40).turn("grinder").wait(70),
  grinding: () => new Game().jelly("heart", FLAVOURS[7]!.id).turn("grinder").wait(60).carry([GRINDER.place[0], 2.9, GRINDER.place[2]], 60).wait(130),
  float: () => new Game().jelly("ring", FLAVOURS[0]!.id).drop("dome", FLAVOURS[4]!.id).wait(80).turn("float").wait(120),
  // Liquid.
  honey: () => new Game().jelly("pudding", FLAVOURS[1]!.id, LIQUIDS[0]!.id).wait(50),
  cup: () => new Game().jelly("pudding", FLAVOURS[2]!.id, LIQUIDS[1]!.id).wait(60).swipe([-250, -20], [250, -20]).wait(70),
  pour: () => new Game().jelly("cube", FLAVOURS[3]!.id, LIQUIDS[0]!.id).wait(60).swipe([-20, -250], [20, 250]).wait(30),
  puddle: () => new Game().jelly("dome", FLAVOURS[5]!.id, LIQUIDS[2]!.id).wait(60).swipe([10, -250], [-10, 250]).wait(200),
  burst: () => new Game().jelly("bear", FLAVOURS[0]!.id, LIQUIDS[1]!.id).wait(60).use("hammer", MIDDLE).wait(10).press(MIDDLE).wait(35),
  drops: () => new Game().jelly("cube", FLAVOURS[4]!.id, LIQUIDS[2]!.id).wait(60).turn("float").wait(30).swipe([-250, 0], [250, 0]).wait(70),
  soaked: () => new Game().jelly("wheel", "kiwi", LIQUIDS[0]!.id).wait(60).swipe([-20, -250], [20, 250]).wait(60),
  // Patterns and special views.
  melon: () => view(new Game().jelly("wedge", "watermelon").wait(60), 0, 120, 1),
  kiwi: () => view(new Game().jelly("wheel", "kiwi").wait(60), 60, 90, 0.8),
  dragon: () => view(new Game().jelly("wheel", "dragon").wait(60), -80, 60, 0.9),
  halves: () => new Game().jelly("wheel", "clementine").wait(60).swipe([0, -250], [10, 250]).wait(40),
  three: () => new Game().jelly("heart", "rainbow").wait(40).drop("star", "pinwheel").wait(60).drop("bunny", "marble").wait(80),
  low: () => view(new Game().jelly("duck", FLAVOURS[2]!.id).wait(40), 120, -200, 0.8),
  above: () => view(new Game().jelly("star", "pinwheel").wait(40), 40, 300, 1.2),
  near: () => view(new Game().jelly("bear", "sunset").wait(40), 200, 20, 0.4),
  far: () => view(new Game().jelly("octopus", FLAVOURS[1]!.id).drop("ring", FLAVOURS[6]!.id).wait(80), 300, 40, 3),
};
/** Turns the camera around the table by pixels of a drag, and goes nearer or farther. */
function view(game: Game, dx: number, dy: number, zoom: number): Game {
  game.view.orbit(dx, dy);
  game.view.zoom(zoom);
  return game.wait(40);
}

let game: Game | null = null;
/** Draws the same moment again, as if all jelly had moved. */
function again(): void {
  for (const id of game!.lab.pieces.keys()) stage.updateBody(id);
  stage.render(1e-6);
}
const pixel = new Uint8Array(4);
const settle = () => (gl().bindFramebuffer(gl().FRAMEBUFFER, null), gl().readPixels(0, 0, 1, 1, gl().RGBA, gl().UNSIGNED_BYTE, pixel));

const api = {
  names: Object.keys(moments),
  async prepare(): Promise<void> {
    stage.setQuality(quality);
    await stage.start();
    await stage.complete();
    // On Direct3D the kinds of the full jelly are tried out one by one.
    while (stage.isSettling) await new Promise((done) => setTimeout(done, 20));
  },
  /** Loses the graphics chip and gets it back, long after the last time. */
  async lose(): Promise<void> {
    now += 1e6;
    const chip = gl().getExtension("WEBGL_lose_context")!, gone = new Promise((done) => canvas.addEventListener("webglcontextlost", done, { once: true }));
    chip.loseContext();
    await gone;
    await new Promise((done) => setTimeout(done, 50));
    chip.restoreContext();
    while (!stage.isAlive || !stage.isComplete || stage.isSettling) await new Promise((done) => setTimeout(done, 20));
  },
  set(width: number, height: number, ratio: number, to: Quality): void {
    size = [width, height, ratio], quality = to;
    canvas.style.cssText = "";
    stage.setQuality(quality);
    stage.resize(width, height, ratio);
  },
  /** Plays a moment and returns its picture, with the lowest row first. */
  show(name: string) {
    game?.end();
    seed = 1, now += 5000;
    stage.clearDebris();
    // Jelly mirrors its neighbours as they were in the last picture. That must not come from another moment, so its targets go.
    stage.resize(200, 200, 1);
    for (let i = 0; i < 3; i++) stage.render(0);
    stage.resize(...size);
    game = moments[name]!();
    again();
    const { FRAMEBUFFER, RGBA, UNSIGNED_BYTE, VIEWPORT } = gl(), [, , w, h] = gl().getParameter(VIEWPORT) as Int32Array;
    const width = Math.min(w!, canvas.width), height = Math.min(h!, canvas.height), pixels = new Uint8Array(4 * width * height);
    gl().bindFramebuffer(FRAMEBUFFER, null);
    gl().readPixels(0, 0, width, height, RGBA, UNSIGNED_BYTE, pixels);
    return { width, height, pixels, error: gl().getError(), pieces: game.lab.pieces.size, loose: game.lab.liquids.volume };
  },
  /**
   * Milliseconds for one picture of the moment on show: of the graphics chip, where the browser tells, of the script, and of
   * both until the picture is there. Each picture is waited for, or the chip works on two at once and counts them twice.
   */
  async cost(frames: number) {
    const timer = gl().getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number } | null, queries: WebGLQuery[] = [];
    let script = 0, whole = 0, graphics = 0;
    for (let i = 0; i < frames; i++) {
      const query = timer && gl().createQuery()!, start = clock();
      if (timer) gl().beginQuery(timer.TIME_ELAPSED_EXT, query!);
      again();
      script += clock() - start;
      if (timer) gl().endQuery(timer.TIME_ELAPSED_EXT), queries.push(query!);
      settle();
      whole += clock() - start;
    }
    for (const query of queries) {
      while (!gl().getQueryParameter(query, gl().QUERY_RESULT_AVAILABLE)) await new Promise((next) => setTimeout(next, 1));
      graphics += (gl().getQueryParameter(query, gl().QUERY_RESULT) as number) / 1e6;
      gl().deleteQuery(query);
    }
    return { graphics: graphics / frames, script: script / frames, whole: whole / frames };
  },
};
declare global {
  interface Window { moments: typeof api }
}
window.moments = api;
