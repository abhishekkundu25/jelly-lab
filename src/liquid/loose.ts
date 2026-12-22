import type * as THREE from "three";
import type { MouldId } from "../core/types";
import { CORES } from "../geometry/core";
import { MOULD_FIELDS } from "../geometry/fields";
import { MODULE } from "../wasm/loose";
import type { Surface } from "./air";
import type { Thickness } from "./kinds";
import { roomIn, type Pocket, type Pose } from "./pocket";
import { PUDDLE_HALF, type Puddle } from "./puddle";
import type { Solid } from "./walls";

/** How far two particles in liquid at rest are apart, and the volume of one. The same as in native/loose/src/world.rs. */
export const GAP = 0.052;
export const PARTICLE = GAP ** 3;
/** Particles that are nearer than this act on each other. */
export const REACH = 2.1 * GAP;
/** There are never more. An opening waits when there is no room. */
export const MOST = 4096;
/** Of the grid for `spread`. */
const MOST_CORNERS = 28 ** 3;
/** Of a pocket, for `placesIn`. */
const MOST_POINTS = 2048;
/** More would only make rounding errors. */
const MOST_SOLIDS = 128, MOST_SIDES = 2048;
/** Part of a particle on the table that goes into the puddle in a second. A thick one stays as a heap for a moment. */
const soak = ({ thick }: Thickness): number => 1 / (0.1 + 0.4 * thick);
/** Less than this part of a particle goes as a whole. */
const CRUMB = 0.12;
/** Whole numbers for a particle in a snapshot, and their units. */
const WORDS = 8, PLACE = 4e-4, SPEED = 2e-3, VOLUME = PARTICLE / 4000;
/** The grids of distances to the surface of a mould. Liquid feels a wall from `REACH` on. */
const CELL = 0.07, STEPS = 32000;

/** The functions of native/loose/src/lib.rs. Those without arguments return the address of a list. */
interface Kernel {
  readonly memory: WebAssembly.Memory;
  place(): number;
  speed(): number;
  volume(): number;
  kind(): number;
  wall(): number;
  floor(): number;
  pair(): number;
  close(): number;
  kinds(): number;
  solids(): number;
  sides(): number;
  dry(): number;
  taken(): number;
  moulds(): number;
  form(): number;
  shares(): number;
  spread(count: number): void;
  piece(): number;
  points(): number;
  found(): number;
  within(): number;
  shown_wall(): number;
  shown_volume(): number;
  find_places(points: number, sides: number, wanted: number, start: number): number;
  begin_search(count: number): void;
  search(openings: number, sides: number): void;
  end_search(): void;
  mould_size(): number;
  prepare(): void;
  forget(from: number): void;
  remove(i: number, count: number): void;
  find_pairs(count: number): void;
  pair_count(): number;
  step(count: number, solids: number, dt: number, weight: number): number;
}

let compiled: WebAssembly.Module | undefined;

/**
 * Liquid outside the pockets that has not joined a puddle yet, as particles. The compiled code in native/loose moves
 * them. All lists are views on its memory, which never grows.
 */
export class Loose {
  count = 0;
  readonly place: Float32Array;
  readonly volume: Float32Array;
  readonly kind: Uint8Array;
  /** The wall next to each: its normal, or 0, and its place along that. */
  readonly wall: Float32Array;
  /** What the skin shows of them, see `search`. */
  readonly shownWall: Float32Array;
  readonly shownVolume: Float32Array;
  /** The pairs of the last step: two numbers for each, and 1 less their distance by `REACH`, or 0 for more. */
  pairs = 0;
  readonly pair: Uint16Array;
  readonly close: Float32Array;
  private readonly kernel: Kernel;
  private readonly speed: Float32Array;
  private readonly floor: Float32Array;
  /** How much of each is to run off a jelly now, as it is too thin to move. */
  private readonly dry: Float32Array;
  private readonly solids: Float32Array;
  private readonly sides: Float32Array;
  private readonly taken: Float64Array;
  private readonly form: Float32Array;
  private readonly shares: Float32Array;
  private readonly piece: Float32Array;
  private readonly points: Float32Array;
  private readonly found: Float32Array;
  private readonly within: Float64Array;
  /** A number for each piece, and where that was in the last step. A piece that has changed gets a new one. */
  private keys = new Map<Pocket, { key: number; pose: Pose; takes: number }>();
  private lastKey = 0;
  private readonly moulds = new Map<MouldId, number>();
  private seed = 1;

