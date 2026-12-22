import type { Thickness } from "./kinds";
import type { Puddle } from "./puddle";
import { findWall, type Solid } from "./walls";

/** How far two particles in liquid at rest are apart, and the volume of one. */
export const GAP = 0.06;
export const PARTICLE = GAP ** 3;
/** Particles that are nearer than this act on each other. */
export const REACH = 2.1 * GAP;
/** There are never more. An opening waits when there is no room. */
export const MOST = 1500;
const MOST_PAIRS = 40 * MOST;
const STEP = 1 / 240;
/** The sum of the weights around a particle deep in liquid at rest, itself included. */
const FULL = 4.2;
/** Keeps the pressure of a particle with few neighbours finite. */
const SOFT = 25;
/** How much a particle at the surface is drawn back in, which is surface tension, and how strongly two repel up close. */
const PULL = 0.3, SPREAD_OUT = 0.0012;
/** A particle rests this far off a wall, and feels it up to here. */
const TOUCH = 0.4 * GAP, NEAR = 1.3 * GAP;
/** Acceleration towards a wall within that distance, as a part of the weight. */
const CLING = 0.7;
/** Part of a particle on the table that goes into the puddle in a second, and the rest at which all of it goes. */
const SOAK = 9, CRUMB = 0.12;
const BUCKETS = 4096;
/** Whole numbers for a particle in a snapshot, and their units. */
const WORDS = 8, PLACE = 4e-4, SPEED = 2e-3, VOLUME = PARTICLE / 4000;

/**
 * Liquid outside the pockets that has not joined a puddle yet, as particles. They keep their distance by position based
 * dynamics (Macklin and Müller, 2013), share their speed with their neighbours as thick liquids do, and stick to walls.
 */
export class Loose {
  count = 0;
  readonly place = new Float32Array(3 * MOST);
  readonly volume = new Float32Array(MOST);
  readonly kind = new Uint8Array(MOST);
  /** The wall next to each: its normal, or 0, and its place along that. */
  readonly wall = new Float32Array(4 * MOST);
  /** The pairs of the last step: two numbers for each, and 1 less their distance by `REACH`. */
  pairs = 0;
  readonly pair = new Uint16Array(2 * MOST_PAIRS);
  readonly close = new Float32Array(MOST_PAIRS);
  private readonly speed = new Float32Array(3 * MOST);
  private readonly wallSpeed = new Float32Array(3 * MOST);
  private readonly before = new Float32Array(3 * MOST);
  private readonly shift = new Float32Array(3 * MOST);
  private readonly dense = new Float32Array(MOST);
  private readonly stiff = new Float32Array(MOST);
  private readonly way = new Float32Array(3 * MOST_PAIRS);
  private readonly start = new Int32Array(BUCKETS + 1);
  private readonly sorted = new Uint16Array(MOST);
  private readonly cell = new Int32Array(3 * MOST);
  private readonly bucket = new Uint16Array(MOST);

  constructor(private readonly kinds: readonly Thickness[]) {}

  clear(): void {
    this.count = this.pairs = 0;
  }

  get total(): number {
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.volume[i]!;
    return sum;
  }

  /** Returns whether there was room for it. */
  add(kind: number, volume: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (this.count >= MOST) return false;
    const i = this.count++;
    this.kind[i] = kind;
    this.volume[i] = volume;
    this.place.set([x, y, z], 3 * i);
    this.speed.set([vx, vy, vz], 3 * i);
    this.wall.fill(0, 4 * i, 4 * i + 4);
    return true;
  }

  /** Returns how much volume the pocket of each piece has taken in. */
  step(dt: number, weight: number, solids: readonly Solid[], puddle: Puddle): Float64Array {
    const taken = new Float64Array(solids.length);
    if (this.count === 0) return taken;
    this.lookAround(solids, taken);
    const steps = Math.max(1, Math.round(dt / STEP)), h = dt / steps;
    for (let i = 0; i < steps; i++) this.move(h, weight, puddle);
    this.settle(dt, puddle);
    return taken;
  }

