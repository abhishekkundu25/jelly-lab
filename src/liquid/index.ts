import * as THREE from "three";
import type { BodyState, CutPlane, MouldId, Vec3 } from "../core/types";
import { CORES, coreField } from "../geometry/core";
import { MOULD_FIELDS } from "../geometry/fields";
import { thicknessOf, type Thickness } from "./kinds";
import { cubeAt, cubesOf, GRAIN, pointsIn, pointsOn, poseOf, SPECK, toRest, toWorld, type Opening, type Pocket, type Pose, type Side } from "./pocket";
import { Puddle, type PuddleShot } from "./puddle";

/** Share of a pocket that is filled. The rest is air, which shows the level. */
const FULL = 0.8;
/** The slowest wave in a pocket as wide as most of them, in radians per second. */
const SWAY = 13;
/** The surface never leans more than this. */
const STEEPEST = 0.75;
/** How much it leans towards an opening, per unit of volume that runs out in a second, and at most. */
const PULL = 2.2, SLOPE = 0.5;
/** An opening pours less while the other side of the cut is nearer than `APART`, and nothing at all when it is shut. */
const APART = 0.16, SHUT = 0.075;
/** Liquid goes from one side of a cut to the other while they are this near. */
const JOINED = 0.1;
/** A layer this thin stays on the walls. */
const COAT = 0.012;
/** Distance between the beads of a thread, and the volume of a drip where too little comes for a thread. */
const BEAD = 0.07, DRIP = 2.2e-4;
/** Volume per second below which it drips. */
const TRICKLE = 0.003;
/** A thread thinner than this breaks. */
const THINNEST = 0.0045;
/** No more beads are in the air. */
const MOST_BEADS = 360;
/** A level that has turned or gone down by less than this looks the same. */
const CALM = 2e-4;
/** Downward acceleration of a bead, as a part of that of jelly. */
const WEIGHT = 0.5;
/** Pull of a thread along itself, which draws loose ends in, and how much straighter it gets in a second. */
const TENSION = 9, STRAIGHTEN = 14;
/** Two beads of a thread do not become one larger than this. */
const BLOB = 0.14;
/** Floats of a bead in a snapshot. */
const WORDS = 13;

/** A bit of liquid on its way down. Those of one thread follow each other. */
export interface Bead {
  /** 0 for a drop that flies alone. */
  thread: number;
  readonly kind: number;
  volume: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** How many times wider than thick it is, and the direction of that on the table. */
  wide: number;
  readonly sideX: number;
  readonly sideZ: number;
  /** Has reached the table. It is only there to end its thread. */
  landed: boolean;
}

/** Where liquid leaves a pocket now. */
interface Spout {
  readonly thread: number;
  at: THREE.Vector3;
  due: number;
  last: Bead | null;
  /** Volume per second that has run out lately. */
  rate: number;
}

/** What to show of the liquid in one piece. */
export interface PocketView {
  readonly pose: Pose;
  /** The liquid is where dot(up, rest - middle) < level, in the space at rest. */
  readonly up: THREE.Vector3;
  readonly level: number;
  /** 0 to 1. */
  readonly full: number;
}

/** Everything at one moment, to come back to it. */
export interface LiquidShot {
  readonly pockets: ReadonlyMap<number, Pocket>;
  readonly beads: Float32Array;
  readonly puddle: PuddleShot;
  readonly bytes: number;
}

interface Held {
  pocket: Pocket;
  view: PocketView;
  heights: Float32Array;
  spouts: Map<number, Spout>;
  /** Velocity of the piece in the last step. */
  speed: THREE.Vector3 | null;
  still: boolean;
  /** The volume that the view is of. */
  shown: number;
  /** The view when `version` last grew for it. */
  seen: PocketView;
  /** It was squashed, and nothing gets in any more. */
  squashed: boolean;
}

/** Tells that liquid has begun to run out. `strength` is 0 to 1. */
export type Gush = (at: THREE.Vector3, strength: number) => void;