  constructor(private readonly kinds: readonly Thickness[]) {
    compiled ??= new WebAssembly.Module(Uint8Array.from(atob(MODULE), (c) => c.charCodeAt(0)));
    const kernel = (this.kernel = new WebAssembly.Instance(compiled).exports as unknown as Kernel);
    const { buffer } = kernel.memory;
    kernel.prepare();
    this.place = new Float32Array(buffer, kernel.place(), 3 * MOST);
    this.speed = new Float32Array(buffer, kernel.speed(), 3 * MOST);
    this.volume = new Float32Array(buffer, kernel.volume(), MOST);
    this.kind = new Uint8Array(buffer, kernel.kind(), MOST);
    this.wall = new Float32Array(buffer, kernel.wall(), 4 * MOST);
    this.floor = new Float32Array(buffer, kernel.floor(), MOST);
    this.dry = new Float32Array(buffer, kernel.dry(), MOST);
    this.pair = new Uint16Array(buffer, kernel.pair(), 60 * MOST);
    this.close = new Float32Array(buffer, kernel.close(), 30 * MOST);
    this.solids = new Float32Array(buffer, kernel.solids(), SOLID * MOST_SOLIDS);
    this.sides = new Float32Array(buffer, kernel.sides(), 4 * MOST_SIDES);
    this.taken = new Float64Array(buffer, kernel.taken(), MOST_SOLIDS);
    this.form = new Float32Array(buffer, kernel.form(), 17);
    this.shares = new Float32Array(buffer, kernel.shares(), MOST_CORNERS);
    this.piece = new Float32Array(buffer, kernel.piece(), 27);
    this.points = new Float32Array(buffer, kernel.points(), 3 * MOST_POINTS);
    this.found = new Float32Array(buffer, kernel.found(), 3 * MOST);
    this.within = new Float64Array(buffer, kernel.within(), 4);
    this.shownWall = new Float32Array(buffer, kernel.shown_wall(), 4 * MOST);
    this.shownVolume = new Float32Array(buffer, kernel.shown_volume(), MOST);
    new Float32Array(buffer, kernel.kinds(), 2 * kinds.length).set(kinds.flatMap(({ thick, tension }) => [thick, tension]));
  }

  clear(): void {
    this.count = this.pairs = 0;
  }

  get total(): number {
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.volume[i]!;
    return sum;
  }

  /** Returns whether there was room for it. More than fits into one particle becomes several, next to each other. */
  add(kind: number, volume: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (this.count >= MOST) return false;
    const parts = Math.min(Math.max(1, Math.round(volume / PARTICLE)), MOST - this.count), wide = parts === 1 ? 0 : GAP * Math.cbrt(parts);
    for (let k = 0; k < parts; k++) {
      const i = this.count++;
      this.kind[i] = kind;
      this.volume[i] = volume / parts;
      this.place.set([x + wide * this.random(), y + wide * this.random(), z + wide * this.random()], 3 * i);
      this.speed.set([vx, vy, vz], 3 * i);
      this.wall.fill(0, 4 * i, 4 * i + 4);
      this.kernel.forget(i);
    }
    return true;
  }

  /** Returns how much volume the pocket of each piece has taken in. */
  step(dt: number, weight: number, solids: readonly Solid[], puddle: Puddle): Float64Array {
    const taken = new Float64Array(solids.length);
    if (weight > 0) this.settle(dt, puddle);
    if (this.count === 0) {
      this.pairs = 0;
      return taken;
    }
    const near = this.describe(solids);
    for (let i = 0; i < this.count; i++) {
      const y = this.place[3 * i + 1]!;
      this.floor[i] = y < 0.5 ? puddle.depthAt(this.place[3 * i]!, this.place[3 * i + 2]!) : 0;
    }
    this.count = this.kernel.step(this.count, near.length, dt, weight);
    this.pairs = this.kernel.pair_count();
    near.forEach((number, k) => (taken[number] = this.taken[k]!));
    return taken;
  }

  /**
   * How much liquid there is at the corners of a grid of `size`, where a particle counts `much * volume * (1 - r²)³` up to
   * `wide` cells away, which is less than 2. `to` has three rows of four that turn a place in the world into one in cells.
   * The list is good until the next call.
   */
  spread(to: readonly number[], size: readonly [number, number, number], wide: number, much: number): Float32Array {
    const corners = size[0] * size[1] * size[2];
    if (corners > MOST_CORNERS) throw new RangeError("grid too large");
    this.form.set([...to, ...size, wide, much]);
    this.kernel.spread(this.count);
    return this.shares.subarray(0, corners);
  }