  save(): Int16Array {
    const shot = new Int16Array(WORDS * this.count);
    for (let i = 0; i < this.count; i++) {
      for (let k = 0; k < 3; k++) {
        shot[WORDS * i + k] = this.place[3 * i + k]! / PLACE;
        shot[WORDS * i + 3 + k] = Math.max(-32000, Math.min(32000, this.speed[3 * i + k]! / SPEED));
      }
      shot[WORDS * i + 6] = Math.min(32000, this.volume[i]! / VOLUME);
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
    }
    this.findPairs();
  }

  private lookAround(solids: readonly Solid[], taken: Float64Array): void {
    const { place, wall, wallSpeed } = this;
    for (let i = this.count - 1; i >= 0; i--) {
      const found = findWall(solids, place[3 * i]!, place[3 * i + 1]!, place[3 * i + 2]!, 2.5 * GAP, GAP, this.kinds[this.kind[i]!]!.crawl);
      if (typeof found === "number") {
        taken[found]! += this.volume[i]!;
        this.drop(i);
      } else if (found) {
        wall.set(found.normal, 4 * i);
        wall[4 * i + 3] = found.far;
        wallSpeed.set(found.speed, 3 * i);
      } else wall.fill(0, 4 * i, 4 * i + 4);
    }
  }

  /** The last one takes its place. */
  private drop(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.kind[i] = this.kind[last]!;
    this.volume[i] = this.volume[last]!;
    for (const list of [this.place, this.speed, this.wallSpeed]) list.copyWithin(3 * i, 3 * last, 3 * last + 3);
    this.wall.copyWithin(4 * i, 4 * last, 4 * last + 4);
  }