/**
 * All liquid: what is in pockets, what is on its way down and what stands on the table. None is ever lost on the way.
 *
 * In a pocket it has a flat surface, which leans when the piece is moved. A cut divides it by where it is. From then on
 * only what stands higher than the lowest edge of an opening can leave, as fast as the depth there presses it out. It
 * goes down as a thread of beads and joins the puddle.
 */
export class Liquids {
  readonly puddle: Puddle;
  beads: Bead[] = [];
  onGush: Gush | null = null;
  /** Grows whenever anything looks different. */
  version = 0;
  private readonly kinds: readonly Thickness[];
  private readonly held = new Map<number, Held>();
  private threads = 0;
  private cuts = 0;
  private seed = 1;

  /** `names` are the ids of all liquids, the thickest first. */
  constructor(private readonly names: readonly string[]) {
    this.kinds = names.map(thicknessOf);
    this.puddle = new Puddle(this.kinds);
  }

  clear(): void {
    this.held.clear();
    this.beads = [];
    this.puddle.clear();
    this.version++;
  }

  /** Fills the pocket of a whole jelly. */
  fill(state: BodyState, mould: MouldId, liquid: string): void {
    const points = pointsIn(mould);
    this.hold(state, { mould, liquid, points, openings: [], sides: [], volume: (FULL * points.length * SPECK) / 3, leanX: 0, leanZ: 0, swingX: 0, swingZ: 0 });
  }

  /** The liquid went with the piece. */
  remove(id: number): void {
    if (this.held.delete(id)) this.version++;
  }

  viewOf(id: number): PocketView | undefined {
    return this.held.get(id)?.view;
  }

  /** Whether part of a pocket is in this piece, full or empty. */
  has(id: number): boolean {
    return this.held.has(id);
  }

  volumeIn(id: number): number {
    return this.held.get(id)?.pocket.volume ?? 0;
  }

  /** All liquid there is. */
  get volume(): number {
    let sum = this.puddle.volume;
    for (const { pocket, spouts } of this.held.values()) {
      sum += pocket.volume;
      for (const { due } of spouts.values()) sum += due;
    }
    for (const bead of this.beads) sum += bead.volume;
    return sum;
  }

  get moves(): boolean {
    return this.puddle.moves || this.beads.length > 0 || [...this.held.values()].some(({ still }) => !still);
  }

