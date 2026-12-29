import earcut from "earcut";
import { clamp, Quaternion, Vector3 } from "../core/vector";

// Solids for the tools and the machine: turned, bent, cut out of a sheet or stretched along a line.

type Triple = readonly [number, number, number];
export type Spot = readonly [x: number, y: number];
/** Where a corner is, which way it faces and where it lies on a picture. */
type Corner = readonly [place: Triple, normal: Triple, uv: Spot];

export class Form {
  /** How dark each corner is, if they differ. */
  tints: Float32Array | null = null;

  /** Without an index, each three corners make a triangle. */
  constructor(readonly position: Float32Array, public normal: Float32Array, readonly uv: Float32Array, readonly index: readonly number[] | null) {}

  static of(corners: readonly Corner[], index: readonly number[] | null): Form {
    const list = (which: 0 | 1 | 2) => new Float32Array(corners.flatMap((corner) => corner[which] as readonly number[]));
    return new Form(list(0), list(1), list(2), index);
  }

  clone(): Form {
    return new Form(this.position.slice(), this.normal.slice(), this.uv, this.index);
  }

  /** Changes the place of each corner, and leaves out which way it faces. */
  bend(to: (place: Triple) => Triple): this {
    const { position: p } = this;
    for (let i = 0; i < p.length; i += 3) p.set(to([p[i]!, p[i + 1]!, p[i + 2]!]), i);
    return this;
  }
  move(x: number, y: number, z: number): this {
    return this.bend(([a, b, c]) => [a + x, b + y, c + z]);
  }
  /** Around the axis x, y or z, by radians. */
  turn(axis: 0 | 1 | 2, angle: number): this {
    const c = Math.cos(angle), s = Math.sin(angle), k = (axis + 1) % 3, l = (axis + 2) % 3;
    for (const list of [this.position, this.normal])
      for (let i = 0; i < list.length; i += 3) {
        const a = list[i + k]!, b = list[i + l]!;
        list[i + k] = c * a - s * b;
        list[i + l] = s * a + c * b;
      }
    return this;
  }
  /** Works out from the triangles which way each corner faces. */
  smooth(): this {
    this.normal = normalsOf(this.position, this.index);
    return this;
  }
  /** With three corners for each triangle, which belong to no other. */
  apart(): Form {
    const { position, normal, uv, index } = this;
    if (!index) return this;
    const pick = (list: Float32Array, size: number) => Float32Array.from({ length: size * index.length }, (_, i) => list[size * index[Math.floor(i / size)]! + (i % size)]!);
    return new Form(pick(position, 3), pick(normal, 3), pick(uv, 2), null);
  }
}

function normalsOf(p: Float32Array, index: readonly number[] | null): Float32Array {
  const out = new Float32Array(p.length), count = index ? index.length : p.length / 3, at = (i: number) => 3 * (index ? index[i]! : i);
  for (let i = 0; i < count; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    const x = p[c]! - p[b]!, y = p[c + 1]! - p[b + 1]!, z = p[c + 2]! - p[b + 2]!, u = p[a]! - p[b]!, v = p[a + 1]! - p[b + 1]!, w = p[a + 2]! - p[b + 2]!;
    for (const corner of [a, b, c]) {
      out[corner]! += y * w - z * v;
      out[corner + 1]! += z * u - x * w;
      out[corner + 2]! += x * v - y * u;
    }
  }
  const n = new Vector3();
  for (let i = 0; i < out.length; i += 3) n.fromArray(out, i).normalize().writeTo(out, i);
  return out;
}

/** Corners in rows and columns, one more of each than there are fields between them. */
function grid(rows: number, columns: number, at: (row: number, column: number) => Corner, isTurned = false): Form {
  const corners: Corner[] = [], index: number[] = [];
  for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) corners.push(at(row, column));
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const a = row * (columns + 1) + column, b = a + columns + 1, c = b + 1, d = a + 1;
      index.push(...(isTurned ? [a, d, b, d, c, b] : [a, b, d, b, c, d]));
    }
  return Form.of(corners, index);
}

