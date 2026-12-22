import * as THREE from "three";
import type { BodyShape, DeformedSurface, MouldId } from "../core/types";
import { CORES, coreField, MOST_BLOBS } from "../geometry/core";
import { mediumIndex, type Flavour } from "./flavours";
import type { Grain } from "./media";

/** No more jellies are on the table at once. A piece of one holds no liquid. */
export const MOST_CORES = 3;
/** Share of the pocket that the liquid fills. The rest is air, which shows the level. */
const FULL = 0.8;
/** Edge of the grid of points that stand for the pocket when its level is sought. */
const GRID = 0.08;
const GRAVITY = 100;
/** The slowest wave in a pocket as wide as most of them, in radians per second, and the share of its speed it loses per radian. */
const SWAY = 13, LOSS = 0.075;
/** The surface never leans more than this. */
const STEEPEST = 0.75;
/** Vertices from which the turn and stretch of a jelly are worked out. */
const SAMPLES = 300;
/** Below these the liquid stands still. */
const CALM = 2e-4;

interface Pocket {
  readonly slot: number;
  readonly surface: DeformedSurface;
  /** In the space of the shaders, like all that follows but the speeds and the lean. */
  readonly rest: Float32Array;
  /** Which floats of the lists above count. */
  readonly stride: number;
  /** Undoes the spread of the vertices at rest. */
  readonly spread: THREE.Matrix3;
  readonly middle: THREE.Vector3;
  readonly points: readonly THREE.Vector3[];
  readonly heights: Float32Array;
  /** Where the middle was in the last picture, and its speed. */
  place: THREE.Vector3 | null;
  readonly speed: THREE.Vector3;
  /** Slope of the liquid along x and z, and its change per second. */
  readonly lean: THREE.Vector2;
  readonly swing: THREE.Vector2;
}

const pointsOf = new Map<MouldId, readonly THREE.Vector3[]>();

/** Points spread evenly over the pocket. */
function pointsIn(mould: MouldId): readonly THREE.Vector3[] {
  const known = pointsOf.get(mould);
  if (known) return known;
  const field = coreField(CORES[mould]), points: THREE.Vector3[] = [];
  for (let x = -1; x <= 1; x += GRID)
    for (let y = 0; y <= 1.6; y += GRID)
      for (let z = -1; z <= 1; z += GRID) if (field(x, y, z) < 0) points.push(new THREE.Vector3(x, y, z));
  pointsOf.set(mould, points);
  return points;
}

/**
 * The liquid in jellies that nothing has cut. The pocket itself is only a formula in the shaders. This keeps what they
 * need to know about each: how the jelly has turned, and where the surface of the liquid is. That sways like a pendulum
 * hung from the jelly, which is how the first wave in a tank moves.
 */
export class Cores {
  readonly uniforms = {
    uBlobAt: { value: Array.from({ length: MOST_CORES * MOST_BLOBS }, () => new THREE.Vector4()) },
    uBlobRadii: { value: Array.from({ length: MOST_CORES * MOST_BLOBS }, () => new THREE.Vector3()) },
    uToRest: { value: Array.from({ length: MOST_CORES }, () => new THREE.Matrix3()) },
    uLevel: { value: Array.from({ length: MOST_CORES }, () => new THREE.Vector4()) },
    uLiquid: { value: new Int32Array(MOST_CORES) },
  };
  private readonly pockets = new Map<number, Pocket>();

  /** Returns the number of the pocket, from 1 on, or 0 when there is no place for it. */
  add(id: number, shape: BodyShape, surface: DeformedSurface, rest: Float32Array, { middle: [x, y, z], scale }: Grain, liquid: Flavour): number {
    const taken = new Set([...this.pockets.values()].map((pocket) => pocket.slot));
    const slot = [0, 1, 2].find((one) => !taken.has(one));
    if (!shape.core || slot === undefined) return 0;
    const { mould } = shape.core, { uBlobAt, uBlobRadii, uLiquid } = this.uniforms;
    for (let i = 0; i < MOST_BLOBS; i++) {
      const blob = CORES[mould][i];
      uBlobAt.value[slot * MOST_BLOBS + i]!.set(...(blob?.at ?? [0, 0, 0]), blob?.major ?? 0).sub(new THREE.Vector4(x, y, z, 0)).multiplyScalar(scale);
      uBlobRadii.value[slot * MOST_BLOBS + i]!.set(...(blob?.radii ?? [0, 0, 0])).multiplyScalar(scale);
    }
    uLiquid.value[slot] = mediumIndex(liquid);
    const stride = 3 * Math.max(1, Math.floor(rest.length / 3 / SAMPLES));
    const middle = meanOf(rest, stride), corner = new THREE.Vector3(x, y, z);
    const points = pointsIn(mould).map((point) => point.clone().sub(corner).multiplyScalar(scale));
    const pocket: Pocket = {
      slot, surface, rest, stride, middle, points, heights: new Float32Array(points.length),
      spread: spreadOf(rest, middle, rest, middle, stride).invert(),
      place: null, speed: new THREE.Vector3(), lean: new THREE.Vector2(), swing: new THREE.Vector2(),
    };
    this.pockets.set(id, pocket);
    return slot + 1;
  }

