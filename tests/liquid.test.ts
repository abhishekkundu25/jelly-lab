import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Lab, type Piece } from "../src/app/lab.ts";
import { View } from "../src/app/view.ts";
import type { MouldId, Vec3 } from "../src/core/types.ts";
import { CORES, coreField } from "../src/geometry/core.ts";
import { createFilled, createMould } from "../src/geometry/index.ts";
import { thicknessOf } from "../src/liquid/kinds.ts";
import { Puddle } from "../src/liquid/puddle.ts";
import { FLAVOURS, LIQUIDS } from "../src/render/index.ts";

const FRAME = 1 / 60;
const MOULDS = Object.keys(CORES) as MouldId[];
const [flavour] = FLAVOURS, [liquid] = LIQUIDS;

/** A filled jelly that has come to rest. */
function filled(mould: MouldId): Lab {
  const silent = new Proxy({}, { get: () => () => {} }) as never;
  const canvas = { clientWidth: 1440, clientHeight: 900, getBoundingClientRect: () => ({ left: 0, bottom: 900 }) } as HTMLCanvasElement;
  const lab = new Lab(silent, silent, new View(new THREE.PerspectiveCamera(28, 1.6, 0.1, 100), canvas));
  Object.assign(lab.physics.material, { firmness: 0.415, damping: 0.247 });
  lab.fill(liquid!);
  lab.reset(mould, flavour!);
  run(lab, 1.5);
  return lab;
}

function run(lab: Lab, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / FRAME); i++) lab.step(FRAME, false);
}

function only(lab: Lab): Piece {
  expect(lab.pieces.size).toBe(1);
  return [...lab.pieces.values()][0]!;
}

const cut = (lab: Lab, id: number, origin: Vec3, normal: Vec3) => lab.cut(id, { origin, normal, roughness: 0, seed: 1 }, false).map(({ state }) => state.id);
/** Cuts a jelly level and takes the upper part away. Returns the lower one. */
function behead(lab: Lab, height: number): number {
  const [low, high] = cut(lab, only(lab).state.id, [0, height, 0], [0, 1, 0]).sort((a, b) => lab.centre(a).y - lab.centre(b).y);
  lab.remove(high!);
  return low!;
}
/** Moves a piece at once. */
function shift(lab: Lab, id: number, by: Vec3): void {
  const { position } = lab.pieces.get(id)!.state;
  for (let i = 0; i < position.length; i++) position[i]! += by[i % 3]!;
}

describe.each(MOULDS)("a filled %s", (mould) => {
  test("looks like a solid one from outside", () => {
    expect(createFilled(mould).surface).toBe(createMould(mould).surface);
  });

  test("has a wall all around the liquid", () => {
    const inside = coreField(CORES[mould]), skin = createFilled(mould).surface.rest;
    for (let i = 0; i < skin.length; i += 3) expect(inside(skin[i]!, skin[i + 1]!, skin[i + 2]!)).toBeGreaterThan(0.05);
  });

  test("keeps all its liquid while it is whole, and comes to rest", () => {
    const { liquids } = filled(mould), all = liquids.volume;
    expect(all).toBeGreaterThan(0.05);
    expect(liquids.loose.count).toBe(0);
    expect(liquids.puddle.volume).toBe(0);
  });
});

test("without its top it is a cup that stays full", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume, cup = behead(lab, 1.05);
  expect(liquids.volumeIn(cup)).toBeGreaterThan(0.97 * all);
  run(lab, 4);
  expect(liquids.volumeIn(cup)).toBeGreaterThan(0.97 * all);
  expect(liquids.moves).toBe(false);
});

test("a cut below the surface shares the liquid, and only what was above it goes", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume, [a, b] = cut(lab, only(lab).state.id, [0, 0.6, 0], [0, 1, 0]);
  expect(liquids.volumeIn(a!) + liquids.volumeIn(b!)).toBeCloseTo(all, 6);
  for (const id of [a!, b!]) expect(liquids.volumeIn(id)).toBeGreaterThan(0.3 * all);
});

test("two halves that stay together lose nothing and come to rest", () => {
  const lab = filled("pudding"), { liquids } = lab, all = liquids.volume;
  const ids = cut(lab, only(lab).state.id, [0, 0.4, 0], [1, 0, 0]);
  run(lab, 4);
  expect(ids.reduce((sum, id) => sum + liquids.volumeIn(id), 0)).toBeGreaterThan(0.97 * all);
  expect(liquids.moves).toBe(false);
});

test("two halves apart run out to the lowest edge, thickly, onto the table", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume;
  const ids = cut(lab, only(lab).state.id, [0, 0.6, 0], [1, 0, 0]);
  for (const id of ids) shift(lab, id, [0.5 * Math.sign(lab.centre(id).x), 0, 0]);
  const inside = () => ids.reduce((sum, id) => sum + liquids.volumeIn(id), 0);
  run(lab, 0.1);
  expect(liquids.loose.count).toBeGreaterThan(1);
  run(lab, 0.15);
  expect(inside()).toBeGreaterThan(0.6 * all);
  let last = inside();
  for (let i = 0; i < 24; i++) {
    run(lab, 0.5);
    expect(liquids.volume).toBeCloseTo(all, 4);
    expect(inside()).toBeLessThan(last + 1e-3);
    last = inside();
  }
  expect(last).toBeLessThan(0.4 * all);
  expect(liquids.puddle.volume).toBeGreaterThan(0.6 * all);
});

