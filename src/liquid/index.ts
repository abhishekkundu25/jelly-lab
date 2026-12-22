import * as THREE from "three";
import type { BodyState, MouldId, Vec3 } from "../core/types";
import { CORES, coreField } from "../geometry/core";
import { aboveSurface, copyAir, findSurface, levelAir, moveAir, type Surface } from "./air";
import { Inside } from "./inside";
import { thicknessOf, type Thickness } from "./kinds";
import { GAP, HEAVY, Loose, MOST, PARTICLE, type Level } from "./loose";
import { cubeAt, cubesOf, GRAIN, pocketTest, pointsIn, pointsOn, poseOf, roomIn, SPECK, toRest, toWorld, type Opening, type Pocket, type Pose, type Side } from "./pocket";
import { Puddle, type PuddleShot } from "./puddle";
import type { Thermostat } from "./thermostat";
import { depthIn, speedAt, type Solid } from "./walls";

export { poseOf, sidesOf, type Side } from "./pocket";

/** Share of a pocket that is filled. The rest is air. */
const FULL = 0.8;
/** An opening pours less while the other side of the cut is nearer than `APART`, and nothing at all when it is shut. */
const APART = 0.16, SHUT = 0.075;
/** Without weight all of it comes loose when a cut opens this far, while both sides still hang together. */
const PARTS = 0.015;
/** Liquid goes from one side of a cut to the other while they are this near. */
const JOINED = 0.1;
/** A layer this thin stays on the walls. */
const COAT = 0.012;
/** A pocket that is faster than this takes its liquid along for the rest of the way, or its walls would run over it. */
const FASTEST = 9;
/** A surface that has turned or gone down by less than this looks the same. */
const CALM = 2e-4;
/** Downward acceleration of what runs out, as a part of that of jelly. */
const WEIGHT = 0.5;
/** A blow makes no more particles than this. */
const MOST_SPLASH = 600;
/** An opening pours when this much would have run out. Less only sloshes at the rim. */
const SPILL = 3 * PARTICLE;
/** Particles in the hidden pour of the thermostat. */
const TRIAL = 512;
/** All of the liquid comes loose when more than this stands above the rim. Less runs over it bit by bit, which costs far less but makes strings. */
const MUCH = 100 * PARTICLE;
/** More than `HEAVY` while there is little room for more particles. */
const HEAVIEST = 1.4;
/** Seconds in which particles replace a level in the picture, and the other way round. */
const HAND_OVER = 0.1, HAND_BACK = 0.4;
/** Particles in a cup lie still when their middle and their volume have stayed this near to the mean of the last `LATELY` seconds for so long. */
const NEAR = 0.006, SAME = 0.02, LATELY = 0.25, WAIT = 0.4;
/** For the smallest particles, as is what follows. The mesh of what stands out of an opening reaches around particles outside it up to here, and those inside up to there. */
const OUTSIDE = 0.16, INSIDE = 0.075;
/** Liquid that stands out by less than the first is not in the mesh, or it would be seen twice, and by more than the second it is, all of it. */
const FLUSH = GAP / 2, PROUD = GAP;

/** What to show of the liquid in one piece. */
export interface PocketView {
  readonly pose: Pose;
  readonly surface: Surface;
  /** 0 to 1. */
  readonly full: number;
  /** Shown instead of the surface while the liquid is particles. */
  readonly inside: Inside | null;
}

/** Liquid outside the pockets, as the skin needs it. */
export type Drops = Pick<Loose, "count" | "place" | "volume" | "kind" | "wall" | "pairs" | "pair" | "close" | "gap">;

/** A piece of jelly, and the cuts that made it of its mould, or null if it has another shape. */
export interface Body {
  readonly state: BodyState;
  readonly surface: { readonly position: Float32Array };
  readonly mould: MouldId;
  readonly sides: readonly Side[] | null;
}

interface HeldShot {
  readonly pocket: Pocket;
  readonly takes: boolean;
}

/** Everything at one moment, to come back to it. */
export interface LiquidShot {
  readonly pockets: ReadonlyMap<number, HeldShot>;
  readonly loose: Int16Array;
  /** How large the particles were. */
  readonly level: Level;
  readonly puddle: PuddleShot;
  readonly bytes: number;
}

interface Held extends Solid {
  view: PocketView;
  /** Room to sort the points in. */
  readonly sorted: Float32Array;
  /** Velocity of the piece in the last step. */
  speed: THREE.Vector3 | null;
  still: boolean;
  /** The volume that the view is of. */
  shown: number;
  /** The view when `version` last grew for it. */
  seen: PocketView;
  /** What would have run out of its openings by now. */
  due: number;
  inside: Inside | null;
  /** How much the particles count in the picture, 0 to 1. */
  mix: number;
  /** The volume of the particles in it and their middle, now and as a running mean, and for how long both have hardly changed. */
  within: number;
  readonly middle: THREE.Vector3;
  readonly mean: { within: number; readonly middle: THREE.Vector3 };
  calm: number;
  /** A blow has thrown all of it out. */
  emptied: boolean;
}

