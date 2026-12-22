import * as THREE from "three";
import type { Drops } from "../liquid";
import { MOST } from "../liquid/loose";
import { jellyGeometry } from "./jellyGeometry";

/** Edge of the cells in which the surface is looked for, and how many there can be along x, y and z. */
const CELL = 0.036;
const SIZE = [176, 72, 176] as const;
const MOST_VERTICES = 40000;
/** How far the kernel of a particle reaches, in radii of a drop of its volume, and the value of the field at the surface. */
const WIDE = 3, SURFACE = 0.62;
/** How much of the way to the middle of its neighbours a particle is moved, and how round it stays at least. */
const SMOOTH = 0.75, ROUND = 0.1, ROUNDEST = 4.5e-4;
/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;

const [NX, NY, NZ] = SIZE, UP = NX, IN = NX * NY;

/**
 * The surface of loose liquid as a mesh. Each particle adds a kernel to a field, stretched along its neighbours
 * (Yu and Turk, 2013), so that sheets are flat and threads even. Surface nets make the mesh.
 */
export class Skin {
  readonly mesh: THREE.Mesh;
  readonly bounds = new THREE.Box3();
  private readonly position = new Float32Array(3 * MOST_VERTICES);
  private readonly normal = new Float32Array(3 * MOST_VERTICES);
  private readonly rest = new Float32Array(3 * MOST_VERTICES);
  private readonly code = new Float32Array(MOST_VERTICES);
  private readonly indices = new Uint32Array(6 * MOST_VERTICES);
  private readonly field = new Float32Array(NX * NY * NZ);
  private readonly vertexOf = new Int32Array(NX * NY * NZ);
  /** Cells with anything in them. */
  private readonly used = new Int32Array(NX * NY * NZ);
  private readonly middle = new Float32Array(3 * MOST);
  private readonly spread = new Float32Array(6 * MOST);
  private readonly sum = new Float32Array(MOST);
  private vertices = 0;
  private count = 0;

