import * as THREE from "three";
import { CORES, coreField } from "../geometry/core";
import type { Loose } from "./loose";
import type { Pocket, Pose } from "./pocket";
import { aboveSurface, type Surface } from "./air";

/** Edge of the cells, and how far the kernel of a particle reaches. */
const CELL = 0.08, WIDE = 0.14;
/** The integral of (1 - r²)³ over a ball of radius 1. */
const KERNEL = 0.6383;
/** Less of the kernel than this inside the pocket tells nothing about the liquid there. */
const LEAST = 0.35;
/** Cells around the pocket. The outermost are only ever read together with one inside. */
const MARGIN = 1.5;

/**
 * Which part of an open pocket is full of particles, on a grid in the space of the piece at rest. The shaders show it
 * from this, because a mesh inside jelly would hide the jelly behind it.
 */
export class Inside {
  readonly cell = CELL;
  /** The place of the first corner of the grid, and how many it has along x, y and z. */
  readonly from: THREE.Vector3;
  readonly size: readonly [number, number, number];
  /** How much of the room at each corner is liquid: 0 to 1, with the surface at 0.5. */
  readonly share: Float32Array;
  /** The share when the particles were last there. */
  private readonly before: Float32Array;
  /** 1 over how much of the kernel there lies in the pocket, or 0 where that is too little. */
  private readonly room: Float32Array;
  /** For each corner outside the pocket: its number, how many follow, and those of the corners next to it. */
  private readonly borders: readonly number[];
  /** Grows with every change. */
  version = 0;

  constructor(pocket: Pocket) {
    const box = new THREE.Box3().setFromArray(pocket.points as unknown as number[]);
    this.from = box.min.clone().subScalar(MARGIN * CELL);
    const count = (k: 0 | 1 | 2) => Math.ceil((box.max.getComponent(k) - box.min.getComponent(k)) / CELL + 2 * MARGIN) + 1;
    const [nx, ny, nz] = (this.size = [count(0), count(1), count(2)]);
    this.share = new Float32Array(nx * ny * nz);
    this.before = new Float32Array(nx * ny * nz);
    this.room = new Float32Array(nx * ny * nz);
    const field = coreField(CORES[pocket.mould]);
    this.corners((c, x, y, z) => {
      const share = shareWithin(-field(x, y, z) / WIDE);
      this.room[c] = share < LEAST ? 0 : 1 / share;
    });
    this.borders = this.findBorders();
  }

  private corners(visit: (c: number, x: number, y: number, z: number) => void): void {
    const { from, size: [nx, ny, nz] } = this;
    for (let k = 0, c = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++, c++) visit(c, from.x + i * CELL, from.y + j * CELL, from.z + k * CELL);
  }

  private findBorders(): number[] {
    const { room, size: [nx, ny, nz] } = this, borders: number[] = [];
    for (let k = 0, c = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++, c++) {
          if (room[c] !== 0) continue;
          const near: number[] = [];
          for (let w = Math.max(0, k - 1); w <= Math.min(nz - 1, k + 1); w++)
            for (let v = Math.max(0, j - 1); v <= Math.min(ny - 1, j + 1); v++)
              for (let u = Math.max(0, i - 1); u <= Math.min(nx - 1, i + 1); u++) {
                const other = u + nx * (v + ny * w);
                if (room[other] !== 0) near.push(other);
              }
          if (near.length > 0) borders.push(c, near.length, ...near);
        }
    return borders;
  }

  /** Fills the grid with the particles in and near the pocket. Less than a `mix` of 1 blends it with what lies below the surface. */
  fill({ count, place, volume }: Pick<Loose, "count" | "place" | "volume">, pose: Pose, reach: number, surface: Surface, mix: number): void {
    const { share, room, from, size: [nx, ny, nz] } = this, { place: at, middle } = pose;
    const [a, b, c, d, e, f, g, h, k] = pose.back.elements as [number, number, number, number, number, number, number, number, number];
    share.fill(0);
    const wide = WIDE / CELL, part = 1 / (KERNEL * WIDE ** 3), near = (reach + WIDE) ** 2;
    for (let i = 0; i < count && mix > 0; i++) {
      const u = place[3 * i]! - at.x, v = place[3 * i + 1]! - at.y, w = place[3 * i + 2]! - at.z;
      if (u * u + v * v + w * w > near) continue;
      const x = (a * u + d * v + g * w + middle.x - from.x) / CELL, y = (b * u + e * v + h * w + middle.y - from.y) / CELL, z = (c * u + f * v + k * w + middle.z - from.z) / CELL;
      const x0 = Math.max(0, Math.ceil(x - wide)), x1 = Math.min(nx - 1, Math.floor(x + wide)), much = mix * part * volume[i]!;
      for (let r = Math.max(0, Math.ceil(z - wide)); r <= Math.min(nz - 1, Math.floor(z + wide)); r++)
        for (let q = Math.max(0, Math.ceil(y - wide)); q <= Math.min(ny - 1, Math.floor(y + wide)); q++) {
          const line = wide * wide - (q - y) ** 2 - (r - z) ** 2;
          if (line <= 0) continue;
          for (let p = x0, n = x0 + nx * (q + ny * r); p <= x1; p++, n++) {
            const left = (line - (p - x) ** 2) / (wide * wide);
            if (left > 0) share[n]! += much * left * left * left;
          }
        }
    }
    for (let n = 0; n < share.length; n++) share[n]! *= room[n]!;
    this.before.set(share);
    this.finish(pose, surface, 1 - mix);
  }

  /** The particles have gone back into the pocket. `mix` is how much of the last ones still shows. */
  fade(pose: Pose, surface: Surface, mix: number): void {
    for (let n = 0; n < this.share.length; n++) this.share[n] = mix * this.before[n]!;
    this.finish(pose, surface, 1 - mix);
  }

  /** Adds what lies below the surface, and goes on from the pocket into the corners just outside, which the shader blends with those inside. */
  private finish({ middle, turn }: Pose, surface: Surface, part: number): void {
    const { share, room, borders } = this, p = new THREE.Vector3();
    if (part > 0)
      this.corners((n, x, y, z) => {
        if (room[n] !== 0) share[n]! += part * shareWithin(-aboveSurface(surface, p.set(x, y, z).sub(middle).applyMatrix3(turn)) / WIDE);
      });
    for (let i = 0; i < borders.length; ) {
      const corner = borders[i]!, count = borders[i + 1]!;
      let sum = 0;
      for (let k = 2; k < 2 + count; k++) sum += share[borders[i + k]!]!;
      share[corner] = sum / count;
      i += 2 + count;
    }
    this.version++;
  }
}

/** How much of a kernel of radius 1 lies behind a wall that is `t` away from its middle: 0 at -1, 1 at 1. */
function shareWithin(t: number): number {
  if (t <= -1) return 0;
  if (t >= 1) return 1;
  const q = t * t;
  return 0.5 + (315 / 256) * t * (1 - q * (4 / 3 - q * (6 / 5 - q * (4 / 7 - q / 9))));
}