/** Tells that liquid has begun to run out. `strength` is 0 to 1. */
export type Gush = (at: THREE.Vector3, strength: number) => void;

/**
 * All liquid: what is in pockets, what is on its way and what stands on the table. None is ever lost on the way.
 *
 * In a closed pocket, or in a cup that holds it, liquid is only a volume with a surface, see air.ts. Once it can get out
 * of a cut, all of it becomes particles, inside the pocket as well, which move as the jelly and gravity make them. When
 * the rest of them lies still in a cup, it has a surface again.
 */
export class Liquids {
  readonly puddle: Puddle;
  readonly loose: Loose;
  onGush: Gush | null = null;
  /** Chooses how finely loose liquid is divided. Without it, as finely as can be. */
  thermostat: Thermostat | null = null;
  /** Grows whenever anything looks different. */
  version = 0;
  private readonly kinds: readonly Thickness[];
  private readonly held = new Map<number, Held>();
  /** Pieces without a pocket, which loose liquid runs along. Empty while there is none. */
  private bare = new Map<number, Solid>();
  /** Pieces that are gone, with particles in them that go as well. */
  private leaving: Solid[] = [];
  /** Where loose liquid was after the last step, and whether it lies still. */
  private readonly lay = new Float32Array(3 * MOST);
  private lying = 0;
  private rests = false;
  private cuts = 0;
  private seed = 1;
  private readonly shownWall = new Float32Array(4 * MOST);
  private readonly shownVolume = new Float32Array(MOST);
  /** How far each particle stands out of the opening it is in or in front of, or the most that a neighbour of it does. */
  private readonly out = new Float32Array(MOST);

  /** `names` are the ids of all liquids, the thickest first. */
  constructor(private readonly names: readonly string[]) {
    this.kinds = names.map(thicknessOf);
    this.puddle = new Puddle(this.kinds);
    this.loose = new Loose(this.kinds);
  }

  clear(): void {
    this.held.clear();
    this.bare.clear();
    this.leaving = [];
    this.loose.clear();
    this.puddle.clear();
    this.puddle.show();
    this.version++;
  }

  /** Fills the pocket of a whole jelly. */
  fill(state: BodyState, mould: MouldId, liquid: string): void {
    const points = pointsIn(mould);
    this.hold(state, { mould, liquid, points, openings: [], sides: [], volume: (FULL * points.length * SPECK) / 3, air: levelAir() }, true);
  }

  /** The liquid went with the piece, unless all of it was thrown out before. */
  remove(id: number): void {
    const one = this.held.get(id);
    if (!one) return;
    if (!one.takes && !one.emptied && one.within > 0) this.leaving.push({ ...one, takes: true });
    this.held.delete(id);
    this.version++;
  }

  viewOf(id: number): PocketView | undefined {
    return this.held.get(id)?.view;
  }

  /** Whether part of a pocket is in this piece, full or empty. */
  has(id: number): boolean {
    return this.held.has(id);
  }

  volumeIn(id: number): number {
    const one = this.held.get(id);
    return one ? one.pocket.volume + one.within : 0;
  }

  /** All liquid there is. */
  get volume(): number {
    return [...this.held.values()].reduce((sum, { pocket }) => sum + pocket.volume, this.puddle.volume + this.loose.total);
  }

  get moves(): boolean {
    return this.puddle.moves || (this.loose.count > 0 && !this.rests) || [...this.held.values()].some(({ still }) => !still);
  }

  /** The particles for the skin. Of those in a pocket it shows only what stands out of the opening. */
  get drops(): Drops {
    const { count, place, kind, pairs, pair, close, gap } = this.loose;
    return { count, place, kind, pairs, pair, close, gap, wall: this.shownWall, volume: this.shownVolume };
  }