test("a rewind puts the liquid back", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume, { id } = only(lab).state;
  for (const half of cut(lab, id, [0, 0.6, 0], [1, 0, 0])) shift(lab, half, [0.5 * Math.sign(lab.centre(half).x), 0, 0]);
  run(lab, 2);
  expect(liquids.puddle.volume).toBeGreaterThan(0.1 * all);
  while (lab.rewind(FRAME) > 0);
  expect(only(lab).state.id).toBe(id);
  expect(liquids.volumeIn(id)).toBeCloseTo(all, 6);
  expect(liquids.puddle.volume).toBe(0);
  lab.resume();
  run(lab, 1);
  expect(liquids.volumeIn(id)).toBeCloseTo(all, 6);
});

test("a blow throws a part of the liquid out, and all of it comes down", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume, { id } = only(lab).state;
  lab.burst(id, 0.4, 1.4);
  expect(liquids.volumeIn(id)).toBeCloseTo(0.6 * all, 6);
  run(lab, 4);
  expect(liquids.loose.count).toBe(0);
  expect(liquids.volume).toBeCloseTo(all, 4);
});

test("without gravity nothing runs out", () => {
  const lab = filled("cube"), { liquids } = lab, all = liquids.volume;
  lab.physics.gravity = 0;
  const ids = cut(lab, only(lab).state.id, [0, 0.6, 0], [1, 0, 0]);
  for (const id of ids) shift(lab, id, [0.5 * Math.sign(lab.centre(id).x), 0, 0]);
  run(lab, 1);
  expect(ids.reduce((sum, id) => sum + liquids.volumeIn(id), 0)).toBeCloseTo(all, 6);
});

test("filled jellies stack without falling into each other", () => {
  const lab = filled("cube");
  lab.drop("cube", flavour!);
  run(lab, 1.5);
  const [low, high] = [...lab.pieces.keys()].map((id) => lab.centre(id));
  expect(low!.distanceTo(high!)).toBeGreaterThan(0.8);
  for (const { state } of lab.pieces.values()) expect(state.position.every(Number.isFinite)).toBe(true);
});

describe("a puddle", () => {
  const kinds = LIQUIDS.map(({ id }) => thicknessOf(id));

  test.each(LIQUIDS.map(({ id }, kind) => [id, kind] as const))("of %s spreads, keeps its volume and stops", (_, kind) => {
    const puddle = new Puddle(kinds);
    puddle.add(kind, 0.3, -0.2, 0.2, 0.2);
    const deep = puddle.depthAt(0.3, -0.2);
    for (let i = 0; i < 60 * 60 && puddle.moves; i++) puddle.update(FRAME);
    expect(puddle.moves).toBe(false);
    expect(puddle.depthAt(0.3, -0.2)).toBeLessThan(0.4 * deep);
    expect(puddle.volume).toBeCloseTo(0.2, 4);
  });

  test("spreads as far along the grid as across it", () => {
    const puddle = new Puddle(kinds);
    for (let i = 0; i < 120; i++) puddle.add(0, 0, 0, 0.25 / 120, 0.12), puddle.update(FRAME);
    for (let i = 0; i < 300; i++) puddle.update(FRAME);
    const reach = Array.from({ length: 16 }, (_, k) => {
      let r = 0;
      while (puddle.depthAt(r * Math.cos((Math.PI * k) / 8), r * Math.sin((Math.PI * k) / 8)) > 0.01) r += 0.01;
      return r;
    });
    expect(Math.min(...reach)).toBeGreaterThan(0.85 * Math.max(...reach));
  });

  test("goes around a jelly, not into it", () => {
    const puddle = new Puddle(kinds), wall: number[] = [];
    for (let z = -3; z < 3; z += 0.03) for (let x = 0.5; x < 0.8; x += 0.03) wall.push(x, 0, z);
    puddle.block(Float32Array.from(wall));
    puddle.add(2, 0, 0, 0.3, 0.2);
    for (let i = 0; i < 300; i++) puddle.update(FRAME);
    expect(puddle.depthAt(0.4, 0)).toBeGreaterThan(0.01);
    expect(puddle.depthAt(0.65, 0)).toBe(0);
    expect(puddle.depthAt(1, 0)).toBe(0);
  });

  test("comes back from a snapshot", () => {
    const puddle = new Puddle(kinds);
    puddle.add(0, 0, 0, 0.1, 0.2);
    puddle.add(2, 0.3, 0, 0.05, 0.2);
    const shot = puddle.save(), { depths } = shot;
    expect(shot.kinds).toEqual([0, 2]);
    for (let i = 0; i < 60; i++) puddle.update(FRAME);
    puddle.add(1, 1, 1, 0.1, 0.2);
    puddle.load(shot);
    puddle.version++;
    expect(puddle.save()).toMatchObject({ kinds: [0, 2], depths });
    expect(puddle.volume).toBeCloseTo(0.15, 5);
    expect(puddle.depthAt(1, 1)).toBe(0);
  });
});