  remove(id: number): void {
    this.pockets.delete(id);
  }

  /** Call once per picture. Returns whether any liquid has moved. */
  update(dt: number): boolean {
    let moves = false;
    for (const pocket of this.pockets.values()) if (this.sway(pocket, dt)) moves = true;
    return moves;
  }

  private sway(pocket: Pocket, dt: number): boolean {
    const { slot, surface: { position }, rest, stride, middle, spread, points, heights, speed, lean, swing } = pocket;
    const place = meanOf(position, stride);
    const before = pocket.place;
    if (dt > 0) {
      const now = before ? place.clone().sub(before).divideScalar(dt) : new THREE.Vector3();
      // A jelly that starts, stops or lands leaves its liquid behind for a moment.
      swing.x += THREE.MathUtils.clamp((now.x - speed.x) / GRAVITY / dt, -2, 2) * -(SWAY ** 2) * dt;
      swing.y += THREE.MathUtils.clamp((now.z - speed.z) / GRAVITY / dt, -2, 2) * -(SWAY ** 2) * dt;
      speed.copy(now);
      pocket.place = place;
      const steps = Math.ceil(dt * 240);
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        swing.addScaledVector(lean, -(SWAY ** 2) * h).multiplyScalar(Math.exp(-2 * LOSS * SWAY * h));
        lean.addScaledVector(swing, h).clampLength(0, STEEPEST);
      }
    }
    const still = before !== null && place.distanceTo(before) < CALM && lean.length() < 0.004 && swing.length() < 0.05;
    if (still) {
      lean.set(0, 0);
      swing.set(0, 0);
      return false;
    }

    const turn = spreadOf(position, place, rest, middle, stride).multiply(spread);
    const { uToRest, uLevel } = this.uniforms;
    // Along this, heights grow in the world.
    const up = new THREE.Vector3(-lean.x, 1, -lean.y).applyMatrix3(turn.clone().transpose());
    uToRest.value[slot]!.copy(turn).invert();
    points.forEach((point, i) => (heights[i] = up.dot(point)));
    heights.sort();
    const level = heights[Math.floor(FULL * (heights.length - 1))]!;
    uLevel.value[slot]!.set(up.x, up.y, up.z, level);
    return true;
  }
}

function meanOf(packed: Float32Array, stride: number): THREE.Vector3 {
  const sum = new THREE.Vector3();
  let count = 0;
  for (let i = 0; i < packed.length; i += stride, count++) sum.set(sum.x + packed[i]!, sum.y + packed[i + 1]!, sum.z + packed[i + 2]!);
  return sum.divideScalar(count);
}

/** The sum of all products of the coordinates in `a` with those in `b`, seen from the middle of each. */
function spreadOf(a: Float32Array, from: THREE.Vector3, b: Float32Array, to: THREE.Vector3, stride: number): THREE.Matrix3 {
  const m = new Float64Array(9);
  for (let i = 0; i < a.length; i += stride) {
    const x = a[i]! - from.x, y = a[i + 1]! - from.y, z = a[i + 2]! - from.z;
    const u = b[i]! - to.x, v = b[i + 1]! - to.y, w = b[i + 2]! - to.z;
    m[0]! += x * u, m[1]! += x * v, m[2]! += x * w;
    m[3]! += y * u, m[4]! += y * v, m[5]! += y * w;
    m[6]! += z * u, m[7]! += z * v, m[8]! += z * w;
  }
  return new THREE.Matrix3().set(m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6]!, m[7]!, m[8]!);
}