  /** Divides the pocket of a piece that was cut, if it has one. The pose is the one from before, and each side belongs to one part. */
  split(id: number, pose: Pose, parts: readonly BodyState[], cuts: readonly Side[]): void {
    const whole = this.held.get(id);
    if (!whole) return;
    this.held.delete(id);
    this.version++;
    const { pocket, takes } = whole, { points, openings, mould, liquid, air } = pocket;
    const surface = findSurface(pocket, pose, whole.sorted), spot = new THREE.Vector3();
    const { normal: across, reach } = cuts[0]!;
    const key = ++this.cuts, fresh = pointsOn(mould, across.clone().multiplyScalar(reach), across);
    const size = parts[0]!.shape.lattice.cellSize;
    const cubes = parts.map(cubesOf), poses = parts.map(poseOf);
    const inside = (x: number, y: number, z: number) => pocket.sides.every(({ normal: n, reach: far }) => n.x * x + n.y * y + n.z * z < far + 1e-4);
    /** The part that has a point. */
    const ownerOf = (x: number, y: number, z: number): number => {
      const cube = cubeAt(x, y, z, size);
      let same = 0;
      for (let i = 0; i < parts.length; i++) {
        const { normal: n, reach: far } = cuts[i]!;
        if (n.x * x + n.y * y + n.z * z > far) continue;
        if (cubes[i]!.has(cube)) return i;
        same = i;
      }
      return same;
    };
    const mine = parts.map(() => [] as number[]), wet = parts.map(() => 0);
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i]!, y = points[i + 1]!, z = points[i + 2]!, owner = ownerOf(x, y, z);
      mine[owner]!.push(x, y, z);
      if (aboveSurface(surface, toWorld(pose, x, y, z, spot).sub(pose.place)) <= 0) wet[owner]!++;
    }
    // Of a last drop no point may be wet.
    const shares = wet.some((count) => count > 0) ? wet : mine.map(({ length }) => length), all = shares.reduce((sum, share) => sum + share, 0);
    const divided = openings.map((opening) => {
      const lists = parts.map(() => [] as number[]);
      for (let i = 0; i < opening.points.length; i += 3) {
        const x = opening.points[i]!, y = opening.points[i + 1]!, z = opening.points[i + 2]!;
        lists[ownerOf(x, y, z)]!.push(x, y, z);
      }
      return lists;
    });
    parts.forEach((part, i) => {
      if (mine[i]!.length === 0) return;
      const side = cuts[i]!;
      const cut: number[] = [];
      for (let k = 0; k < fresh.length; k += 3) {
        const x = fresh[k]!, y = fresh[k + 1]!, z = fresh[k + 2]!;
        if (inside(x, y, z) && cubes[i]!.has(cubeAt(x + 0.02 * side.normal.x * -1, y - 0.02 * side.normal.y, z - 0.02 * side.normal.z, size))) cut.push(x, y, z);
      }
      const kept: Opening[] = openings.flatMap((opening, k) => (divided[k]![i]!.length > 0 ? [{ ...opening, points: Float32Array.from(divided[k]![i]!) }] : []));
      if (cut.length > 0) kept.push({ key, points: Float32Array.from(cut), middle: middleOf(cut), side });
      const own = copyAir(air);
      own.ball?.at.add(pose.place).sub(poses[i]!.place);
      this.hold(part, { mould, liquid, points: Float32Array.from(mine[i]!), openings: kept, sides: [...pocket.sides, side], volume: (pocket.volume * shares[i]!) / all, air: own }, takes);
    });
  }

  /** Throws a share of the liquid in a piece out to all sides, as a blow does. */
  burst(id: number, share: number, force: number): void {
    const one = this.held.get(id);
    if (!one) return;
    // More than there is room for would seem to go through the jelly, but from a machine all of it has to come out.
    const { gap, particle, level: { most } } = this.loose, { pocket, view: { pose } } = one, volume = share === 1 ? pocket.volume : Math.min(share * pocket.volume, Math.max(0, 0.9 * (most - this.loose.count) * particle));
    if (share === 1) one.takes = false, (one.within = 0), (one.emptied = true);
    if (volume <= 0) return;
    pocket.volume -= volume;
    const count = Math.min(Math.ceil(volume / particle), MOST_SPLASH), kind = this.names.indexOf(pocket.liquid);
    const p = new THREE.Vector3(), way = new THREE.Vector3(), rest = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const pick = 3 * Math.floor((this.random() * pocket.points.length) / 3), angle = 2 * Math.PI * this.random();
      toWorld(pose, pocket.points[pick]!, pocket.points[pick + 1]!, pocket.points[pick + 2]!, p);
      way.set(Math.cos(angle), 0.3 + this.random(), Math.sin(angle)).normalize();
      for (let k = 0; k < 40 && depthIn(pocket, toRest(pose, p.x, p.y, p.z, rest)).depth < gap / 2; k++) p.addScaledVector(way, gap);
      const speed = force * (0.8 + 3 * this.random());
      this.release(kind, volume / count, p.setY(Math.max(0.05, p.y)), way.multiplyScalar(speed));
    }
    one.still = false;
    this.onGush?.(pose.place, 1);
    this.version++;
  }

  /** Makes liquid loose. Without room for more particles it goes down at once. */
  private release(kind: number, volume: number, { x, y, z }: THREE.Vector3, speed: THREE.Vector3): void {
    if (!this.loose.add(kind, volume, x, y, z, speed.x, speed.y, speed.z)) this.puddle.add(kind, x, z, volume, 4 * this.loose.gap);
  }

  /** `gravity` is that of the jelly, with 0 for none. */
  step(dt: number, bodies: Iterable<Body>, gravity: number): void {
    if (dt <= 0) return;
    const all = [...bodies];
    for (const { state } of all) {
      const one = this.held.get(state.id);
      if (one) this.follow(one, state, dt, gravity);
    }
    if (this.thermostat && this.loose.count === 0) this.adapt(this.thermostat, gravity);
    for (const [id, one] of this.held) if (one.takes && one.pocket.volume > 0) this.leak(id, one, dt, gravity);
    const { thermostat } = this, start = thermostat ? performance.now() : 0, { count } = this.loose;
    this.followBare(all, dt);
    if (this.loose.count > 0) {
      for (const one of this.held.values()) if (!one.takes) this.carry(one);
      const solids = [...this.held.values(), ...this.leaving, ...this.bare.values()];
      this.loose.step(dt, WEIGHT * gravity, solids, this.puddle).forEach((volume, i) => {
        if (volume > 0) solids[i]!.pocket.volume += volume;
      });
    }
    this.leaving = [];
    this.rests = this.isWhereItWas();
    if (!this.rests) this.version++;
    this.survey();
    for (const [id, one] of this.held) this.settle(id, one, dt, gravity);
    thermostat?.solved(performance.now() - start, this.rests ? 0 : count, dt);
    if (this.puddle.moves) {
      this.puddle.unblock();
      for (const { surface } of all) this.puddle.block(surface.position);
      this.puddle.update(dt);
    } else if (this.rests) return;
    const { version } = this.puddle;
    this.puddle.show(this.drops);
    if (this.puddle.version !== version) this.version++;
  }

  /** Makes particles as large as they have to be here, while there are none. */
  private adapt(thermostat: Thermostat, gravity: number): void {
    if (this.held.size === 0) return;
    if (thermostat.tries && gravity > 0) thermostat.tryOut(this.loose.rehearse(TRIAL, WEIGHT * gravity, this.puddle), TRIAL);
    const pockets = [...this.held.values()].map(({ pocket }) => pocket);
    const radius = Math.min(...pockets.flatMap(({ mould }) => CORES[mould].flatMap(({ radii }) => radii)));
    this.loose.refine(thermostat.choose(pockets.reduce((sum, { volume }) => sum + volume, 0), radius));
    // So that the first cut need not wait for it.
    for (const { mould } of pockets) this.loose.mould(mould);
  }

  /** Whether the solver has left all loose liquid alone, as it does with what sleeps. */
  private isWhereItWas(): boolean {
    const { lay, lying, loose: { count, place } } = this;
    let same = count === lying;
    for (let i = 0; same && i < 3 * count; i++) same = place[i] === lay[i];
    if (same) return true;
    lay.set(place.subarray(0, 3 * count));
    this.lying = count;
    return false;
  }

  private carry(one: Held): void {
    const { pose, last, reach, took, pocket: { mould, sides } } = one, { place, count, gap } = this.loose;
    let turned = 0;
    for (let k = 0; k < 9; k++) turned += (pose.turn.elements[k]! - last.turn.elements[k]!) ** 2;
    const far = pose.place.distanceTo(last.place) + reach * Math.sqrt(turned), part = 1 - (FASTEST * took) / far;
    if (part <= 0) return;
    const turn = last.turn.clone();
    for (let k = 0; k < 9; k++) turn.elements[k]! += part * (pose.turn.elements[k]! - turn.elements[k]!);
    const on: Pose = { place: last.place.clone().lerp(pose.place, part), turn, back: turn.clone().invert(), middle: pose.middle };
    const field = coreField(CORES[mould]), p = new THREE.Vector3();
    for (let i = 0; i < 3 * count; i += 3) {
      toRest(last, place[i]!, place[i + 1]!, place[i + 2]!, p);
      if (field(p.x, p.y, p.z) > gap / 2 || sides.some(({ normal, reach: end }) => normal.dot(p) > end)) continue;
      toWorld(on, p.x, p.y, p.z, p).toArray(place, i);
    }
    one.last = on;
  }

  /** Moves the walls of the pieces without a pocket, which only loose liquid needs. */
  private followBare(all: readonly Body[], dt: number): void {
    const before = this.bare;
    this.bare = new Map();
    if (this.loose.count === 0) return;
    for (const { state, mould, sides } of all) {
      if (!sides || this.held.has(state.id)) continue;
      const known = before.get(state.id), pose = known && state.velocity.every((v) => v === 0) ? known.pose : poseOf(state);
      const pocket = known?.pocket ?? { mould, liquid: "", points: new Float32Array(0), openings: [], sides, volume: 0, air: levelAir() };
      this.bare.set(state.id, { pocket, pose, last: known?.pose ?? pose, took: dt, reach: known?.reach ?? reachOf(state, pose), takes: true });
    }
  }

  save(): LiquidShot {
    const pockets = new Map([...this.held].map(([id, { pocket, takes }]) => [id, { pocket: { ...pocket, air: copyAir(pocket.air) }, takes }]));
    const loose = this.loose.save(), puddle = this.puddle.save(), { level } = this.loose;
    return { pockets, loose, level, puddle, bytes: loose.byteLength + puddle.bytes + 200 * pockets.size };
  }

  /** Goes back to a moment. The bodies are those of that moment, in their places. */
  load({ pockets, loose, level, puddle }: LiquidShot, bodies: Iterable<BodyState>): void {
    const before = new Map(this.held);
    this.held.clear();
    this.bare.clear();
    this.leaving = [];
    this.rests = false;
    const same = level === this.loose.level;
    this.loose.clear();
    this.loose.refine(level);
    this.loose.load(loose);
    this.puddle.load(puddle);
    for (const state of bodies) {
      const shot = pockets.get(state.id);
      if (!shot) continue;
      const one = this.hold(state, { ...shot.pocket, air: copyAir(shot.pocket.air) }, shot.takes);
      if (!one.takes) one.inside = (same && before.get(state.id)?.inside) || null;
    }
    this.survey();
    for (const one of this.held.values()) if (!one.takes) this.showInside(one);
    this.puddle.show(this.drops);
    this.version++;
  }

  private random(): number {
    return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647;
  }

  private hold(state: BodyState, pocket: Pocket, takes: boolean): Held {
    const sorted = new Float32Array(pocket.points.length / 3), pose = poseOf(state), view = this.look(pocket, pose, sorted);
    const one: Held = {
      pocket, sorted, view, seen: view, pose, last: pose, took: 1, reach: reachOf(state, pose), speed: null, still: false, shown: pocket.volume, takes,
      due: 0, inside: null, mix: takes ? 0 : 1, within: 0, middle: new THREE.Vector3(), mean: { within: 0, middle: new THREE.Vector3() }, calm: 0, emptied: false,
    };
    this.held.set(state.id, one);
    this.version++;
    return one;
  }

  private look(pocket: Pocket, pose: Pose, sorted: Float32Array): PocketView {
    const surface = findSurface(pocket, pose, sorted), over = pocket.volume - SPECK * sorted.length;
    // What does not fit stands above the opening, and runs off.
    const wide = over > 0 ? pocket.openings.reduce((sum, { points }) => sum + (points.length / 3) * GRAIN ** 2, 0) : 0;
    return { pose, surface: wide > 0 ? { ...surface, height: surface.height + over / wide } : surface, full: Math.min(1, pocket.volume / SPECK / sorted.length), inside: null };
  }

  /** Moves the pocket with its piece, and the air in it. */
  private follow(one: Held, state: BodyState, dt: number, gravity: number): void {
    const { pocket, view: before } = one;
    const moved = one.speed === null || state.velocity.some((v) => v !== 0);
    const pose = moved ? poseOf(state) : before.pose;
    one.last = before.pose;
    one.pose = pose;
    one.took = dt;
    const speed = pose.place.clone().sub(before.pose.place).divideScalar(dt), change = speed.clone().sub(one.speed ?? speed);
    one.speed = speed;
    if (!one.takes) {
      // Not before settle() had the time to find out whether it is a cup.
      one.still = !moved && one.calm >= WAIT;
      return;
    }
    const wasStill = one.still && !moved && pocket.volume === one.shown;
    one.still = moveAir(pocket, { change, pose, last: one.last }, thicknessOf(pocket.liquid).damping, dt, gravity) && !moved;
    if (wasStill && one.still) return;
    this.refresh(one);
  }

  /** Finds the surface again, and tells when it looks different. */
  private refresh(one: Held): void {
    const { pocket, pose, sorted, inside, seen } = one;
    const view = (one.view = { ...this.look(pocket, pose, sorted), inside });
    one.shown = pocket.volume;
    if (view.pose === seen.pose && view.inside === seen.inside && alike(view.surface, seen.surface)) return;
    one.seen = view;
    this.version++;
  }

  /** How far the other side of a cut is away from this one, and which piece it is. */
  private across(id: number, { key, middle }: Opening, pose: Pose): { gap: number; other: Held | null } {
    const here = toWorld(pose, ...middle), there = new THREE.Vector3();
    let gap = Infinity, other: Held | null = null;
    for (const [otherId, one] of this.held) {
      if (otherId === id || !one.pocket.openings.some((opening) => opening.key === key)) continue;
      const far = toWorld(one.pose, ...middle, there).distanceTo(here);
      if (far < gap) gap = far, other = one;
    }
    return { gap, other };
  }

  /** How far the surface stands above each point of an opening, all of it together, and where that is most. */
  private pressAt({ view: { surface, pose } }: Held, { points }: Opening): { press: number; deepest: number; at: THREE.Vector3 } {
    const p = new THREE.Vector3(), at = new THREE.Vector3();
    let press = 0, most = 0;
    for (let i = 0; i < points.length; i += 3) {
      const deep = -aboveSurface(surface, toWorld(pose, points[i]!, points[i + 1]!, points[i + 2]!, p).sub(pose.place)) - COAT;
      if (deep <= 0) continue;
      press += deep;
      if (deep > most) most = deep, at.copy(p).add(pose.place);
    }
    return { press, deepest: most, at };
  }

  /** Lets liquid from one half into the other while they touch, and lets all of it loose once it can get out. */
  private leak(id: number, one: Held, dt: number, gravity: number): void {
    const { pocket } = one, { pour } = thicknessOf(pocket.liquid);
    let rate = 0, from: THREE.Vector3 | null = null, twin: Held | null = null, most = 0, deep = 0;
    for (const opening of pocket.openings) {
      const { press, deepest, at } = this.pressAt(one, opening);
      if (press === 0) continue;
      const { gap, other } = this.across(id, opening, one.pose), flow = pour * press * GRAIN ** 2;
      if (gravity > 0 && other?.takes && gap < JOINED) {
        const above = levelAt(one, at) - levelAt(other, at), room = roomIn(other.pocket) - other.pocket.volume;
        const over = Math.min(4 * flow * dt, room, above * 0.1 * pocket.volume);
        if (over > 1e-6) {
          pocket.volume -= over;
          other.pocket.volume += over;
          one.still = other.still = false;
        }
      }
      const open = gravity > 0 ? THREE.MathUtils.smoothstep(gap, SHUT, APART) * flow : gap > PARTS ? SPILL / dt : 0;
      if (open === 0) continue;
      rate += open;
      if (open <= most) continue;
      most = open;
      deep = deepest;
      from = at.addScaledVector(outward(opening, one.pose), this.loose.gap);
      twin = other;
    }
    one.due = rate > 0 ? one.due + rate * dt : 0;
    if (!from || one.due < SPILL) return;
    if ((gravity > 0 && this.standsAbove(one, deep) < MUCH) || !this.spill(one, twin)) {
      const volume = Math.min(one.due, pocket.volume);
      // It waits. On the table, where `release` would put it, it would seem to have gone through the jelly.
      if (this.loose.count + volume / this.loose.particle + 1 > this.loose.level.most) return;
      pocket.volume -= volume;
      one.due = 0;
      this.release(this.names.indexOf(pocket.liquid), volume, from, speedAt(from, one));
    }
    this.onGush?.(from, Math.min(1, 5 * rate));
  }

  /** How much liquid there is in the uppermost layer of a pocket. */
  private standsAbove({ pocket: { points }, view: { surface, pose } }: Held, layer: number): number {
    const p = new THREE.Vector3();
    let count = 0;
    for (let i = 0; i < points.length; i += 3) {
      const above = aboveSurface(surface, toWorld(pose, points[i]!, points[i + 1]!, points[i + 2]!, p).sub(pose.place));
      if (above <= 0 && above > -layer) count++;
    }
    return count * SPECK;
  }

  /** Turns all liquid in a pocket into particles that lie where it is. Returns whether there was room for them. */
  private spill(one: Held, twin: Held | null): boolean {
    const { pocket, pose, last, view: { surface } } = one, { points, volume, mould, sides } = pocket;
    const { particle, level: { most } } = this.loose, room = most - this.loose.count, wanted = Math.min(volume / (HEAVY * particle), room);
    if (room < 1 || volume / wanted > HEAVIEST * particle) return false;

    const field = coreField(CORES[mould]), grain = (x: number, y: number, z: number) => cubeAt(x + 1.2, y, z + 1.2, GRAIN);
    // The pocket goes on a little beyond the cubes that have a point.
    const own = new Set<number>(), box = new THREE.Box3().setFromArray(points).expandByScalar(GRAIN), p = new THREE.Vector3();
    for (let i = 0; i < points.length; i += 3)
      for (let k = 0; k < 27; k++) own.add(grain(points[i]! + GRAIN * ((k % 3) - 1), points[i + 1]! + GRAIN * ((Math.floor(k / 3) % 3) - 1), points[i + 2]! + GRAIN * (Math.floor(k / 9) - 1)));
    let found: number[] = [];
    for (let far = Math.cbrt(volume / wanted), tries = 0; tries < 8; tries++) {
      const places: number[] = [], edge = 0.3 * far;
      for (let x = box.min.x; x <= box.max.x; x += far)
        for (let y = box.min.y; y <= box.max.y; y += far)
          for (let z = box.min.z; z <= box.max.z; z += far) {
            if (!own.has(grain(x, y, z)) || field(x, y, z) > -edge || sides.some(({ normal: n, reach }) => n.x * x + n.y * y + n.z * z > reach - edge)) continue;
            if (aboveSurface(surface, toWorld(pose, x, y, z, p).sub(pose.place)) < -edge) places.push(x, y, z);
          }
      const count = places.length / 3;
      if (count <= wanted && places.length > found.length) found = places;
      if (count <= wanted && count > 0.93 * wanted) break;
      far *= Math.cbrt(Math.max(0.5, count / (0.97 * wanted)));
    }
    // A last drop may lie between all of these.
    if (found.length === 0) found = [...pocket.openings[0]!.middle];
    const count = found.length / 3, kind = this.names.indexOf(pocket.liquid);
    if (volume / count > HEAVIEST * particle && 2 * volume > room * particle) return false;
    // Both halves of a jelly had the same liquid, which goes on as it was while they part.
    const drift = new THREE.Vector3();
    if (twin?.speed && one.speed) drift.copy(twin.speed).sub(one.speed).multiplyScalar(0.5);
    for (let i = 0; i < count; i++) {
      toWorld(pose, found[3 * i]!, found[3 * i + 1]!, found[3 * i + 2]!, p);
      const speed = speedAt(p, one).add(drift);
      // The step that comes begins where the walls were, and moves the liquid as well.
      toWorld(last, found[3 * i]!, found[3 * i + 1]!, found[3 * i + 2]!, p);
      this.release(kind, volume / count, p, speed);
    }
    pocket.volume = 0;
    Object.assign(one, { takes: false, still: false, due: 0, mix: 0, calm: 0, inside: new Inside(pocket, this.loose.level.scale) });
    return true;
  }

  /** Finds the particles in each open pocket, and what of them the skin shows. */
  private survey(): void {
    const { shownWall, shownVolume, out, loose: { count, place, volume, wall, pairs, pair, level: { scale } } } = this, outside = scale * OUTSIDE, deep = -scale * INSIDE;
    shownWall.set(wall.subarray(0, 4 * count));
    shownVolume.set(volume.subarray(0, count));
    const rim: number[] = [];
    out.fill(outside, 0, count);
    for (const one of this.held.values()) {
      if (one.takes) continue;
      const { pose, reach, middle, pocket: { mould, openings, sides } } = one, { place: at, middle: mid } = pose, isIn = pocketTest(mould);
      const [a, b, c, d, e, f, g, h, k] = pose.back.elements as [number, number, number, number, number, number, number, number, number];
      const turned = pose.back.clone().transpose();
      const planes = openings.map(({ side: { normal, reach: far } }) => {
        const across = normal.clone().applyMatrix3(turned), long = across.length();
        return { normal, far, across: across.divideScalar(long), long };
      });
      let within = 0, mx = 0, my = 0, mz = 0;
      for (let i = 0; i < count; i++) {
        const u = place[3 * i]! - at.x, v = place[3 * i + 1]! - at.y, w = place[3 * i + 2]! - at.z;
        if (u * u + v * v + w * w > reach * reach) continue;
        const x = a * u + d * v + g * w + mid.x, y = b * u + e * v + h * w + mid.y, z = c * u + f * v + k * w + mid.z;
        let off = -Infinity, nearest = planes[0];
        for (const plane of planes) {
          const { normal } = plane, away = (normal.x * x + normal.y * y + normal.z * z - plane.far) / plane.long;
          if (away > off) off = away, nearest = plane;
        }
        if (off > outside || !isIn(x, y, z)) continue;
        let inside = off <= 0;
        for (const { normal, reach: far } of sides) inside &&= normal.x * x + normal.y * y + normal.z * z < far + 1e-4;
        if (inside) {
          const much = volume[i]!;
          within += much;
          mx += much * u, my += much * v, mz += much * w;
          if (off < deep) {
            out[i] = off;
            shownVolume[i] = 0;
            continue;
          }
        }
        if (nearest && (inside || off > 0)) {
          out[i] = off;
          rim.push(i);
          const { across } = nearest, q = 4 * i;
          shownWall[q] = across.x, shownWall[q + 1] = across.y, shownWall[q + 2] = across.z;
          shownWall[q + 3] = across.x * (u + at.x) + across.y * (v + at.y) + across.z * (w + at.z) - off;
        }
      }
      one.within = within;
      middle.set(mx, my, mz).divideScalar(within || 1).add(at);
    }
    if (rim.length === 0) return;
    // What is at the rim shows only if it or others next to it stand out.
    const own = out.slice(0, count);
    for (let k = 0; k < 2 * pairs; k += 2) {
      const a = pair[k]!, b = pair[k + 1]!;
      out[a] = Math.max(out[a]!, own[b]!);
      out[b] = Math.max(out[b]!, own[a]!);
    }
    for (const i of rim) shownVolume[i]! *= THREE.MathUtils.smoothstep(out[i]!, scale * FLUSH, scale * PROUD);
  }

  /** Follows the particles in a pocket, and takes them back when they lie still in it. */
  private settle(id: number, one: Held, dt: number, gravity: number): void {
    const { pocket, pose } = one;
    if (one.takes) {
      if (one.shown !== pocket.volume) this.refresh(one), (one.still = false);
      one.within = 0;
      if (!one.inside) return;
      one.mix -= dt / HAND_BACK;
      if (one.mix > 0) one.inside.fade(pose, one.view.surface, one.mix);
      else one.inside = null;
      one.view = { ...one.view, inside: one.inside };
      one.still = false;
      this.version++;
      return;
    }
    one.mix = Math.min(1, one.mix + dt / HAND_OVER);
    this.showInside(one);
    const { within, middle, mean } = one, rests = middle.distanceTo(mean.middle) < NEAR && Math.abs(within - mean.within) <= SAME * Math.max(within, this.loose.particle);
    one.calm = gravity > 0 && rests ? one.calm + dt : 0;
    const part = 1 - Math.exp(-dt / LATELY);
    mean.within += part * (within - mean.within);
    mean.middle.lerp(middle, part);
    if (one.calm < WAIT || !this.holds(id, one)) return;
    // The next step finds them in a pocket that takes them in.
    one.takes = true;
    Object.assign(pocket.air, levelAir());
  }

  /** Whether what is in an open pocket would stay in it with a level. */
  private holds(id: number, one: Held): boolean {
    const { pocket, pose, sorted, within } = one, level = Math.min(within, roomIn(pocket)), view = this.look({ ...pocket, volume: level, air: levelAir() }, pose, sorted);
    return pocket.openings.every((opening) => this.across(id, opening, pose).gap < SHUT || this.pressAt({ ...one, view }, opening).press === 0);
  }

  private showInside(one: Held): void {
    const { pocket, pose, view: { surface }, mix, within, sorted } = one, inside = (one.inside ??= new Inside(pocket, this.loose.level.scale));
    inside.fill(this.loose, pose, surface, mix);
    one.view = { pose, surface, full: Math.min(1, within / SPECK / sorted.length), inside };
  }
}

