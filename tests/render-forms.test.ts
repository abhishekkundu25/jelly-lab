import { describe, expect, test } from "vitest";
import { Vector3 } from "../src/core/vector.ts";
import { arc, ball, bow, box, capsule, crease, cylinder, Form, join, lathe, rectangle, roundedBox, sheet, tube, type Spot } from "../src/render/forms.ts";

const corner = (list: Float32Array, i: number) => new Vector3().fromArray(list, 3 * i);
/** What a solid holds, which is only right when no side is missing or turned inside out. */
function volume(form: Form): number {
  const { position } = form.apart();
  let sum = 0;
  for (let i = 0; i < position.length / 3; i += 3) sum += corner(position, i).dot(corner(position, i + 1).cross(corner(position, i + 2))) / 6;
  return sum;
}
/** Whether each edge is there once in both directions, wherever its corners stand in the list. */
function isClosed(form: Form): boolean {
  const { position } = form.apart(), edges = new Map<string, number>(), name = (i: number) => [...corner(position, i)].map((v) => Math.round(v * 1e5) + 0).join();
  for (let i = 0; i < position.length / 3; i += 3) {
    const names = [0, 1, 2].map((k) => name(i + k));
    if (new Set(names).size < 3) continue;
    names.forEach((from, k) => {
      const to = names[(k + 1) % 3]!, [edge, way] = from < to ? [`${from} ${to}`, 1] : [`${to} ${from}`, -1];
      edges.set(edge, (edges.get(edge) ?? 0) + way);
    });
  }
  return [...edges.values()].every((sum) => sum === 0);
}
/** Whether all corners face away from the triangles that they belong to. */
function facesOut(form: Form): boolean {
  const { position: p, normal } = form.apart(), n = new Vector3();
  for (let i = 0; i < p.length / 3; i += 3) {
    n.crossVectors(corner(p, i + 1).sub(corner(p, i)), corner(p, i + 2).sub(corner(p, i)));
    if (n.length() < 1e-9) continue;
    for (let k = 0; k < 3; k++) if (n.dot(corner(normal, i + k)) <= 0 || Math.abs(corner(normal, i + k).length() - 1) > 1e-5) return false;
  }
  return true;
}

const square: Spot[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]], round = arc(0, 0, 0.5, 0, 2 * Math.PI, 64);
const flat = { size: 0.02, depth: 0.02, steps: 3, inset: 0.02 };
const ring = Array.from({ length: 24 }, (_, i) => new Vector3(2 * Math.cos((i * Math.PI) / 12), 0, 2 * Math.sin((i * Math.PI) / 12)));
const solids: Record<string, readonly [form: Form, volume: number]> = {
  "a cone without its tip": [cylinder(1, 2, 3, 96), 7 * Math.PI],
  "a capsule": [capsule(1, 2, 24, 96), (4 / 3 + 2) * Math.PI],
  "a capsule with more rows": [capsule(1, 2, 24, 96, 9), (4 / 3 + 2) * Math.PI],
  "a box": [box([1, 2, 3], [3, 2, 1]), 6],
  "a box with round edges": [roundedBox([1, 2, 3], 4, 1e-3), 6],
  "a turned profile": [lathe([[0, 0], [1, 0], [1, 2], [0, 2]], 96), 2 * Math.PI],
  "a ring": [tube(ring, true, 96, 0.5, 48), 2 * Math.PI ** 2 * 2 * 0.25],
  "a plate": [sheet(square, [], { depth: 0.5, bevel: flat }), 2.1],
  "a plate that was drawn the other way round": [sheet(square.toReversed(), [], { depth: 0.5, bevel: flat }), 2.1],
  "a plate with a hole": [sheet(square, [round], { depth: 0.5, bevel: flat }), 0.54 * (4 - Math.PI / 4)],
  "a ball": [new Form(ball(12).position, ball(12).position, new Float32Array(), ball(12).index), (4 / 3) * Math.PI],
};

describe("solids for the tools", () => {
  for (const [name, [form, holds]] of Object.entries(solids)) {
    test(`${name} is closed, faces outwards and holds as much as it should`, () => {
      expect(isClosed(form)).toBe(true);
      expect(facesOut(form)).toBe(true);
      expect(volume(form) / holds).toBeGreaterThan(0.97);
      expect(volume(form) / holds).toBeLessThan(1.03);
    });
  }

  test("they can be moved, turned and joined", () => {
    const form = join([cylinder(1, 1, 1, 12).turn(0, 1).turn(1, 2).turn(2, 3).move(3, 4, 5), box([1, 1, 1], [1, 1, 1])]);
    expect(isClosed(form)).toBe(true);
    expect(facesOut(form)).toBe(true);
    expect(volume(form)).toBeCloseTo(1 + volume(cylinder(1, 1, 1, 12)), 5);
  });

  test("an edge stays sharp where its sides meet at a wide angle, and is smooth elsewhere", () => {
    const { position, normal } = crease(cylinder(1, 1, 2, 48), 0.6);
    for (let i = 0; i < position.length; i += 3) {
      const isLid = Math.abs(normal[i + 1]!) > 0.5;
      if (isLid) expect(Math.abs(normal[i + 1]!)).toBeCloseTo(1, 6);
      else expect(normal[i]! * position[i]! + normal[i + 2]! * position[i + 2]!).toBeCloseTo(1, 3);
    }
  });

  test("a bow leaves and comes as it is told", () => {
    const points = bow([0, 0], [1, 0], [1, 1], 64), [, first] = points, last = points.at(-2)!;
    expect(points.at(-1)).toEqual([1, 1]);
    expect(first![1] / first![0]).toBeLessThan(0.02);
    expect((1 - last[0]) / (1 - last[1])).toBeLessThan(0.02);
  });

  test("a rectangle shows its picture upright", () => {
    const { position, uv } = rectangle(2, 1);
    for (let i = 0; i < 4; i++) expect([position[3 * i]! / 2 + 0.5, position[3 * i + 1]! + 0.5]).toEqual([uv[2 * i], uv[2 * i + 1]]);
  });
});