export function join(forms: readonly Form[]): Form {
  const all = (pick: (form: Form) => Float32Array) => {
    const lists = forms.map(pick), whole = new Float32Array(lists.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const list of lists) whole.set(list, at), (at += list.length);
    return whole;
  };
  let from = 0;
  const index = forms.flatMap((form) => {
    const first = from, count = form.position.length / 3;
    from += count;
    return Array.from(form.index ?? Array(count).keys(), (i) => first + i);
  });
  return new Form(all(({ position }) => position), all(({ normal }) => normal), all(({ uv }) => uv), index);
}

const unit = (x: number, y: number, z: number): Triple => new Vector3(x, y, z).normalize().toArray();

/** A profile turned around the vertical. */
export function lathe(profile: readonly Spot[], around: number): Form {
  const last = profile.length - 1;
  // Across each edge of the profile.
  const edges = profile.slice(1).map(([x, y], i) => [y - profile[i]![1], profile[i]![0] - x] as const);
  const normals = profile.map((_, i) => unit((edges[i]?.[0] ?? 0) + (edges[i - 1]?.[0] ?? 0), (edges[i]?.[1] ?? 0) + (edges[i - 1]?.[1] ?? 0), 0));
  return grid(around, last, (row, i) => {
    const angle = row * (1 / around) * Math.PI * 2, sin = Math.sin(angle), cos = Math.cos(angle), [x, y] = profile[i]!, [nx, ny] = normals[i]!;
    return [[x * sin, y, x * cos], [nx * sin, ny, nx * cos], [row / around, i / last]];
  });
}

/** Upright, with its middle at 0. */
export function cylinder(top: number, bottom: number, height: number, around: number): Form {
  const angle = (i: number) => (i / around) * Math.PI * 2;
  const wall = grid(1, around, (row, i) => {
    const radius = row ? bottom : top, sin = Math.sin(angle(i)), cos = Math.cos(angle(i));
    return [[radius * sin, height / 2 - row * height, radius * cos], unit(sin, (bottom - top) / height, cos), [i / around, 1 - row]];
  });
  const lids = [1, -1].map((side) => {
    const radius = side > 0 ? top : bottom, y = (side * height) / 2;
    const corners: Corner[] = Array.from({ length: around + 1 }, (_, i) => {
      const sin = Math.sin(angle(i)), cos = Math.cos(angle(i));
      return [[radius * sin, y, radius * cos], [0, side, 0], [cos * 0.5 + 0.5, sin * 0.5 * side + 0.5]];
    });
    const index = Array.from({ length: around }, (_, i) => (side > 0 ? [i, i + 1, around + 1] : [i + 1, i, around + 1])).flat();
    return Form.of([...corners, [[0, y, 0], [0, side, 0], [0.5, 0.5]]], index);
  });
  return join([wall, ...lids]);
}

/** Upright too, with half a ball at both ends. `length` is that of the part between them, which has `middle` rows, and `caps` the rows of each end. */
export function capsule(radius: number, length: number, caps: number, around: number, middle = 1): Form {
  const rows = 2 * caps + middle, arc = (Math.PI / 2) * radius, whole = 2 * arc + length;
  return grid(rows, around, (row, i) => {
    const isTop = row > caps + middle, end = isTop ? row - caps - middle : Math.min(row, caps), angle = ((end / caps) * Math.PI) / 2, theta = (i / around) * Math.PI * 2;
    const wide = radius * (isTop ? Math.cos(angle) : Math.sin(angle)), high = row > caps && !isTop ? 0 : radius * (isTop ? Math.sin(angle) : -Math.cos(angle));
    const along = isTop ? length : (length * Math.max(0, row - caps)) / middle, x = -wide * Math.cos(theta), z = wide * Math.sin(theta), pole = row === 0 ? -0.5 : row === rows ? 0.5 : 0;
    return [[x, along - length / 2 + high, z], unit(x, high, z), [(i + pole) / around, clamp(((end / caps) * arc + (isTop ? arc : 0) + along) / whole, 0, 1)]];
  }, true);
}