  /**
   * Places at rest for up to `wanted` particles, packed xyz, that fill what lies below the surface in a pocket. The list is
   * good until the next call.
   */
  placesIn({ mould, points, volume, sides }: Pocket, pose: Pose, { slope, height, curve }: Surface, wanted: number): Float32Array {
    this.points.set(points);
    this.piece.set([...rowsOf(pose.turn), ...pose.place, ...pose.middle, 0, this.mould(mould), ...slope, height, ...curve]);
    sides.forEach(({ normal, reach }, k) => this.sides.set([...normal, reach], 4 * k));
    return this.found.subarray(0, 3 * this.kernel.find_places(points.length / 3, sides.length, wanted, Math.cbrt(volume / wanted)));
  }

  /**
   * Finds the particles in open pockets, and what of them the skin shows. Tells for each pocket how much volume there is in
   * it, and the middle of that.
   */
  search(pieces: Iterable<Pick<Solid, "pocket" | "pose" | "reach">>, tell: (number: number, volume: number, x: number, y: number, z: number) => void): void {
    this.kernel.begin_search(this.count);
    let number = 0;
    for (const { pocket: { mould, openings, sides }, pose: { back, place, middle }, reach } of pieces) {
      const turned = back.clone().transpose(), planes = openings.flatMap(({ side: { normal, reach: far } }) => {
        const across = normal.clone().applyMatrix3(turned), long = across.length();
        return [...normal, far, ...across.divideScalar(long), long];
      });
      this.piece.set([...rowsOf(back), ...place, ...middle, reach, this.mould(mould)]);
      this.sides.set([...planes, ...sides.flatMap(({ normal, reach: far }) => [...normal, far])]);
      this.kernel.search(openings.length, sides.length);
      const [volume, x, y, z] = this.within as unknown as [number, number, number, number], one = volume || 1;
      tell(number++, volume, place.x + x / one, place.y + y / one, place.z + z / one);
    }
    this.kernel.end_search();
  }

  save(): Int16Array {
    const shot = new Int16Array(WORDS * this.count);
    for (let i = 0; i < this.count; i++) {
      for (let k = 0; k < 3; k++) {
        shot[WORDS * i + k] = this.place[3 * i + k]! / PLACE;
        shot[WORDS * i + 3 + k] = Math.max(-32000, Math.min(32000, this.speed[3 * i + k]! / SPEED));
      }
      shot[WORDS * i + 6] = Math.min(32000, Math.round(this.volume[i]! / VOLUME));
      shot[WORDS * i + 7] = this.kind[i]!;
    }
    return shot;
  }

  load(shot: Int16Array): void {
    this.count = shot.length / WORDS;
    this.wall.fill(0);
    for (let i = 0; i < this.count; i++) {
      for (let k = 0; k < 3; k++) {
        this.place[3 * i + k] = shot[WORDS * i + k]! * PLACE;
        this.speed[3 * i + k] = shot[WORDS * i + 3 + k]! * SPEED;
      }
      this.volume[i] = shot[WORDS * i + 6]! * VOLUME;
      this.kind[i] = shot[WORDS * i + 7]!;
      this.kernel.forget(i);
    }
    this.kernel.find_pairs(this.count);
    this.pairs = this.kernel.pair_count();
  }

  /** -0.5 to 0.5. */
  private random(): number {
    return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647 - 0.5;
  }

  /** The last one takes its place. */
  private drop(i: number): void {
    this.kernel.remove(i, this.count--);
  }