  /** Divides the pocket of a piece that was cut. The state is the one from before the cut. */
  split(before: BodyState, { origin, normal }: CutPlane, parts: readonly BodyState[]): void {
    const whole = this.held.get(before.id);
    if (!whole) return;
    for (const key of [...whole.spouts.keys()]) this.shut(whole, key);
    this.held.delete(before.id);
    this.version++;
    const { pocket } = whole, { points, openings, mould } = pocket;
    const pose = poseOf(before), view = this.look(pocket, pose, whole.heights);
    const at = toRest(pose, ...origin);
    const across = new THREE.Vector3(...normal).applyMatrix3(pose.turn.clone().transpose()).normalize();
    const reach = at.dot(across);
    const key = ++this.cuts, fresh = pointsOn(mould, at, across);
    const size = before.shape.lattice.cellSize;
    const cubes = parts.map(cubesOf);
    const sideOf = parts.map((part) => {
      const centre = poseOf(part).place;
      return (centre.x - origin[0]) * normal[0] + (centre.y - origin[1]) * normal[1] + (centre.z - origin[2]) * normal[2] > 0 ? 1 : -1;
    });
    const inside = (x: number, y: number, z: number) => pocket.sides.every(({ normal: n, reach: far }) => n.x * x + n.y * y + n.z * z < far + 1e-4);
    /** The part that has a point, or -1. */
    const ownerOf = (x: number, y: number, z: number): number => {
      const side = across.x * x + across.y * y + across.z * z > reach ? 1 : -1, cube = cubeAt(x, y, z, size);
      let same = -1;
      for (let i = 0; i < parts.length; i++) {
        if (sideOf[i] !== side) continue;
        if (cubes[i]!.has(cube)) return i;
        same = i;
      }
      return same;
    };
    const mine = parts.map(() => [] as number[]), wet = parts.map(() => 0);
    let allWet = 0;
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i]!, y = points[i + 1]!, z = points[i + 2]!, owner = ownerOf(x, y, z);
      if (owner < 0) continue;
      mine[owner]!.push(x, y, z);
      if (heightOf(view, x, y, z) > view.level) continue;
      wet[owner]!++;
      allWet++;
    }
    const divided = openings.map((opening) => {
      const shares = parts.map(() => [] as number[]);
      for (let i = 0; i < opening.points.length; i += 3) {
        const x = opening.points[i]!, y = opening.points[i + 1]!, z = opening.points[i + 2]!, owner = ownerOf(x, y, z);
        if (owner >= 0) shares[owner]!.push(x, y, z);
      }
      return shares;
    });
    parts.forEach((part, i) => {
      const volume = allWet > 0 ? (pocket.volume * wet[i]!) / allWet : 0;
      if (mine[i]!.length === 0) return;
      const sign = sideOf[i]!, side: Side = { normal: across.clone().multiplyScalar(-sign), reach: -sign * reach };
      const cut: number[] = [];
      for (let k = 0; k < fresh.length; k += 3) {
        const x = fresh[k]!, y = fresh[k + 1]!, z = fresh[k + 2]!;
        if (inside(x, y, z) && cubes[i]!.has(cubeAt(x + 0.02 * side.normal.x * -1, y - 0.02 * side.normal.y, z - 0.02 * side.normal.z, size))) cut.push(x, y, z);
      }
      const kept: Opening[] = openings.flatMap((opening, k) => (divided[k]![i]!.length > 0 ? [{ ...opening, points: Float32Array.from(divided[k]![i]!) }] : []));
      if (cut.length > 0) kept.push({ key, points: Float32Array.from(cut), middle: middleOf(cut), side });
      const { leanX, leanZ, swingX, swingZ, liquid } = pocket;
      this.hold(part, { mould, liquid, points: Float32Array.from(mine[i]!), openings: kept, sides: [...pocket.sides, side], volume, leanX, leanZ, swingX, swingZ });
    });
  }

  /** Throws a share of the liquid in a piece out to all sides, as a blow does. */
  burst(id: number, share: number, force: number): void {
    const one = this.held.get(id);
    if (!one) return;
    for (const key of [...one.spouts.keys()]) this.shut(one, key);
    if (one.pocket.volume <= 0) return;
    const { pocket, view: { pose } } = one, volume = share * pocket.volume;
    const count = Math.min(Math.ceil(volume / 9e-4), 70, MOST_BEADS - this.beads.length);
    if (count <= 0) return;
    pocket.volume -= volume;
    one.squashed = share === 1;
    const sizes = Array.from({ length: count }, () => 0.25 + this.random() ** 2 * 2), all = sizes.reduce((sum, size) => sum + size, 0);
    const kind = this.names.indexOf(pocket.liquid), p = new THREE.Vector3();
    for (const size of sizes) {
      const pick = 3 * Math.floor((this.random() * pocket.points.length) / 3), angle = 2 * Math.PI * this.random();
      toWorld(pose, pocket.points[pick]!, pocket.points[pick + 1]!, pocket.points[pick + 2]!, p);
      const speed = force * (0.8 + 2.6 * this.random());
      this.beads.push({
        thread: 0, kind, volume: (volume * size) / all, x: p.x, y: Math.max(0.05, p.y), z: p.z,
        vx: Math.cos(angle) * speed, vy: force * (0.8 + 3.4 * this.random()), vz: Math.sin(angle) * speed,
        wide: 1, sideX: 1, sideZ: 0, landed: false,
      });
    }
    one.still = false;
    this.onGush?.(pose.place, 1);
    this.version++;
  }

  /** `gravity` is that of the jelly, with 0 for none. */
  step(dt: number, bodies: Iterable<{ readonly state: BodyState; readonly surface: { readonly position: Float32Array } }>, gravity: number): void {
    if (dt <= 0) return;
    const all = [...bodies];
    for (const { state } of all) {
      const one = this.held.get(state.id);
      if (one) this.sway(one, state, dt, gravity);
    }
    if (gravity > 0) for (const [id, one] of this.held) this.pour(id, one, dt);
    if (this.beads.length > 0) {
      const steps = Math.ceil(dt * 90);
      for (let i = 0; i < steps; i++) this.fall(dt / steps, WEIGHT * gravity);
      this.version++;
    }
    if (!this.puddle.moves) return;
    this.puddle.unblock();
    for (const { surface } of all) this.puddle.block(surface.position);
    const { version } = this.puddle;
    this.puddle.update(dt);
    if (this.puddle.version !== version) this.version++;
  }

  save(): LiquidShot {
    const pockets = new Map([...this.held].map(([id, { pocket, spouts }]) =>
      [id, { ...pocket, volume: [...spouts.values()].reduce((sum, { due }) => sum + due, pocket.volume) }]));
    const beads = new Float32Array(WORDS * this.beads.length);
    this.beads.forEach((b, i) =>
      beads.set([b.thread, b.kind, b.volume, b.x, b.y, b.z, b.vx, b.vy, b.vz, b.wide, b.sideX, b.sideZ, +b.landed], WORDS * i));
    const puddle = this.puddle.save();
    return { pockets, beads, puddle, bytes: beads.byteLength + puddle.bytes + 100 * pockets.size };
  }

  /** Goes back to a moment. The bodies are those of that moment, in their places. */
  load({ pockets, beads, puddle }: LiquidShot, bodies: Iterable<BodyState>): void {
    this.held.clear();
    for (const state of bodies) {
      const pocket = pockets.get(state.id);
      if (pocket) this.hold(state, { ...pocket });
    }
    this.beads = Array.from({ length: beads.length / WORDS }, (_, i) => {
      const [thread, kind, volume, x, y, z, vx, vy, vz, wide, sideX, sideZ, landed] = beads.subarray(WORDS * i, WORDS * (i + 1)) as unknown as number[] & { length: 13 };
      return { thread: thread!, kind: kind!, volume: volume!, x: x!, y: y!, z: z!, vx: vx!, vy: vy!, vz: vz!, wide: wide!, sideX: sideX!, sideZ: sideZ!, landed: landed === 1 };
    });
    this.puddle.load(puddle);
    this.version++;
  }

  private random(): number {
    return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647;
  }

  private hold(state: BodyState, pocket: Pocket): void {
    const heights = new Float32Array(pocket.points.length / 3), view = this.look(pocket, poseOf(state), heights);
    this.held.set(state.id, { pocket, heights, view, seen: view, spouts: new Map(), speed: null, still: false, shown: pocket.volume, squashed: false });
    this.version++;
  }

  /** Finds the surface of the liquid: as much of the pocket lies below it as there is liquid. */
  private look({ points, volume, leanX, leanZ }: Pocket, pose: Pose, heights: Float32Array): PocketView {
    // Along this, heights grow in the world.
    const up = new THREE.Vector3(-leanX, 1, -leanZ).applyMatrix3(pose.turn.clone().transpose());
    const { x: a, y: b, z: c } = up, { x, y, z } = pose.middle;
    for (let i = 0; i < heights.length; i++) heights[i] = a * (points[3 * i]! - x) + b * (points[3 * i + 1]! - y) + c * (points[3 * i + 2]! - z);
    heights.sort();
    const specks = volume / SPECK, last = heights.length - 1;
    const k = Math.min(last - 1e-3, specks), low = Math.max(0, Math.floor(k));
    const level = volume <= 0 || last < 0 ? -1e3 : last === 0 ? heights[0]! + GRAIN / 2 : heights[low]! + (heights[low + 1]! - heights[low]!) * (k - low);
    return { pose, up, level, full: Math.min(1, specks / heights.length) };
  }

  private sway(one: Held, state: BodyState, dt: number, gravity: number): void {
    const { pocket, view: before } = one;
    const moved = one.speed === null || state.velocity.some((v) => v !== 0);
    const pose = moved ? poseOf(state) : before.pose;
    const speed = pose.place.clone().sub(before.pose.place).divideScalar(dt);
    const { damping } = thicknessOf(pocket.liquid);
    if (gravity > 0) {
      // A jelly that starts, stops or lands leaves its liquid behind for a moment.
      const push = (now: number, last: number) => THREE.MathUtils.clamp((now - last) / gravity / dt, -2, 2) * -(SWAY ** 2) * dt;
      pocket.swingX += push(speed.x, one.speed?.x ?? speed.x);
      pocket.swingZ += push(speed.z, one.speed?.z ?? speed.z);
    }
    one.speed = speed;
    const [toX, toZ] = gravity > 0 ? this.slope(one) : [0, 0];
    const steps = Math.ceil(dt * 240), h = dt / steps, fade = Math.exp(-2 * damping * SWAY * h);
    for (let i = 0; i < steps; i++) {
      pocket.swingX = (pocket.swingX - SWAY ** 2 * h * (pocket.leanX - toX)) * fade;
      pocket.swingZ = (pocket.swingZ - SWAY ** 2 * h * (pocket.leanZ - toZ)) * fade;
      pocket.leanX += pocket.swingX * h;
      pocket.leanZ += pocket.swingZ * h;
      const lean = Math.hypot(pocket.leanX, pocket.leanZ);
      if (lean > STEEPEST) pocket.leanX *= STEEPEST / lean, pocket.leanZ *= STEEPEST / lean;
    }
    const rests = Math.hypot(pocket.leanX - toX, pocket.leanZ - toZ) < 0.004 && Math.hypot(pocket.swingX, pocket.swingZ) < 0.05;
    one.still = !moved && rests && one.spouts.size === 0;
    if (one.still && toX === 0 && toZ === 0) pocket.leanX = pocket.leanZ = pocket.swingX = pocket.swingZ = 0;
    const same = one.shown === pocket.volume && before.pose === pose && before.up.distanceTo(this.upOf(pocket, pose)) < CALM;
    if (same) return;
    one.view = this.look(pocket, pose, one.heights);
    one.shown = pocket.volume;
    const { view, seen } = one;
    if (view.pose === seen.pose && Math.abs(view.level - seen.level) < CALM && view.up.distanceTo(seen.up) < CALM) return;
    one.seen = view;
    this.version++;
  }

  private upOf({ leanX, leanZ }: Pocket, { turn }: Pose): THREE.Vector3 {
    return new THREE.Vector3(-leanX, 1, -leanZ).applyMatrix3(turn.clone().transpose());
  }

  /** Thick liquid that runs out of an opening slopes down to it. */
  private slope({ pocket: { openings }, view, spouts }: Held): [number, number] {
    let x = 0, z = 0;
    for (const { key, side } of openings) {
      const rate = spouts.get(key)?.rate ?? 0;
      if (rate === 0) continue;
      const out = side.normal.clone().applyMatrix3(view.pose.back.clone().transpose()).setY(0);
      if (out.length() < 0.3) continue;
      out.normalize().multiplyScalar(-Math.min(SLOPE, PULL * rate));
      x += out.x;
      z += out.z;
    }
    return [x, z];
  }

  /** How far the other side of a cut is away from this one, and which piece it is. */
  private across(id: number, { key, middle }: Opening, pose: Pose): { gap: number; other: Held | null } {
    const here = toWorld(pose, ...middle), there = new THREE.Vector3();
    let gap = Infinity, other: Held | null = null;
    for (const [otherId, one] of this.held) {
      if (otherId === id || !one.pocket.openings.some((opening) => opening.key === key)) continue;
      const far = toWorld(one.view.pose, ...middle, there).distanceTo(here);
      if (far < gap) gap = far, other = one;
    }
    return { gap, other };
  }

  /** Lets out what stands above the edge of an opening. */
  private pour(id: number, one: Held, dt: number): void {
    const { pocket, view } = one, kind = this.names.indexOf(pocket.liquid), { pour } = this.kinds[kind]!;
    for (const opening of pocket.openings) {
      const { key, points } = opening;
      let press = 0, lowest = Infinity, low = -1;
      for (let i = 0; i < points.length; i += 3) {
        const height = heightOf(view, points[i]!, points[i + 1]!, points[i + 2]!), deep = view.level - COAT - height;
        if (height < lowest) lowest = height, low = i;
        if (deep > 0) press += deep;
      }
      let spout = one.spouts.get(key);
      if (press <= 0 || pocket.volume <= 0) {
        this.shut(one, key);
        continue;
      }
      const { gap, other } = this.across(id, opening, view.pose);
      const at = toWorld(view.pose, points[low]!, points[low + 1]!, points[low + 2]!);
      let volume = Math.min(pocket.volume, pour * press * GRAIN ** 2 * dt);
      if (other && gap < JOINED) {
        const above = surfaceAt(one, at) - surfaceAt(other, at), room = (other.pocket.points.length / 3) * SPECK * 0.97 - other.pocket.volume;
        const over = Math.min(4 * volume, room, above * 0.1 * pocket.volume);
        if (over > 1e-6) {
          pocket.volume -= over;
          other.pocket.volume += over;
          other.still = false;
          one.still = false;
          volume = Math.max(0, Math.min(volume, pocket.volume));
        }
      }
      volume *= THREE.MathUtils.smoothstep(gap, SHUT, APART);
      if (volume < 1e-8) {
        this.shut(one, key);
        continue;
      }
      if (!spout) {
        one.spouts.set(key, (spout = { thread: ++this.threads, at, due: 0, last: null, rate: 0 }));
        if (volume / dt > 0.02) this.onGush?.(at, Math.min(1, (5 * volume) / dt));
      }
      // Between two halves that touch it stands level.
      spout.rate += ((gap < JOINED ? 0 : volume / dt) - spout.rate) * (1 - Math.exp(-8 * dt));
      // The lowest point can jump from one side to the other.
      spout.at.lerp(at, 1 - Math.exp(-14 * dt));
      pocket.volume -= volume;
      spout.due += volume;
      one.still = false;
      this.feed(spout, volume / dt, opening, one, kind);
    }
  }

  /** What was about to leave an opening goes back. */
  private shut(one: Held, key: number): void {
    one.pocket.volume += one.spouts.get(key)?.due ?? 0;
    one.spouts.delete(key);
  }

  /** Makes beads of what has come out of an opening. */
  private feed(spout: Spout, rate: number, { side }: Opening, { pocket, view }: Held, kind: number): void {
    const { at, last } = spout, drips = rate < TRICKLE;
    if (drips ? spout.due < DRIP : last && !last.landed && Math.hypot(last.x - at.x, last.y - at.y, last.z - at.z) < BEAD) return;
    if (this.beads.length >= MOST_BEADS) return;
    const out = side.normal.clone().applyMatrix3(view.pose.back.clone().transpose()).normalize();
    const start = at.clone();
    if (out.y > 0.5) {
      // It runs over the edge of a cup where that is lowest.
      const middle = toWorld(view.pose, ...middleOf(pocket.points)), inside = coreField(CORES[pocket.mould]), p = new THREE.Vector3();
      out.set(at.x - middle.x, 0, at.z - middle.z).normalize();
      for (let i = 0; i < 24 && inside(...toRest(view.pose, start.x, start.y, start.z, p).toArray()) < 0.02; i++) start.addScaledVector(out, 0.03);
      start.y += 0.01;
    }
    const flat = Math.hypot(out.x, out.z) || 1, speed = 0.35 + 1.2 * Math.sqrt(rate);
    const bead: Bead = {
      thread: drips ? 0 : spout.thread, kind, volume: spout.due, x: start.x + 0.01 * out.x, y: start.y + 0.01 * out.y, z: start.z + 0.01 * out.z,
      vx: out.x * speed, vy: out.y * speed - 0.2, vz: out.z * speed, wide: 1 + Math.min(2.2, 14 * rate), sideX: -out.z / flat, sideZ: out.x / flat, landed: false,
    };
    spout.due = 0;
    spout.last = drips ? null : bead;
    this.beads.push(bead);
  }

  private fall(dt: number, weight: number): void {
    const { beads, kinds, puddle } = this;
    this.draw(dt);
    const before = new Map<number, Bead>();
    for (const bead of beads) {
      if (bead.landed) {
        if (bead.thread > 0) before.set(bead.thread, bead);
        continue;
      }
      const { fall, crawl } = kinds[bead.kind]!;
      bead.vy -= weight * dt;
      const loose = Math.exp((-weight / (bead.thread > 0 ? fall : 3 * fall)) * dt);
      bead.vy *= loose;
      if (bead.thread > 0) {
        bead.vx *= loose;
        bead.vz *= loose;
        // Neighbours in a thread drag each other along.
        const next = before.get(bead.thread);
        if (next && !next.landed) {
          const pull = Math.min(0.5, 10 * dt);
          const dx = pull * (next.vx - bead.vx), dy = 0.4 * pull * (next.vy - bead.vy), dz = pull * (next.vz - bead.vz);
          bead.vx += dx, bead.vy += dy, bead.vz += dz;
          next.vx -= dx, next.vz -= dz;
        }
        before.set(bead.thread, bead);
      }
      bead.x += bead.vx * dt;
      bead.y += bead.vy * dt;
      bead.z += bead.vz * dt;
      bead.wide += (1 - bead.wide) * Math.min(1, 2.5 * dt);
      const radius = Math.cbrt(bead.volume * 0.24);
      // What a blow has thrown up does not cling to anything before it comes down.
      if (bead.thread > 0 || bead.vy < 0) this.meet(bead, radius, crawl, dt);
      if (bead.landed || bead.y > puddle.depthAt(bead.x, bead.z) + 0.3 * radius) continue;
      bead.landed = true;
      bead.y = 0.5 * puddle.depthAt(bead.x, bead.z);
      puddle.add(bead.kind, bead.x, bead.z, bead.volume, 1.6 * radius);
      bead.volume = 0;
    }
    this.sweep();
  }

  /** Surface tension: threads get straight and short, and the ends of a broken one gather into drops. */
  private draw(dt: number): void {
    const last = new Map<number, [Bead, Bead | null]>();
    for (const bead of this.beads) {
      if (bead.thread === 0) continue;
      const [next, after] = last.get(bead.thread) ?? [null, null];
      last.set(bead.thread, [bead, next]);
      if (!next) continue;
      const dx = next.x - bead.x, dy = next.y - bead.y, dz = next.z - bead.z, far = Math.hypot(dx, dy, dz);
      const radius = Math.cbrt(0.24 * (bead.volume + next.volume));
      if (!bead.landed && !next.landed && radius < BLOB && far < 0.7 * radius) {
        const share = bead.volume / (bead.volume + next.volume);
        next.x -= share * dx, next.y -= share * dy, next.z -= share * dz;
        next.vx += share * (bead.vx - next.vx), next.vy += share * (bead.vy - next.vy), next.vz += share * (bead.vz - next.vz);
        next.volume += bead.volume;
        bead.volume = 0;
        bead.thread = 0;
        bead.landed = true;
        last.set(next.thread, [next, after]);
        continue;
      }
      if (far > 0.6 || far < 1e-4) continue;
      const pull = (TENSION * dt) / far;
      if (!bead.landed) bead.vx += pull * dx, bead.vy += pull * dy, bead.vz += pull * dz;
      if (next.landed) continue;
      next.vx -= pull * dx, next.vy -= pull * dy, next.vz -= pull * dz;
      if (!after) continue;
      const even = Math.min(0.4, STRAIGHTEN * dt);
      next.x += even * ((bead.x + after.x) / 2 - next.x);
      next.y += even * ((bead.y + after.y) / 2 - next.y);
      next.z += even * ((bead.z + after.z) / 2 - next.z);
    }
  }

  /** Keeps a bead out of the jelly that it came from, where it sticks and crawls, and lets it fall into open pockets. */
  private meet(bead: Bead, radius: number, crawl: number, dt: number): void {
    const p = new THREE.Vector3(), g = new THREE.Vector3();
    for (const one of this.held.values()) {
      const { pocket, view } = one, { pose } = view;
      if ((bead.x - pose.place.x) ** 2 + (bead.y - pose.place.y) ** 2 + (bead.z - pose.place.z) ** 2 > 4) continue;
      toRest(pose, bead.x, bead.y, bead.z, p);
      const { depth, side } = depthIn(pocket, p);
      if (depth > 0.6 * radius) continue;
      if (side) g.copy(side.normal);
      else {
        const e = 0.01, { field } = MOULD_FIELDS[pocket.mould], d = field(p.x, p.y, p.z);
        g.set(field(p.x + e, p.y, p.z) - d, field(p.x, p.y + e, p.z) - d, field(p.x, p.y, p.z + e) - d);
      }
      g.applyMatrix3(pose.back.clone().transpose()).normalize();
      // On the liquid in a cup as well as under it. What is too much for a full one runs over its edge.
      const over = side !== null && g.y > 0.5;
      if ((depth < 0 || over) && !one.squashed && this.names[bead.kind] === pocket.liquid && pocket.openings.length > 0 && coreField(CORES[pocket.mould])(p.x, p.y, p.z) < 0) {
        pocket.volume += bead.volume;
        one.still = false;
        bead.volume = 0;
        bead.landed = true;
        return;
      }
      const out = Math.min(0.08, 0.6 * radius - depth);
      bead.x += g.x * out;
      bead.y += g.y * out;
      bead.z += g.z * out;
      // It clings to the wall, even where that leans over a little.
      const into = bead.vx * g.x + bead.vy * g.y + bead.vz * g.z;
      if (into < 0 || g.y > -0.35) bead.vx -= into * g.x, bead.vy -= into * g.y, bead.vz -= into * g.z;
      if (g.y > 0.7) {
        // Nothing stays on top of a jelly: it spreads out until it finds the edge.
        const x = bead.x - pose.place.x, z = bead.z - pose.place.z, far = Math.hypot(x, z) || 1, push = 6 * crawl * dt;
        bead.vx += (push * x) / far;
        bead.vz += (push * z) / far;
      }
      const speed = Math.hypot(bead.vx, bead.vy, bead.vz);
      if (speed > crawl) {
        const slow = 1 + (crawl / speed - 1) * (1 - Math.exp(-18 * dt));
        bead.vx *= slow, bead.vy *= slow, bead.vz *= slow;
      }
      bead.wide += (2.4 - bead.wide) * Math.min(1, 5 * dt);
    }
  }

  /** Takes away what has landed, but leaves the end of each thread that is still on its way. */
  private sweep(): void {
    const { beads } = this;
    this.beads = beads.filter((bead, i) => {
      if (!bead.landed) return Math.abs(bead.x) < 12 && Math.abs(bead.z) < 12 && bead.y > -2;
      if (bead.thread === 0) return false;
      const next = beads.slice(i + 1).find((other) => other.thread === bead.thread);
      return next !== undefined && !next.landed;
    });
  }
}