  private findPairs(): void {
    const { count, place, cell, bucket, start, sorted, pair, close, way } = this;
    start.fill(0);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(place[3 * i]! / REACH), y = Math.floor(place[3 * i + 1]! / REACH), z = Math.floor(place[3 * i + 2]! / REACH);
      cell[3 * i] = x, cell[3 * i + 1] = y, cell[3 * i + 2] = z;
      start[(bucket[i] = bucketOf(x, y, z)) + 1]!++;
    }
    for (let b = 0; b < BUCKETS; b++) start[b + 1]! += start[b]!;
    for (let i = count - 1; i >= 0; i--) sorted[--start[bucket[i]! + 1]!] = i;
    // Now start[b + 1] is where bucket b begins, and so start[b + 2] where it ends.
    let pairs = 0;
    for (let i = 0; i < count; i++) {
      const cx = cell[3 * i]!, cy = cell[3 * i + 1]!, cz = cell[3 * i + 2]!;
      const px = place[3 * i]!, py = place[3 * i + 1]!, pz = place[3 * i + 2]!;
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (let z = cz - 1; z <= cz + 1; z++) {
            const b = bucketOf(x, y, z), end = b + 2 <= BUCKETS ? start[b + 2]! : count;
            for (let k = start[b + 1]!; k < end; k++) {
              const j = sorted[k]!;
              if (j <= i || cell[3 * j] !== x || cell[3 * j + 1] !== y || cell[3 * j + 2] !== z) continue;
              const dx = px - place[3 * j]!, dy = py - place[3 * j + 1]!, dz = pz - place[3 * j + 2]!, square = dx * dx + dy * dy + dz * dz;
              if (square >= REACH * REACH || pairs >= MOST_PAIRS) continue;
              const far = Math.sqrt(square) + 1e-6;
              pair[2 * pairs] = i, pair[2 * pairs + 1] = j;
              close[pairs] = 1 - far / REACH;
              way[3 * pairs] = dx / far, way[3 * pairs + 1] = dy / far, way[3 * pairs + 2] = dz / far;
              pairs++;
            }
          }
    }
    this.pairs = pairs;
  }

  private move(dt: number, weight: number, puddle: Puddle): void {
    const { count, place, speed, before, wall, wallSpeed, kind, kinds } = this;
    this.findPairs();
    for (let i = 0; i < count; i++) {
      const { fall, crawl } = kinds[kind[i]!]!, slow = Math.exp((-weight / fall) * dt), a = 3 * i;
      speed[a + 1]! -= weight * dt;
      speed[a]! *= slow, speed[a + 1]! *= slow, speed[a + 2]! *= slow;
      const nx = wall[4 * i]!, ny = wall[4 * i + 1]!, nz = wall[4 * i + 2]!;
      if (nx === 0 && ny === 0 && nz === 0) continue;
      const far = nx * place[a]! + ny * place[a + 1]! + nz * place[a + 2]! - wall[4 * i + 3]!;
      if (far > NEAR) continue;
      const wx = wallSpeed[a]!, wy = wallSpeed[a + 1]!, wz = wallSpeed[a + 2]!;
      let vx = speed[a]! - wx, vy = speed[a + 1]! - wy, vz = speed[a + 2]! - wz;
      let off = nx * vx + ny * vy + nz * vz;
      const touch = Math.min(1, (NEAR - far) / (NEAR - TOUCH)), drag = Math.exp((-Math.max(weight, 20) / crawl) * touch * touch * dt);
      // Along the wall it is held back, and it does not come off as easily as it came.
      vx = (vx - off * nx) * drag, vy = (vy - off * ny) * drag, vz = (vz - off * nz) * drag;
      off -= CLING * weight * dt;
      if (far <= TOUCH) off = Math.max(0, off);
      speed[a] = wx + vx + off * nx, speed[a + 1] = wy + vy + off * ny, speed[a + 2] = wz + vz + off * nz;
    }
    this.share();
    before.set(place.subarray(0, 3 * count));
    for (let a = 0; a < 3 * count; a++) place[a]! += speed[a]! * dt;
    this.keepApart();
    this.keepOut(puddle);
    for (let a = 0; a < 3 * count; a++) speed[a] = (place[a]! - before[a]!) / dt;
  }

  /** Neighbours in thick liquid move alike. */
  private share(): void {
    const { count, pairs, pair, close, speed, shift, dense, kind, kinds, volume } = this;
    for (let sweep = 0; sweep < 2; sweep++) {
      shift.fill(0, 0, 3 * count);
      dense.fill(0, 0, count);
      for (let p = 0; p < pairs; p++) {
        const i = pair[2 * p]!, j = pair[2 * p + 1]!, a = 3 * i, b = 3 * j, q = close[p]!;
        const wi = q * volume[j]!, wj = q * volume[i]!;
        const dx = speed[b]! - speed[a]!, dy = speed[b + 1]! - speed[a + 1]!, dz = speed[b + 2]! - speed[a + 2]!;
        shift[a]! += wi * dx, shift[a + 1]! += wi * dy, shift[a + 2]! += wi * dz;
        shift[b]! -= wj * dx, shift[b + 1]! -= wj * dy, shift[b + 2]! -= wj * dz;
        dense[i]! += wi, dense[j]! += wj;
      }
      for (let i = 0; i < count; i++) {
        const part = kinds[kind[i]!]!.drag / (dense[i]! + 0.5 * PARTICLE);
        for (let k = 0; k < 3; k++) speed[3 * i + k]! += part * shift[3 * i + k]!;
      }
    }
  }

  private keepApart(): void {
    const { count, place, pairs, pair, close, way, shift, dense, stiff, volume } = this;
    // The distances after the move, for the pairs from before it.
    for (let p = 0; p < pairs; p++) {
      const a = 3 * pair[2 * p]!, b = 3 * pair[2 * p + 1]!;
      const dx = place[a]! - place[b]!, dy = place[a + 1]! - place[b + 1]!, dz = place[a + 2]! - place[b + 2]!;
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
      close[p] = Math.max(0, 1 - far / REACH);
      way[3 * p] = dx / far, way[3 * p + 1] = dy / far, way[3 * p + 2] = dz / far;
    }
    const steep = 2 / (REACH * FULL);
    dense.fill(0, 0, count);
    stiff.fill(0, 0, count);
    shift.fill(0, 0, 3 * count);
    for (let p = 0; p < pairs; p++) {
      const i = pair[2 * p]!, j = pair[2 * p + 1]!, q = close[p]!, g = steep * q;
      const mi = volume[i]! / PARTICLE, mj = volume[j]! / PARTICLE, gi = g * mj, gj = g * mi;
      dense[i]! += q * q * mj, dense[j]! += q * q * mi;
      stiff[i]! += gi * gi, stiff[j]! += gj * gj;
      for (let k = 0; k < 3; k++) {
        const w = way[3 * p + k]!;
        shift[3 * i + k]! -= gi * w;
        shift[3 * j + k]! += gj * w;
      }
    }
    for (let i = 0; i < count; i++) {
      const much = (dense[i]! + Math.min(1, volume[i]! / PARTICLE)) / FULL - 1, a = 3 * i;
      const sum = stiff[i]! + shift[a]! ** 2 + shift[a + 1]! ** 2 + shift[a + 2]! ** 2;
      dense[i] = -(much > 0 ? much : PULL * Math.max(much, -0.6)) / (sum + SOFT);
    }
    shift.fill(0, 0, 3 * count);
    for (let p = 0; p < pairs; p++) {
      const i = pair[2 * p]!, j = pair[2 * p + 1]!, q = close[p]!, near = q * q * 3.6;
      const far = steep * q * (SPREAD_OUT * near * near - dense[i]! - dense[j]!) ;
      const mi = volume[i]!, mj = volume[j]!, all = 2 / (mi + mj);
      for (let k = 0; k < 3; k++) {
        const s = far * way[3 * p + k]!;
        shift[3 * i + k]! += s * mj * all;
        shift[3 * j + k]! -= s * mi * all;
      }
    }
    const most = 0.35 * GAP;
    for (let a = 0; a < 3 * count; a++) place[a]! += Math.max(-most, Math.min(most, shift[a]!));
  }

  private keepOut(puddle: Puddle): void {
    const { count, place, before, wall } = this;
    for (let i = 0; i < count; i++) {
      const a = 3 * i, nx = wall[4 * i]!, ny = wall[4 * i + 1]!, nz = wall[4 * i + 2]!;
      if (nx !== 0 || ny !== 0 || nz !== 0) {
        const into = Math.min(TOUCH - (nx * place[a]! + ny * place[a + 1]! + nz * place[a + 2]! - wall[4 * i + 3]!), 0.5 * GAP);
        if (into > 0) place[a]! += into * nx, place[a + 1]! += into * ny, place[a + 2]! += into * nz;
      }
      const ground = groundAt(puddle, place[a]!, place[a + 2]!);
      if (place[a + 1]! >= ground) continue;
      place[a + 1] = Math.min(ground, before[a + 1]! + 0.3 * GAP);
      // What has reached the table hardly slides.
      place[a]! += 0.35 * (before[a]! - place[a]!);
      place[a + 2]! += 0.35 * (before[a + 2]! - place[a + 2]!);
    }
  }

  /** What lies on the table goes over into the puddle. */
  private settle(dt: number, puddle: Puddle): void {
    const { place, volume, kind } = this, rest = Math.exp(-SOAK * dt);
    for (let i = this.count - 1; i >= 0; i--) {
      const x = place[3 * i]!, y = place[3 * i + 1]!, z = place[3 * i + 2]!;
      if (Math.abs(x) > 12 || Math.abs(z) > 12 || y < -2) {
        this.drop(i);
        continue;
      }
      if (y > groundAt(puddle, x, z) + 0.25 * GAP) continue;
      const left = volume[i]! * rest, gone = left < CRUMB * PARTICLE;
      puddle.add(kind[i]!, x, z, volume[i]! - (gone ? 0 : left), 0.8 * GAP);
      volume[i] = left;
      if (gone) this.drop(i);
    }
  }
}

const groundAt = (puddle: Puddle, x: number, z: number): number => TOUCH + 0.7 * puddle.depthAt(x, z);
const bucketOf = (x: number, y: number, z: number): number => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (BUCKETS - 1);