  /** Writes down the pieces that liquid is near to, and returns their numbers. */
  private describe(solids: readonly Solid[]): number[] {
    const { place, count } = this, near: number[] = [];
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 3 * count; i++) low[i % 3] = Math.min(low[i % 3]!, place[i]!), high[i % 3] = Math.max(high[i % 3]!, place[i]!);
    const keys = new Map<Pocket, { key: number; pose: Pose; takes: number }>();
    let sides = 0;
    solids.forEach((solid, number) => {
      const { pocket, pose, last, took, reach, takes } = solid, middle = pose.place.toArray();
      const away = Math.hypot(...middle.map((p, k) => Math.max(0, low[k]! - p, p - high[k]!)));
      // A piece may be about to be hit, or to hit.
      if (away > reach + 0.5 || near.length === MOST_SOLIDS || sides + pocket.sides.length > MOST_SIDES) return;
      const at = SOLID * near.length, back = pose.back.elements, turn = last.turn.elements;
      const row = (m: ArrayLike<number>, i: number) => [m[i]!, m[i + 3]!, m[i + 6]!];
      const rows = [0, 1, 2].flatMap((i) => row(back, i));
      // Where a place was before: last.place + last.turn * back * (p - place).
      const turning = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => {
        const was = [0, 1, 2].reduce((sum, k) => sum + turn[i + 3 * k]! * rows[3 * k + j]!, 0);
        return pose === last ? 0 : ((i === j ? 1 : 0) - was) / took;
      }));
      const drift = last.place.toArray().map((p, k) => (pose === last ? 0 : (middle[k]! - p) / took));
      const taking = !takes ? 0 : pocket.openings.length > 0 && pocket.volume < roomIn(pocket) ? 1 : 2, known = this.keys.get(pocket);
      const key = known?.takes === taking ? known.key : (this.lastKey = (this.lastKey + 1) % 2 ** 24);
      // It may have been put elsewhere since, together with the liquid in it.
      const jump = !known || known.pose === last ? 0 : known.pose.place.distanceTo(last.place) + reach * Math.hypot(...turn.map((a, i) => a - known.pose.turn.elements[i]!));
      keys.set(pocket, { key, pose, takes: taking });
      this.solids.set([...middle, reach, ...rows, ...pose.middle.toArray(), ...turning, ...drift, this.mould(pocket.mould), taking, sides, pocket.sides.length, key, jump], at);
      for (const { normal, reach: far } of pocket.sides) this.sides.set([normal.x, normal.y, normal.z, far], 4 * sides++);
      near.push(number);
    });
    this.keys = keys;
    return near;
  }

  /** The number of a mould for the compiled code, which gets its shape when somebody first asks. That takes a millisecond. */
  mould(id: MouldId): number {
    const known = this.moulds.get(id);
    if (known !== undefined) return known;
    const number = this.moulds.size, at = this.kernel.moulds() + number * this.kernel.mould_size(), { buffer } = this.kernel.memory;
    const { field, low, high } = MOULD_FIELDS[id], from = low.map((a) => a - REACH), blobs = CORES[id];
    const size = low.map((a, k) => Math.ceil((high[k]! - a + 2 * REACH) / CELL) + 1) as [number, number, number], [nx, ny, nz] = size;
    new Float32Array(buffer, at, HEAD).set([...from, CELL, ...size, blobs.length, ...blobs.flatMap(({ at, radii, major = 0 }) => [...at, ...radii, major])]);
    const grid = new Int16Array(buffer, at + 4 * HEAD, nx * ny * nz);
    for (let z = 0, c = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) grid[c++] = STEPS * Math.max(-1, Math.min(1, field(from[0]! + CELL * x, from[1]! + CELL * y, from[2]! + CELL * z)));
    this.moulds.set(id, number);
    return number;
  }

  /** What lies on the table, or is too thin on a jelly, goes over into the puddle. */
  private settle(dt: number, puddle: Puddle): void {
    const { place, volume, kind, dry } = this, edge = PUDDLE_HALF - 0.5, stays = this.kinds.map((one) => Math.exp(-soak(one) * dt));
    for (let i = this.count - 1; i >= 0; i--) {
      // Nobody sees what lands farther away, but it must not be lost.
      const x = Math.max(-edge, Math.min(edge, place[3 * i]!)), z = Math.max(-edge, Math.min(edge, place[3 * i + 2]!));
      const lies = place[3 * i + 1]! < 0.5 && place[3 * i + 1]! < puddle.depthAt(x, z) + 0.9 * GAP;
      let gone = dry[i]!;
      if (lies) gone += volume[i]! * (1 - stays[kind[i]!]!);
      if (gone === 0) continue;
      volume[i] = volume[i]! - gone;
      const crumb = volume[i]! < CRUMB * PARTICLE;
      if (crumb) gone += volume[i]!;
      puddle.add(kind[i]!, x, z, gone, 0.8 * GAP);
      if (crumb) this.drop(i);
    }
  }
}

const rowsOf = ({ elements: m }: THREE.Matrix3): number[] => [0, 1, 2].flatMap((k) => [m[k]!, m[k + 3]!, m[k + 6]!]);

/** Numbers of a `Solid`, and of a `Mould` before its grid. See native/loose/src/walls.rs. */
const SOLID = 34, HEAD = 29;