/** Lies across z. */
export const rectangle = (width: number, height: number): Form => grid(1, 1, (row, column) => [[(column - 0.5) * width, (0.5 - row) * height, 0], [0, 0, 1], [column, 1 - row]]);

/** The sides of a box: the axes along its columns, its rows and away from it, and their directions. */
const SIDES = [[2, 1, 0, -1, -1, 1], [2, 1, 0, 1, -1, -1], [0, 2, 1, 1, 1, 1], [0, 2, 1, 1, -1, -1], [0, 1, 2, 1, -1, 1], [0, 1, 2, -1, -1, -1]] as const;

/** `fields` is how often it is divided along x, y and z. */
export function box(size: Triple, fields: Triple): Form {
  return join(SIDES.map(([u, v, w, right, down, out]) => grid(fields[v], fields[u], (row, column) => {
    const place = [0, 0, 0] as [number, number, number], normal = [0, 0, 0] as [number, number, number];
    place[u] = (column * (size[u] / fields[u]) - size[u] / 2) * right;
    place[v] = (row * (size[v] / fields[v]) - size[v] / 2) * down;
    place[w] = (out * size[w]) / 2;
    normal[w] = out;
    return [place, normal, [column / fields[u], 1 - row / fields[v]]];
  })));
}

/** With edges rounded over `radius` in so many steps on each side of them. */
export function roundedBox(size: Triple, steps: number, radius: number): Form {
  const fields = 2 * steps + 1, form = box([1, 1, 1], [fields, fields, fields]).apart(), { position: p, normal, uv } = form, n = new Vector3();
  const inner = size.map((side) => side / 2 - radius), arc = (Math.PI * radius) / 2;
  /** How far a corner is along an axis of a side, from 0 to 1, by the way over the round edges. `other` is the axis that does not count. */
  const along = (axis: 0 | 1 | 2, other: number, w: number, out: number): number => {
    const flat = Math.max(size[axis] - 2 * radius, 0), share = (0.5 * arc) / (arc + flat), q = [n.x, n.y, n.z];
    q[other] = 0;
    const angle = Math.acos(clamp((q[w]! * out) / Math.hypot(...q), -1, 1)), part = 1 - angle / (Math.PI / 4);
    return q[axis]! > 0 ? part * share : flat / (arc + flat) + share + share * (1 - part);
  };
  for (let i = 0; i < p.length; i += 3) {
    const signs = [0, 1, 2].map((k) => Math.sign(p[i + k]!));
    n.set(p[i]! - (signs[0]! * 0.5) / fields, p[i + 1]! - (signs[1]! * 0.5) / fields, p[i + 2]! - (signs[2]! * 0.5) / fields).normalize().writeTo(normal, i);
    [n.x, n.y, n.z].forEach((v, k) => (p[i + k] = inner[k]! * signs[k]! + v * radius));
    const [u, v, w, right, down, out] = SIDES[Math.floor((6 * i) / p.length)]!, column = along(u, v, w, out), row = along(v, u, w, out);
    uv.set([right < 0 ? column : 1 - column, down < 0 ? 1 - row : row], (2 * i) / 3);
  }
  return form;
}

