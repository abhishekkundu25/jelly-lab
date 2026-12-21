import type { TearEvent } from "../core/types.ts";
import type { Body } from "./body.ts";
import type { Pool } from "./pool.ts";
import { pointInCell } from "./surface.ts";

/** Stretch is averaged over this time, so that pokes and landings pass without damage. */
const MEMORY = 0.06;
export const TEAR_COOLDOWN = 0.35;

/** Updates the smoothed stretch per cell and per node from the current gradients. */
export function updateStretch(pool: Pool, body: Body, dt: number): void {
  const { gradient, stretch, nodeStretch, cells, cellVolume, invMass } = pool;
  const blend = 1 - Math.exp(-dt / MEMORY);
  nodeStretch.fill(0, body.firstNode, body.firstNode + body.nodeCount);
  const end = body.firstCell + body.cellCount;
  for (let cell = body.firstCell; cell < end; cell++) {
    const now = Math.min(6, Math.sqrt(largestEigenvalue(gradient, cell * 9)));
    stretch[cell] += (now - stretch[cell]) * blend;
    const share = (stretch[cell] * cellVolume[cell]) / 8;
    for (let k = 0; k < 8; k++) {
      const node = cells[cell * 8 + k];
      nodeStretch[node] += share * invMass[node];
    }
  }
}

/** The most stretched place of the body, if it exceeds the limit. */
export function findTear(pool: Pool, body: Body, limit: number): TearEvent | null {
  const { nodeStretch, cells } = pool;
  let worst = -1;
  let most = limit;
  const end = body.firstCell + body.cellCount;
  for (let cell = body.firstCell; cell < end; cell++) {
    let sum = 0;
    for (let k = 0; k < 8; k++) sum += nodeStretch[cells[cell * 8 + k]];
    if (sum / 8 > most) {
      most = sum / 8;
      worst = cell;
    }
  }
  if (worst < 0) return null;
  const point = new Float64Array(3);
  pointInCell(pool.x, cells, worst, 0.5, 0.5, 0.5, point, 0);
  const direction = principalDirection(pool.gradient, worst * 9);
  if (!direction) return null;
  return { bodyId: body.id, point: [point[0], point[1], point[2]], direction, stretch: most };
}

/** Largest eigenvalue of F^T F, in closed form. */
function largestEigenvalue(f: Float64Array, o: number): number {
  const a = f[o], b = f[o + 1], c = f[o + 2], d = f[o + 3], e = f[o + 4], g = f[o + 5], h = f[o + 6], i = f[o + 7], j = f[o + 8];
  const xx = a * a + d * d + h * h, yy = b * b + e * e + i * i, zz = c * c + g * g + j * j;
  const xy = a * b + d * e + h * i, xz = a * c + d * g + h * j, yz = b * c + e * g + i * j;
  const mean = (xx + yy + zz) / 3;
  const p = xx - mean, q = yy - mean, r = zz - mean;
  const spread = Math.sqrt((p * p + q * q + r * r + 2 * (xy * xy + xz * xz + yz * yz)) / 6);
  if (spread < 1e-9) return mean;
  const det = p * (q * r - yz * yz) - xy * (xy * r - yz * xz) + xz * (xy * yz - q * xz);
  const cosine = Math.min(1, Math.max(-1, det / (2 * spread * spread * spread)));
  return mean + 2 * spread * Math.cos(Math.acos(cosine) / 3);
}

/** World direction of the greatest stretch, by power iteration on F F^T. */
function principalDirection(f: Float64Array, o: number): [number, number, number] | null {
  let x = f[o] + f[o + 1] * 0.7 + f[o + 2] * 0.4;
  let y = f[o + 3] + f[o + 4] * 0.7 + f[o + 5] * 0.4;
  let z = f[o + 6] + f[o + 7] * 0.7 + f[o + 8] * 0.4;
  for (let n = 0; n < 24; n++) {
    const u = f[o] * x + f[o + 3] * y + f[o + 6] * z;
    const v = f[o + 1] * x + f[o + 4] * y + f[o + 7] * z;
    const w = f[o + 2] * x + f[o + 5] * y + f[o + 8] * z;
    x = f[o] * u + f[o + 1] * v + f[o + 2] * w;
    y = f[o + 3] * u + f[o + 4] * v + f[o + 5] * w;
    z = f[o + 6] * u + f[o + 7] * v + f[o + 8] * w;
    const length = Math.hypot(x, y, z);
    if (!(length > 1e-12)) return null;
    x /= length;
    y /= length;
    z /= length;
  }
  return [x, y, z];
}