  /** `media` gives the number among the MEDIA for each liquid. */
  constructor(private readonly media: readonly number[]) {
    this.mesh = new THREE.Mesh(jellyGeometry(this.position, this.normal, this.rest, this.code, new Float32Array(MOST_VERTICES).fill(1), this.indices));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Returns whether there is or was anything to see. */
  show(loose: Drops): boolean {
    const before = this.mesh.visible;
    this.vertices = this.count = 0;
    this.bounds.makeEmpty();
    if (loose.count > 0) {
      this.shape(loose);
      for (const kind of new Set(loose.kind.subarray(0, loose.count))) this.wrap(loose, kind);
    }
    this.mesh.visible = this.count > 0;
    if (!this.mesh.visible) return before;
    const { geometry } = this.mesh;
    geometry.setDrawRange(0, this.count);
    for (const name of ["position", "normal", "rest", "code"]) {
      const attribute = geometry.attributes[name] as THREE.BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.vertices * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    geometry.index!.clearUpdateRanges();
    geometry.index!.addUpdateRange(0, this.count);
    geometry.index!.needsUpdate = true;
    return true;
  }

  /** Finds the smoothed place of each particle and how its neighbours lie around it. */
  private shape({ count, place, pairs, pair, close, kind }: Drops): void {
    const { middle, spread, sum } = this;
    middle.fill(0, 0, 3 * count);
    sum.fill(0, 0, count);
    for (let p = 0; p < pairs; p++) {
      const i = pair[2 * p]!, j = pair[2 * p + 1]!, w = close[p]!;
      if (kind[i] !== kind[j]) continue;
      for (let k = 0; k < 3; k++) middle[3 * i + k]! += w * place[3 * j + k]!, middle[3 * j + k]! += w * place[3 * i + k]!;
      sum[i]! += w, sum[j]! += w;
    }
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++) middle[3 * i + k] = (middle[3 * i + k]! + 0.6 * place[3 * i + k]!) / (sum[i]! + 0.6);
    spread.fill(0, 0, 6 * count);
    const add = (i: number, j: number, w: number) => {
      const x = place[3 * j]! - middle[3 * i]!, y = place[3 * j + 1]! - middle[3 * i + 1]!, z = place[3 * j + 2]! - middle[3 * i + 2]!, a = 6 * i;
      spread[a]! += w * x * x, spread[a + 1]! += w * y * y, spread[a + 2]! += w * z * z;
      spread[a + 3]! += w * x * y, spread[a + 4]! += w * y * z, spread[a + 5]! += w * z * x;
    };
    for (let p = 0; p < pairs; p++) {
      const i = pair[2 * p]!, j = pair[2 * p + 1]!;
      if (kind[i] === kind[j]) add(i, j, close[p]!), add(j, i, close[p]!);
    }
    for (let i = 0; i < count; i++) {
      add(i, i, 0.6);
      const a = 6 * i, all = sum[i]! + 0.6;
      for (let k = 0; k < 6; k++) spread[a + k]! /= all;
      const round = ROUND * (spread[a]! + spread[a + 1]! + spread[a + 2]!) + ROUNDEST;
      for (let k = 0; k < 3; k++) {
        spread[a + k]! += round;
        middle[3 * i + k] = place[3 * i + k]! + SMOOTH * (middle[3 * i + k]! - place[3 * i + k]!);
      }
    }
  }

  private wrap(loose: Drops, kind: number): void {
    const { field, vertexOf, used, middle, spread } = this, { count, volume, wall } = loose;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < count; i++) {
      if (loose.kind[i] !== kind) continue;
      x0 = Math.min(x0, middle[3 * i]!), y0 = Math.min(y0, middle[3 * i + 1]!), z0 = Math.min(z0, middle[3 * i + 2]!);
      x1 = Math.max(x1, middle[3 * i]!), z1 = Math.max(z1, middle[3 * i + 2]!);
    }
    // Far splashes that do not fit are left out. The grid never moves by a part of a cell, or the surface would shimmer.
    const from = (low: number, high: number, cells: number) => Math.floor((high - low + 12 * CELL > cells * CELL ? (low + high - cells * CELL) / 2 : low - 6 * CELL) / CELL);
    const ox = from(x0, x1, NX), oy = Math.floor(y0 / CELL) - 6, oz = from(z0, z1, NZ);
    let cells = 0;
    for (let i = 0; i < count; i++) {
      if (loose.kind[i] !== kind) continue;
      const a = 6 * i, xx = spread[a]!, yy = spread[a + 1]!, zz = spread[a + 2]!, xy = spread[a + 3]!, yz = spread[a + 4]!, zx = spread[a + 5]!;
      const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * zx) + zx * (xy * yz - yy * zx), scale = Math.cbrt(det);
      const reach = WIDE * Math.cbrt(0.2387 * volume[i]!), part = scale / det / reach ** 2;
      // The inverse of the spread, of which the ellipsoid has the volume of a ball.
      const ixx = (yy * zz - yz * yz) * part, iyy = (xx * zz - zx * zx) * part, izz = (xx * yy - xy * xy) * part;
      const ixy = (yz * zx - xy * zz) * part, iyz = (xy * zx - xx * yz) * part, izx = (xy * yz - yy * zx) * part;
      const hx = reach * Math.sqrt(xx / scale), hy = reach * Math.sqrt(yy / scale), hz = reach * Math.sqrt(zz / scale);
      const mx = middle[3 * i]! / CELL - ox, my = middle[3 * i + 1]! / CELL - oy, mz = middle[3 * i + 2]! / CELL - oz;
      const nx = wall[4 * i]!, ny = wall[4 * i + 1]!, nz = wall[4 * i + 2]!, walled = nx !== 0 || ny !== 0 || nz !== 0;
      const ax = Math.max(1, Math.ceil(mx - hx / CELL)), bx = Math.min(NX - 3, Math.floor(mx + hx / CELL));
      const ay = Math.max(1, Math.ceil(my - hy / CELL)), by = Math.min(NY - 3, Math.floor(my + hy / CELL));
      const az = Math.max(1, Math.ceil(mz - hz / CELL)), bz = Math.min(NZ - 3, Math.floor(mz + hz / CELL));
      for (let z = az; z <= bz; z++)
        for (let y = ay; y <= by; y++)
          for (let x = ax; x <= bx; x++) {
            const dx = (x - mx) * CELL, dy = (y - my) * CELL, dz = (z - mz) * CELL;
            const square = ixx * dx * dx + iyy * dy * dy + izz * dz * dz + 2 * (ixy * dx * dy + iyz * dy * dz + izx * dz * dx);
            if (square >= 1) continue;
            let value = (1 - square) ** 3;
            if (walled) {
              // It ends at the wall, or the jelly behind it would be drawn wrongly.
              const off = (nx * (x + ox) + ny * (y + oy) + nz * (z + oz)) * CELL - wall[4 * i + 3]!;
              value *= Math.min(1, Math.max(0, off / CELL));
            }
            const c = x + UP * y + IN * z;
            if (field[c] === 0 && value > 0) used[cells++] = c;
            field[c]! += value;
          }
    }
    this.net(cells, ox, oy, oz, 1 + DROP + 4 * this.media[kind]!);
    for (let i = 0; i < cells; i++) {
      const c = used[i]!;
      field[c] = 0;
      for (const d of [0, 1, UP, UP + 1, IN, IN + 1, IN + UP, IN + UP + 1]) vertexOf[c - d] = 0;
    }
  }

  /** Puts a vertex into each cell with a surface, and a face through each edge that crosses it. */
  private net(cells: number, ox: number, oy: number, oz: number, code: number): void {
    const { field, vertexOf, used, position, normal, rest, indices, bounds } = this, p = new THREE.Vector3();
    const vertexIn = (c: number): number => {
      const known = vertexOf[c]!;
      if (known !== 0) return known - 1;
      if (this.vertices >= MOST_VERTICES) return -1;
      let sx = 0, sy = 0, sz = 0, crossings = 0;
      const f = (d: number) => field[c + d]! - SURFACE;
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          let a = f(UP * i + IN * j), b = f(1 + UP * i + IN * j);
          if (a > 0 !== b > 0) sx += a / (a - b), sy += i, sz += j, crossings++;
          a = f(i + IN * j), b = f(UP + i + IN * j);
          if (a > 0 !== b > 0) sx += i, sy += a / (a - b), sz += j, crossings++;
          a = f(i + UP * j), b = f(IN + i + UP * j);
          if (a > 0 !== b > 0) sx += i, sy += j, sz += a / (a - b), crossings++;
        }
      const x = sx / crossings, y = sy / crossings, z = sz / crossings, v = this.vertices++;
      const mix = (d: number, e: number, g: number, u: number, w: number) =>
        ((field[c + d]! - field[c]!) * (1 - u) + (field[c + d + e]! - field[c + e]!) * u) * (1 - w) + ((field[c + d + g]! - field[c + g]!) * (1 - u) + (field[c + d + e + g]! - field[c + e + g]!) * u) * w;
      const gx = -mix(1, UP, IN, y, z), gy = -mix(UP, 1, IN, x, z), gz = -mix(IN, 1, UP, x, y), long = Math.hypot(gx, gy, gz) || 1;
      const cx = c % NX, cy = Math.floor(c / UP) % NY, cz = Math.floor(c / IN);
      p.set((cx + x + ox) * CELL, Math.max(0.002, (cy + y + oy) * CELL), (cz + z + oz) * CELL);
      p.toArray(position, 3 * v);
      p.toArray(rest, 3 * v);
      normal[3 * v] = gx / long, normal[3 * v + 1] = gy / long, normal[3 * v + 2] = gz / long;
      this.code[v] = code;
      bounds.expandByPoint(p);
      vertexOf[c] = v + 1;
      return v;
    };
    const face = (a: number, b: number, c: number, d: number, flip: boolean) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      for (const v of flip ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) indices[this.count++] = v;
    };
    for (let i = 0; i < cells; i++) {
      const c = used[i]!, inside = field[c]! > SURFACE;
      if (inside !== field[c + 1]! > SURFACE) face(vertexIn(c), vertexIn(c - UP), vertexIn(c - UP - IN), vertexIn(c - IN), inside);
      if (inside !== field[c + UP]! > SURFACE) face(vertexIn(c), vertexIn(c - IN), vertexIn(c - IN - 1), vertexIn(c - 1), inside);
      if (inside !== field[c + IN]! > SURFACE) face(vertexIn(c), vertexIn(c - 1), vertexIn(c - 1 - UP), vertexIn(c - UP), inside);
      // The cell before it may have nothing in it, and then would not be asked.
      if (inside && field[c - 1] === 0) face(vertexIn(c - 1), vertexIn(c - 1 - UP), vertexIn(c - 1 - UP - IN), vertexIn(c - 1 - IN), false);
      if (inside && field[c - UP] === 0) face(vertexIn(c - UP), vertexIn(c - UP - IN), vertexIn(c - UP - IN - 1), vertexIn(c - UP - 1), false);
      if (inside && field[c - IN] === 0) face(vertexIn(c - IN), vertexIn(c - IN - 1), vertexIn(c - IN - 1 - UP), vertexIn(c - IN - UP), false);
    }
  }
}