/** A line through all points, as smooth as they allow: a centripetal Catmull-Rom spline. */
function curveThrough(points: readonly Vector3[], isClosed: boolean): (t: number) => Vector3 {
  const { length } = points, at = (i: number): Vector3 => {
    if (isClosed) return points[(i + length) % length]!;
    // Beyond the ends it goes on as it came.
    if (i < 0) return points[0]!.clone().multiplyScalar(2).sub(points[1]!);
    return i < length ? points[i]! : points[length - 1]!.clone().multiplyScalar(2).sub(points[length - 2]!);
  };
  return (t) => {
    const place = (isClosed ? length : length - 1) * t, from = isClosed ? Math.floor(place) : Math.min(Math.floor(place), length - 2), s = place - from;
    const [p0, p1, p2, p3] = [at(from - 1), at(from), at(from + 1), at(from + 2)] as const;
    const d0 = p0.distanceTo(p1) ** 0.5, d1 = p1.distanceTo(p2) ** 0.5, d2 = p2.distanceTo(p3) ** 0.5;
    const along = (a: number, b: number, c: number, d: number): number => {
      const leaves = ((b - a) / d0 - (c - a) / (d0 + d1) + (c - b) / d1) * d1, comes = ((c - b) / d1 - (d - b) / (d1 + d2) + (d - c) / d2) * d1;
      return b + leaves * s + (-3 * b + 3 * c - 2 * leaves - comes) * s * s + (2 * b - 2 * c + leaves + comes) * s ** 3;
    };
    return new Vector3(along(p0.x, p1.x, p2.x, p3.x), along(p0.y, p1.y, p2.y, p3.y), along(p0.z, p1.z, p2.z, p3.z));
  };
}

/** Parts in which the length of a curve is measured. */
const MEASURES = 200;

/** A round tube along a line through points, in `rows` rings with even gaps. */
export function tube(points: readonly Vector3[], isClosed: boolean, rows: number, radius: number, around: number): Form {
  const curve = curveThrough(points, isClosed), lengths = [0];
  for (let i = 1, last = curve(0); i <= MEASURES; i++) {
    const next = curve(i / MEASURES);
    lengths.push(lengths[i - 1]! + next.distanceTo(last));
    last = next;
  }
  const evenly = (share: number): number => {
    const way = share * lengths[MEASURES]!, i = Math.max(0, Math.min(MEASURES - 1, lengths.findLastIndex((length) => length <= way)));
    return (i + (way - lengths[i]!) / (lengths[i + 1]! - lengths[i]!)) / MEASURES;
  };
  const places = Array.from({ length: rows + 1 }, (_, i) => evenly(i / rows)), ways = places.map((t) => curve(Math.min(1, t + 1e-4)).sub(curve(Math.max(0, t - 1e-4))).normalize());
  // The first ring stands on the axis that the line follows least. Each next one is turned no more than the line bends.
  const { x, y, z } = ways[0]!, [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)], least = az <= Math.min(ax, ay) ? new Vector3(0, 0, 1) : ay <= ax ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const ups = [new Vector3().crossVectors(ways[0]!, new Vector3().crossVectors(ways[0]!, least).normalize())], turn = new Quaternion();
  for (let i = 1; i <= rows; i++) {
    const up = ups[i - 1]!.clone(), axis = new Vector3().crossVectors(ways[i - 1]!, ways[i]!);
    if (axis.length() > Number.EPSILON) up.applyQuaternion(turn.setFromAxisAngle(axis.normalize(), Math.acos(clamp(ways[i - 1]!.dot(ways[i]!), -1, 1))));
    ups.push(up);
  }
  if (isClosed) {
    // What the last ring is off from the first is spread over all.
    const off = Math.acos(clamp(ups[0]!.dot(ups[rows]!), -1, 1)) / rows, side = ways[0]!.dot(new Vector3().crossVectors(ups[0]!, ups[rows]!)) > 0 ? -1 : 1;
    for (let i = 1; i <= rows; i++) ups[i]!.applyQuaternion(turn.setFromAxisAngle(ways[i]!, side * off * i));
  }
  return grid(rows, around, (row, i) => {
    const ring = isClosed && row === rows ? 0 : row, up = ups[ring]!, across = new Vector3().crossVectors(ways[ring]!, up), angle = (i / around) * Math.PI * 2;
    const out = up.clone().multiplyScalar(-Math.cos(angle)).addScaledVector(across, Math.sin(angle)).normalize();
    return [curve(places[ring]!).addScaledVector(out, radius).toArray(), out.toArray(), [row / rows, i / around]];
  });
}