/** The way out of an opening, of length 1. */
const outward = ({ side }: Opening, { back }: Pose): THREE.Vector3 => side.normal.clone().applyMatrix3(back.clone().transpose()).normalize();

/** How far a piece reaches from its middle, with some to spare for when it is stretched. */
function reachOf({ shape: { lattice: { nodeRest } } }: BodyState, { middle: { x, y, z } }: Pose): number {
  let reach = 0;
  for (let i = 0; i < nodeRest.length; i += 3) reach = Math.max(reach, Math.hypot(nodeRest[i]! - x, nodeRest[i + 1]! - y, nodeRest[i + 2]! - z));
  return 1.1 * reach + GAP;
}

/** Whether nobody could tell two surfaces from each other. */
const alike = (a: Surface, b: Surface): boolean =>
  Math.abs(a.height - b.height) < CALM && a.slope.distanceTo(b.slope) < CALM && a.curve.every((c, k) => Math.abs(c - b.curve[k]!) < CALM);

function middleOf(points: ArrayLike<number>): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i += 3) x += points[i]!, y += points[i + 1]!, z += points[i + 2]!;
  const share = 3 / points.length;
  return [x * share, y * share, z * share];
}

/** How high above the table the liquid stands over a place, if its level went on that far. */
const levelAt = ({ view: { surface: { slope, height }, pose: { place } } }: Held, { x, z }: THREE.Vector3): number =>
  place.y + (height - slope.x * (x - place.x) - slope.z * (z - place.z)) / Math.max(0.3, slope.y);
