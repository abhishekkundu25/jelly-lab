import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Lab, type Piece } from "../src/app/lab.ts";
import { View } from "../src/app/view.ts";
import type { MouldId } from "../src/core/types.ts";
import { CORES, coreField } from "../src/geometry/core.ts";
import { createFilled, createMould } from "../src/geometry/index.ts";
import { FLAVOURS, LIQUIDS } from "../src/render/index.ts";

const FRAME = 1 / 60;
const MOULDS = Object.keys(CORES) as MouldId[];
const [flavour] = FLAVOURS, [liquid] = LIQUIDS;

function createLab() {
  const spilt: string[] = [];
  const stage = new Proxy({}, { get: (_, name) => (name === "spill" ? (...args: unknown[]) => spilt.push((args[3] as { id: string }).id) : () => {}) }) as never;
  const silent = new Proxy({}, { get: () => () => {} }) as never;
  const canvas = { clientWidth: 1440, clientHeight: 900, getBoundingClientRect: () => ({ left: 0, bottom: 900 }) } as HTMLCanvasElement;
  const lab = new Lab(stage, silent, new View(new THREE.PerspectiveCamera(28, 1.6, 0.1, 100), canvas));
  lab.fill(liquid!);
  return { lab, spilt };
}

function run(lab: Lab, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / FRAME); i++) lab.step(FRAME, false);
}

const only = (lab: Lab): Piece => {
  expect(lab.pieces.size).toBe(1);
  return [...lab.pieces.values()][0]!;
};

describe.each(MOULDS)("a filled %s", (mould) => {
  const filled = createFilled(mould), { hollow, sourceNode } = filled.core!;

  test("looks like a solid one from outside", () => {
    expect(filled.surface).toBe(createMould(mould).surface);
  });

  test("becomes its shell without moving a node", () => {
    expect(sourceNode).toHaveLength(hollow.lattice.nodeRest.length / 3);
    sourceNode.forEach((from, node) => {
      for (let k = 0; k < 3; k++) expect(hollow.lattice.nodeRest[3 * node + k]).toBe(filled.lattice.nodeRest[3 * from + k]);
    });
  });

  test("has room for the liquid and a wall all around it", () => {
    const share = 1 - hollow.volume / createMould(mould).volume;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.35);
    const inside = coreField(CORES[mould]), skin = filled.surface.rest;
    for (let i = 0; i < skin.length; i += 3) expect(inside(skin[i]!, skin[i + 1]!, skin[i + 2]!)).toBeGreaterThan(0.05);
  });
});

test("a cut lets the liquid out once, and a rewind puts it back", () => {
  const { lab, spilt } = createLab();
  lab.reset("pudding", flavour!);
  run(lab, 1.5);
  const whole = only(lab);
  expect(whole.filling).toBe(liquid);
  const cut = (id: number, x: number) => lab.cut(id, { origin: [x, 0.4, 0], normal: [1, 0, 0], roughness: 0, seed: 1 }, false);

  expect(cut(whole.state.id, 40)).toEqual([]);
  expect(only(lab)).toBe(whole);
  expect(spilt).toEqual([]);

  const halves = cut(whole.state.id, 0);
  expect(halves).toHaveLength(2);
  expect(halves.map((half) => half.filling)).toEqual([null, null]);
  expect(halves[0]!.size + halves[1]!.size).toBeCloseTo(1, 1);
  for (const half of halves) cut(half.state.id, 0.3);
  expect(lab.pieces.size).toBeGreaterThan(2);
  expect(spilt).toEqual([liquid!.id]);

  run(lab, 1);
  while (lab.rewind(FRAME) > 0);
  expect(only(lab)).toBe(whole);
  lab.resume();
  run(lab, 1);
  expect(only(lab).filling).toBe(liquid);
  expect(lab.centre(whole.state.id).y).toBeGreaterThan(0.2);
});

test("opening a moving jelly changes neither its place nor its speed", () => {
  const { lab } = createLab();
  lab.reset("bear", flavour!);
  run(lab, 0.4);
  const { state } = only(lab), { sourceNode } = state.shape.core!;
  const position = state.position.slice(), velocity = state.velocity.slice();
  const shell = lab.open(state.id)!;
  sourceNode.forEach((from, node) => {
    for (let k = 0; k < 3; k++) {
      expect(shell.state.position[3 * node + k]).toBe(position[3 * from + k]);
      expect(shell.state.velocity[3 * node + k]).toBe(velocity[3 * from + k]);
    }
  });
});

test("filled jellies stack without falling into each other", () => {
  const { lab } = createLab();
  lab.reset("cube", flavour!);
  run(lab, 1);
  lab.drop("cube", flavour!);
  run(lab, 1.5);
  const [low, high] = [...lab.pieces.keys()].map((id) => lab.centre(id));
  expect(low!.distanceTo(high!)).toBeGreaterThan(0.8);
  for (const { state } of lab.pieces.values()) expect(state.position.every(Number.isFinite)).toBe(true);
});