/** Points on a part of a circle, from one angle to another. */
export const arc = (x: number, y: number, radius: number, from: number, to: number, count: number): Spot[] =>
  Array.from({ length: count + 1 }, (_, i) => [x + radius * Math.cos(from + (i / count) * (to - from)), y + radius * Math.sin(from + (i / count) * (to - from))]);

/** Points on a bend from one point to another, which leaves towards `by` and comes from there. */
export const bow = ([ax, ay]: Spot, [bx, by]: Spot, [cx, cy]: Spot, count: number): Spot[] =>
  Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count, s = 1 - t;
    return [s * s * ax + 2 * s * t * bx + t * t * cx, s * s * ay + 2 * s * t * by + t * t * cy];
  });

const areaOf = (ring: readonly Spot[]): number => ring.reduce((sum, [x, y], i) => sum + ring.at(i - 1)![0] * y - x * ring.at(i - 1)![1], 0);
/** Without points that lie on the one before. */
const distinct = (ring: readonly Spot[]): Spot[] => ring.filter(([x, y], i) => Math.hypot(x - ring.at(i - 1)![0], y - ring.at(i - 1)![1]) > 1e-10);

/** How far each point of a ring goes when all its edges move out by 1. Sharp corners go no farther than the square root of 2. */
function spread(ring: readonly Spot[]): Spot[] {
  return ring.map(([x, y], i) => {
    const before = ring.at(i - 1)!, after = ring[(i + 1) % ring.length]!, [ax, ay] = [x - before[0], y - before[1]], [bx, by] = [after[0] - x, after[1] - y];
    const a = Math.hypot(ax, ay), b = Math.hypot(bx, by), fromX = before[0] - ay / a, fromY = before[1] + ax / a;
    const way = ((after[0] - by / b - fromX) * by - (after[1] + bx / b - fromY) * bx) / (ax * by - ay * bx);
    const dx = fromX + ax * way - x, dy = fromY + ay * way - y, square = dx * dx + dy * dy, by2 = square > 2 ? 1 / Math.sqrt(square / 2) : 1;
    return [dx * by2, dy * by2];
  });
}

interface Sheet {
  readonly depth: number;
  /** The edges are rounded over so much of the size and of the depth, in so many steps. `inset` moves the outline before that. */
  readonly bevel: { readonly size: number; readonly depth: number; readonly steps: number; readonly inset: number };
}

/** Cut out of a sheet that lies across z. Its triangles are flat and share no corners. */
export function sheet(outline: readonly Spot[], holes: readonly (readonly Spot[])[], { depth, bevel }: Sheet): Form {
  // The outline goes clockwise and the holes the other way, so that moving out is the same side for both.
  const rings = [outline, ...holes].map((ring, i) => distinct(areaOf(ring) < 0 === (i === 0) ? ring : ring.toReversed()));
  const points = rings.flat(), ways = rings.flatMap(spread), layers: (readonly [out: number, z: number])[] = [];
  for (let i = 0; i < bevel.steps; i++) {
    const angle = ((i / bevel.steps) * Math.PI) / 2;
    layers.push([bevel.size * Math.sin(angle) - bevel.inset, -bevel.depth * Math.cos(angle)]);
  }
  const front = layers.toReversed().map(([out, z]) => [out, depth - z] as const), full = bevel.size - bevel.inset;
  layers.push([full, 0], [full, depth], ...front);
  const place = (layer: number, i: number): Triple => [points[i]![0] + ways[i]![0] * layers[layer]![0], points[i]![1] + ways[i]![1] * layers[layer]![0], layers[layer]![1]];

  const starts = rings.map((_, i) => rings.slice(0, i).reduce((sum, { length }) => sum + length, 0)), last = layers.length - 1;
  const lid = earcut(points.flatMap((_, i) => place(0, i).slice(0, 2)), starts.slice(1)), corners: Corner[] = [];
  const flat = (at: Triple): Corner => [at, [0, 0, 0], [at[0], at[1]]];
  for (let i = 0; i < lid.length; i += 3) for (const k of [2, 1, 0]) corners.push(flat(place(0, lid[i + k]!)));
  for (const i of lid) corners.push(flat(place(last, i)));
  rings.forEach(({ length }, ring) => {
    for (let i = length - 1; i >= 0; i--)
      for (let layer = 0; layer < last; layer++) {
        const j = starts[ring]! + i, k = starts[ring]! + ((i + length - 1) % length);
        const [a, b, c, d] = [place(layer, j), place(layer, k), place(layer + 1, k), place(layer + 1, j)] as const, axis = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]) ? 0 : 1;
        for (const at of [a, b, d, b, c, d]) corners.push([at, [0, 0, 0], [at[axis], 1 - at[2]]]);
      }
  });
  return Form.of(corners, null).smooth();
}

