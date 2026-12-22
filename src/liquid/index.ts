import * as THREE from "three";
import type { BodyState, CutPlane, MouldId, Vec3 } from "../core/types";
import { CORES, coreField } from "../geometry/core";
import { thicknessOf, type Thickness } from "./kinds";
import { GAP, Loose, MOST, PARTICLE } from "./loose";
import { cubeAt, cubesOf, GRAIN, pointsIn, pointsOn, poseOf, SPECK, toRest, toWorld, type Opening, type Pocket, type Pose, type Side } from "./pocket";
import { Puddle, type PuddleShot } from "./puddle";
import { depthIn, speedAt, type Solid } from "./walls";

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
/** A level that has turned or gone down by less than this looks the same. */
const CALM = 2e-4;
/** Downward acceleration of what runs out, as a part of that of jelly. */
const WEIGHT = 0.5;
/** A blow makes no more particles than this. */
const MOST_SPLASH = 600;

/** Where liquid leaves a pocket now. */
interface Spout {
  /** What each point of the opening has let through that is not yet enough for a particle. */
  readonly due: Float32Array;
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
  readonly loose: Int16Array;
  readonly puddle: PuddleShot;
  readonly bytes: number;
}

interface Held extends Solid {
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
}

/** Tells that liquid has begun to run out. `strength` is 0 to 1. */
export type Gush = (at: THREE.Vector3, strength: number) => void;

/**
 * All liquid: what is in pockets, what is on its way down and what stands on the table. None is ever lost on the way.
 *
 * In a pocket it has a flat surface, which leans when the piece is moved. A cut divides it by where it is. From then on
 * only what stands higher than the lowest edge of an opening can leave, as fast as the depth there presses it out. It
 * goes down as particles that hold together, and joins the puddle.
 */
export class Liquids {
  readonly puddle: Puddle;
  readonly loose: Loose;
  onGush: Gush | null = null;
  /** Grows whenever anything looks different. */
  version = 0;
  private readonly kinds: readonly Thickness[];
  private readonly held = new Map<number, Held>();
  private cuts = 0;
  private seed = 1;

  /** `names` are the ids of all liquids, the thickest first. */
  constructor(private readonly names: readonly string[]) {
    this.kinds = names.map(thicknessOf);
    this.puddle = new Puddle(this.kinds);
    this.loose = new Loose(this.kinds);
  }

  clear(): void {
    this.held.clear();
    this.loose.clear();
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
    let sum = this.puddle.volume + this.loose.total;
    for (const { pocket, spouts } of this.held.values()) {
      sum += pocket.volume;
      for (const { due } of spouts.values()) sum += total(due);
    }
    return sum;
  }

