import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { createHand } from "../src/app/hand.ts";
import { createKnife } from "../src/app/knife.ts";
import { Lab, type Piece } from "../src/app/lab.ts";
import type { Bench, Tool } from "../src/app/tool.ts";
import { View } from "../src/app/view.ts";
import type { MouldId } from "../src/core/types.ts";
import { FLAVOURS } from "../src/render/index.ts";

const FRAME = 1 / 60;
const WIDTH = 1440, HEIGHT = 900;
type Point = readonly [x: number, y: number];

/** The app without picture and sound, played with a pointer whose origin is the middle of the window. */
class Play {
  readonly lab: Lab;
  private readonly view: View;
  private readonly bench: Bench;

  constructor(mould: MouldId) {
    const silent = new Proxy({}, { get: () => () => {} }) as never;
    const canvas = { clientWidth: WIDTH, clientHeight: HEIGHT, getBoundingClientRect: () => ({ left: 0, bottom: HEIGHT }) } as HTMLCanvasElement;
    this.view = new View(new THREE.PerspectiveCamera(28, WIDTH / HEIGHT, 0.1, 100), canvas);
    this.lab = new Lab(silent, silent, this.view);
    this.bench = { lab: this.lab, view: this.view, stage: silent, audio: silent };
    Object.assign(this.lab.physics.material, { firmness: 0.415, damping: 0.247 });
    this.lab.reset(mould, Object.values(FLAVOURS)[0]!);
    this.wait(2);
  }

  wait(seconds: number, tool?: Tool, at?: Point): void {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) this.frame(tool, at);
  }

  /** Presses at `from`, moves to `to` and, unless told to `hold`, lifts. Returns the tool. */
  swipe(create: (bench: Bench) => Tool, from: Point, to: Point, seconds: number, hold = false): Tool {
    const tool = create(this.bench);
    tool.press(pixels(from));
    const frames = Math.round(seconds / FRAME);
    for (let i = 1; i <= frames; i++) {
      const at: Point = [from[0] + ((to[0] - from[0]) * i) / frames, from[1] + ((to[1] - from[1]) * i) / frames];
      tool.drag(pixels(at));
      this.frame(tool, at);
    }
    if (!hold) tool.lift();
    return tool;
  }

  get pieces(): Piece[] {
    return [...this.lab.pieces.values()].sort((a, b) => b.size - a.size);
  }

  private frame(tool?: Tool, at?: Point): void {
    tool?.update(FRAME, at ? pixels(at) : null);
    this.lab.physics.tools = tool?.colliders ?? [];
    this.lab.step(FRAME, true);
  }
}

const pixels = ([x, y]: Point) => ({ x: WIDTH / 2 + x, y: HEIGHT / 2 + y });

function bottom(piece: Piece): number {
  return piece.surface.position.reduce((low, y, i) => (i % 3 === 1 ? Math.min(low, y) : low), Infinity);
}

/** Mean position of the cut faces, less the parts above `top`. */
function cutFace({ state, surface }: Piece, top: number): THREE.Vector3 {
  const sum = new THREE.Vector3();
  let count = 0;
  state.shape.surface.kind.forEach((kind, v) => {
    if (kind !== 1 || surface.position[3 * v + 1]! > top) return;
    sum.add(new THREE.Vector3().fromArray(surface.position, 3 * v));
    count++;
  });
  return sum.divideScalar(count);
}

describe("dropping", () => {
  test.each(["pudding", "cube", "ring", "heart", "star", "dome", "bear", "bunny", "duck", "octopus"] as MouldId[])("a second %s lands on the first", (mould) => {
    const play = new Play(mould);
    const flavour = Object.values(FLAVOURS)[0]!;
    const height = (piece: Piece) => piece.surface.position.reduce((top, y, i) => (i % 3 === 1 ? Math.max(top, y) : top), 0);
    const alone = height(play.pieces[0]!);
    let deepest = 1;
    for (let round = 0; round < 4; round++) {
      play.lab.reset(mould, flavour);
      play.wait(1.5);
      play.lab.drop(mould, flavour);
      for (let i = 0; i < 40; i++) {
        play.wait(FRAME);
        const [a, b] = [...play.lab.pieces.keys()].map((id) => play.lab.centre(id));
        // Two solid jellies of this size can never have their centres this close.
        deepest = Math.min(deepest, a!.distanceTo(b!) / alone);
      }
    }
    expect(deepest).toBeGreaterThan(0.35);
  });
});

describe("pulling", () => {
  test.each(["pudding", "cube", "star"] as const)("a slow pull lifts the whole %s", (mould) => {
    const play = new Play(mould);
    const hand = play.swipe(createHand, [0, -120], [0, -440], 3, true);
    play.wait(1, hand, [0, -440]);
    expect(play.pieces).toHaveLength(1);
    expect(bottom(play.pieces[0]!)).toBeGreaterThan(0.15);
  });

  test.each(["pudding", "cube", "star"] as const)("a fast pull tears a chunk off the %s near the hand", (mould) => {
    const play = new Play(mould);
    play.swipe(createHand, [60, -60], [520, -330], 0.5, true);
    expect(play.pieces).toHaveLength(2);
    const [rest, chunk] = play.pieces as [Piece, Piece];
    expect(chunk.size).toBeLessThan(0.3);
    expect(bottom(rest)).toBeLessThan(0.02);
    expect(bottom(chunk)).toBeGreaterThan(0.3);
  });
});

test("the halves of a cut pudding stand apart", () => {
  const play = new Play("pudding");
  const knife = play.swipe(createKnife, [0, -230], [0, 260], 1);
  play.wait(3, knife);
  expect(play.pieces).toHaveLength(2);
  expect(play.lab.physics.weldCount).toBe(0);
  const [a, b] = play.pieces as [Piece, Piece];
  for (const top of [0.25, 9]) {
    const gap = Math.abs(cutFace(a, top).x - cutFace(b, top).x);
    expect(gap).toBeGreaterThan(0.07);
    expect(gap).toBeLessThan(0.25);
  }
});

test("a quick swipe through the jelly leaves nothing joined", () => {
  const play = new Play("cube");
  const knife = play.swipe(createKnife, [40, -230], [40, 260], 0.25);
  play.wait(2, knife);
  expect(play.pieces).toHaveLength(2);
  expect(play.lab.physics.weldCount).toBe(0);
});