/** Lets corners in the same place face the same way, but only those of triangles that meet at less than an angle. */
export function crease(form: Form, angle: number): Form {
  const flat = form.apart().smooth(), { position: p, normal: n } = flat, least = Math.cos(angle), corners = p.length / 3;
  const cell = (v: number) => Math.trunc(v * 1e4 * (1 + 1e-10)) + 32768, meets = new Map<number, number[]>();
  const names = Array.from({ length: corners }, (_, i) => (cell(p[3 * i]!) * 65536 + cell(p[3 * i + 1]!)) * 65536 + cell(p[3 * i + 2]!));
  names.forEach((name, i) => (meets.get(name) ?? meets.set(name, []).get(name)!).push(3 * i));
  const out = new Float32Array(p.length), sum = new Vector3();
  names.forEach((name, corner) => {
    const i = 3 * corner;
    sum.set(0, 0, 0);
    for (const j of meets.get(name)!) if (n[i]! * n[j]! + n[i + 1]! * n[j + 1]! + n[i + 2]! * n[j + 2]! > least) sum.set(sum.x + n[j]!, sum.y + n[j + 1]!, sum.z + n[j + 2]!);
    sum.normalize().writeTo(out, i);
  });
  flat.normal = out;
  return flat;
}

const GOLDEN = (1 + Math.sqrt(5)) / 2;
/** The corners and the sides of a solid with twenty of them. */
const TWENTY = {
  corners: [[-1, GOLDEN, 0], [1, GOLDEN, 0], [-1, -GOLDEN, 0], [1, -GOLDEN, 0], [0, -1, GOLDEN], [0, 1, GOLDEN], [0, -1, -GOLDEN], [0, 1, -GOLDEN], [GOLDEN, 0, -1], [GOLDEN, 0, 1], [-GOLDEN, 0, -1], [-GOLDEN, 0, 1]] as const,
  sides: [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]] as const,
};

/** A ball with a radius of 1, whose triangles are about equal. `fields` is how often each edge of the twenty sides is divided. */
export function ball(fields: number): { readonly position: Float32Array; readonly index: readonly number[] } {
  const places: number[] = [], index: number[] = [], known = new Map<string, number>();
  const add = (at: Vector3): void => {
    const place = [...at.clone().normalize()], name = place.map((v) => Math.trunc(Math.fround(v) * 1e4 + 0.5)).join();
    if (!known.has(name)) known.set(name, known.size), places.push(...place);
    index.push(known.get(name)!);
  };
  for (const side of TWENTY.sides) {
    const [a, b, c] = side.map((i) => new Vector3(...TWENTY.corners[i]!)) as [Vector3, Vector3, Vector3];
    const at = (row: number, i: number): Vector3 => {
      const from = a.clone().lerp(c, row / fields);
      return row === fields ? from : from.lerp(b.clone().lerp(c, row / fields), i / (fields - row));
    };
    for (let row = 0; row < fields; row++)
      for (let i = 0; i < fields - row; i++) {
        for (const corner of [at(row, i + 1), at(row + 1, i), at(row, i)]) add(corner);
        if (i + 1 < fields - row) for (const corner of [at(row, i + 1), at(row + 1, i + 1), at(row + 1, i)]) add(corner);
      }
  }
  return { position: new Float32Array(places), index };
}