  get moves(): boolean {
    return this.puddle.moves || this.loose.count > 0 || [...this.held.values()].some(({ still }) => !still);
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
    const { pocket, view: { pose } } = one, volume = share * pocket.volume;
    const count = Math.min(Math.ceil(volume / PARTICLE), MOST_SPLASH, MOST - this.loose.count);
    if (count <= 0) return;
    pocket.volume -= volume;
    if (share === 1) one.takes = false;
    const kind = this.names.indexOf(pocket.liquid), p = new THREE.Vector3(), way = new THREE.Vector3(), rest = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const pick = 3 * Math.floor((this.random() * pocket.points.length) / 3), angle = 2 * Math.PI * this.random();
      toWorld(pose, pocket.points[pick]!, pocket.points[pick + 1]!, pocket.points[pick + 2]!, p);
      way.set(Math.cos(angle), 0.3 + this.random(), Math.sin(angle)).normalize();
      for (let k = 0; k < 40 && depthIn(pocket, toRest(pose, p.x, p.y, p.z, rest)).depth < GAP / 2; k++) p.addScaledVector(way, GAP);
      const speed = force * (0.8 + 3 * this.random());
      this.loose.add(kind, volume / count, p.x, Math.max(0.05, p.y), p.z, way.x * speed, way.y * speed, way.z * speed);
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
    if (this.loose.count > 0) {
      const solids = [...this.held.values()];
      this.loose.step(dt, WEIGHT * gravity, solids, this.puddle).forEach((volume, i) => {
        if (volume === 0) return;
        solids[i]!.pocket.volume += volume;
        solids[i]!.still = false;
      });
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
      [id, { ...pocket, volume: [...spouts.values()].reduce((sum, { due }) => sum + total(due), pocket.volume) }]));
    const loose = this.loose.save(), puddle = this.puddle.save();
    return { pockets, loose, puddle, bytes: loose.byteLength + puddle.bytes + 100 * pockets.size };
  }

  /** Goes back to a moment. The bodies are those of that moment, in their places. */
  load({ pockets, loose, puddle }: LiquidShot, bodies: Iterable<BodyState>): void {
    this.held.clear();
    for (const state of bodies) {
      const pocket = pockets.get(state.id);
      if (pocket) this.hold(state, { ...pocket });
    }
    this.loose.load(loose);
    this.puddle.load(puddle);
    this.version++;
  }

  private random(): number {
    return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647;
  }

  private hold(state: BodyState, pocket: Pocket): void {
    const heights = new Float32Array(pocket.points.length / 3), pose = poseOf(state), view = this.look(pocket, pose, heights);
    const { nodeRest } = state.shape.lattice, { x, y, z } = pose.middle;
    let reach = 0;
    for (let i = 0; i < nodeRest.length; i += 3) reach = Math.max(reach, Math.hypot(nodeRest[i]! - x, nodeRest[i + 1]! - y, nodeRest[i + 2]! - z));
    this.held.set(state.id, { pocket, heights, view, seen: view, pose, last: pose, took: 1, reach: 1.1 * reach + GAP, spouts: new Map(), speed: null, still: false, shown: pocket.volume, takes: true });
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
    one.last = before.pose;
    one.pose = pose;
    one.took = dt;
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
      const { key, points } = opening, deep = new Float32Array(points.length / 3);
      let press = 0, lowest = Infinity, low = -1;
      for (let i = 0; i < deep.length; i++) {
        const height = heightOf(view, points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!);
        if (height < lowest) lowest = height, low = 3 * i;
        press += deep[i] = Math.max(0, view.level - COAT - height);
      }
      if (press <= 0 || pocket.volume <= 0) {
        this.shut(one, key);
        continue;
      }
      const { gap, other } = this.across(id, opening, view.pose), at = toWorld(view.pose, points[low]!, points[low + 1]!, points[low + 2]!);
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
      let spout = one.spouts.get(key);
      if (!spout) {
        one.spouts.set(key, (spout = { due: new Float32Array(deep.length), rate: 0 }));
        if (volume / dt > 0.02) this.onGush?.(at, Math.min(1, (5 * volume) / dt));
      }
      // Between two halves that touch it stands level.
      spout.rate += ((gap < JOINED ? 0 : volume / dt) - spout.rate) * (1 - Math.exp(-8 * dt));
      one.still = false;
      const { due } = spout;
      for (let i = 0; i < deep.length; i++) {
        // Without room for more particles it has to wait.
        if (deep[i] === 0 || due[i]! > 2 * PARTICLE) continue;
        const share = (volume * deep[i]!) / press;
        due[i]! += share;
        pocket.volume -= share;
        if (due[i]! >= PARTICLE && this.release(one, opening, 3 * i, kind, pour * deep[i]!)) due[i]! -= PARTICLE;
      }
    }
  }

  /** What was about to leave an opening goes back. */
  private shut(one: Held, key: number): void {
    const spout = one.spouts.get(key);
    if (!spout) return;
    one.pocket.volume += total(spout.due);
    one.spouts.delete(key);
  }

  /** Lets a particle out of a point of an opening. Returns whether there was room for it. */
  private release(one: Held, { side, points }: Opening, i: number, kind: number, speed: number): boolean {
    const { pocket, view: { pose } } = one;
    const out = side.normal.clone().applyMatrix3(pose.back.clone().transpose()).normalize();
    const start = toWorld(pose, points[i]!, points[i + 1]!, points[i + 2]!), away = 0.35 * GRAIN;
    // Not all from the points of the grid.
    const jitter = new THREE.Vector3(this.random() - 0.5, this.random() - 0.5, this.random() - 0.5);
    start.addScaledVector(jitter.addScaledVector(out, -jitter.dot(out)), away);
    if (out.y > 0.5) {
      // It runs over the edge of a cup.
      const middle = toWorld(pose, ...middleOf(pocket.points)), inside = coreField(CORES[pocket.mould]), p = new THREE.Vector3();
      const over = new THREE.Vector3(start.x - middle.x, 0, start.z - middle.z).normalize();
      over.addScaledVector(out, -over.dot(out)).normalize();
      for (let k = 0; k < 24 && inside(...toRest(pose, start.x, start.y, start.z, p).toArray()) < 0.01; k++) start.addScaledVector(over, 0.03);
      start.addScaledVector(out, 0.5 * GAP);
      out.copy(over);
    } else start.addScaledVector(out, 0.5 * GAP);
    const { x, y, z } = speedAt(start, one);
    return this.loose.add(kind, PARTICLE, start.x, start.y, start.z, x + out.x * speed, y + out.y * speed, z + out.z * speed);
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

const total = (list: Float32Array): number => list.reduce((sum, value) => sum + value, 0);