const heightOf = ({ up, pose: { middle } }: PocketView, x: number, y: number, z: number): number =>
  up.x * (x - middle.x) + up.y * (y - middle.y) + up.z * (z - middle.z);

function middleOf(points: ArrayLike<number>): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i += 3) x += points[i]!, y += points[i + 1]!, z += points[i + 2]!;
  const share = 3 / points.length;
  return [x * share, y * share, z * share];
}

/** How high above the table the liquid stands over a place, if its surface went on that far. */
const surfaceAt = ({ pocket: { leanX, leanZ }, view: { level, pose: { place } } }: Held, { x, z }: THREE.Vector3): number =>
  place.y + level + leanX * (x - place.x) + leanZ * (z - place.z);

/** How deep a point at rest is in a piece, negative inside, and the cut that is nearest, if no other wall is nearer. */
function depthIn({ mould, sides }: Pocket, { x, y, z }: THREE.Vector3): { depth: number; side: Side | null } {
  let depth = MOULD_FIELDS[mould].field(x, y, z), side: Side | null = null;
  for (const one of sides) {
    const { normal: n, reach } = one, d = n.x * x + n.y * y + n.z * z - reach;
    if (d > depth) depth = d, side = one;
  }
  return { depth, side };
}

/** Where a thread is thin enough to break, for whoever draws it. */
export const breaks = (radius: number): boolean => radius < THINNEST;
