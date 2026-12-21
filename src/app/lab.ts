import * as THREE from "three";
import type { Audio } from "../audio";
import type { BodyState, CutPlane, DeformedSurface, MouldId, Vec3 } from "../core/types";
import { createMould, cutBody, deformSurface } from "../geometry";
import { createPhysics } from "../physics";
import type { Flavour, Stage } from "../render";
import type { View } from "./view";

export interface Piece {
  readonly state: BodyState;
  readonly surface: DeformedSurface;
  /** Which whole jelly it came from. */
  readonly jelly: number;
  flavour: Flavour;
  /** Volume relative to that whole jelly. */
  readonly size: number;
}

/** Welds within a growing sphere let go, so a tear runs through the jelly instead of appearing at once. */
interface TearFront {
  readonly point: THREE.Vector3;
  radius: number;
}

export const MAX_PIECES = 36;
const MAX_JELLIES = 3;
const TEAR_SPEED = 9;
const TEAR_REACH = 2.6;

export const vec3 = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

function allocateSurface(state: BodyState): DeformedSurface {
  const length = state.shape.surface.rest.length;
  return { position: new Float32Array(length), normal: new Float32Array(length) };
}

function mean(packed: Float32Array): THREE.Vector3 {
  const sum = new THREE.Vector3();
  for (let i = 0; i < packed.length; i += 3) sum.add(new THREE.Vector3(packed[i], packed[i + 1], packed[i + 2]));
  return sum.divideScalar(packed.length / 3);
}

/** Owns the jelly: keeps physics, visible surfaces and sound events in step. */
export class Lab {
  readonly physics = createPhysics();
  readonly pieces = new Map<number, Piece>();
  private readonly fronts: TearFront[] = [];
  private jellies = 0;

  constructor(private readonly stage: Stage, private readonly audio: Audio, private readonly view: View) {
    this.warmUp();
  }

  /** The first cut, contact and raycast are slow until the engine has compiled them. */
  private warmUp(): void {
    const state = this.physics.addBody(createMould("cube"), [0, 0.2, 0]);
    for (let i = 0; i < 20; i++) this.physics.step(1 / 60);
    this.physics.raycast([0, 3, 0], [0, -1, 0]);
    for (const roughness of [0, 0.05]) {
      const result = cutBody(state, { origin: [0, 0.5, 0], normal: [1, 0, 0], roughness, seed: 1 });
      if (!result || roughness === 0) continue;
      this.physics.splitBody(state.id, result, false);
      for (let i = 0; i < 20; i++) this.physics.step(1 / 60);
    }
    this.physics.clear();
    this.physics.drainImpacts();
    this.physics.drainTears();
  }

  reset(mould: MouldId, flavour: Flavour): void {
    for (const id of [...this.pieces.keys()]) this.stage.removeBody(id);
    this.pieces.clear();
    this.physics.clear();
    this.fronts.length = 0;
    this.stage.clearDebris();
    this.jellies = 0;
    this.spawn(mould, flavour, [0, 0.55, 0]);
  }

  drop(mould: MouldId, flavour: Flavour): void {
    const kept = new Set([...this.pieces.values()].map((p) => p.jelly));
    if (kept.size >= MAX_JELLIES) this.discard(Math.min(...kept));
    while (this.pieces.size >= MAX_PIECES) this.discard(Math.min(...[...this.pieces.values()].map((p) => p.jelly)));
    let top = 0;
    for (const { surface } of this.pieces.values()) {
      const p = surface.position;
      for (let i = 0; i < p.length; i += 3) if (p[i]! ** 2 + p[i + 2]! ** 2 < 1.4) top = Math.max(top, p[i + 1]!);
    }
    const nudge = () => (Math.random() - 0.5) * 0.3;
    this.spawn(mould, flavour, [nudge(), top + 0.9, nudge()]);
  }

  private spawn(mould: MouldId, flavour: Flavour, offset: Vec3): void {
    const state = this.physics.addBody(createMould(mould), offset);
    this.show(state, { jelly: this.jellies++, flavour, size: 1 });
  }

  private discard(jelly: number): void {
    for (const [id, piece] of [...this.pieces]) {
      if (piece.jelly !== jelly) continue;
      this.physics.removeBody(id);
      this.stage.removeBody(id);
      this.pieces.delete(id);
    }
  }

  private show(state: BodyState, traits: { jelly: number; flavour: Flavour; size: number }): Piece {
    const piece: Piece = { state, surface: allocateSurface(state), ...traits };
    deformSurface(state.shape, state.position, piece.surface);
    this.stage.addBody(state.id, state.shape, piece.surface, piece.flavour);
    this.pieces.set(state.id, piece);
    return piece;
  }

  /** Changes the flavour of the newest jelly, with all its pieces. */
  recolour(flavour: Flavour): void {
    for (const [id, piece] of this.pieces) {
      if (piece.jelly !== this.jellies - 1) continue;
      piece.flavour = flavour;
      this.stage.removeBody(id);
      this.stage.addBody(id, piece.state.shape, piece.surface, flavour);
    }
  }

  /** Replaces a piece by the parts on both sides of the plane. Returns [] when there is nothing to cut. */
  cut(id: number, plane: CutPlane, welded: boolean): Piece[] {
    const source = this.pieces.get(id);
    if (!source || this.pieces.size >= MAX_PIECES) return [];
    const result = cutBody(source.state, plane);
    if (!result) return [];
    const states = this.physics.splitBody(id, result, welded);
    this.stage.removeBody(id);
    this.pieces.delete(id);
    return states.map((state) =>
      this.show(state, {
        jelly: source.jelly,
        flavour: source.flavour,
        size: (source.size * state.shape.volume) / source.state.shape.volume,
      }),
    );
  }

  /** Adds one velocity to a whole piece. */
  push(id: number, velocity: THREE.Vector3): void {
    const v = this.pieces.get(id)?.state.velocity;
    if (!v) return;
    for (let i = 0; i < v.length; i += 3) {
      v[i]! += velocity.x;
      v[i + 1]! += velocity.y;
      v[i + 2]! += velocity.z;
    }
  }

  centre(id: number): THREE.Vector3 {
    return mean(this.pieces.get(id)!.state.position);
  }

  velocity(id: number): THREE.Vector3 {
    return mean(this.pieces.get(id)!.state.velocity);
  }

  /** Where the jelly is on the table, weighted by piece size. */
  get middle(): THREE.Vector3 {
    const sum = new THREE.Vector3();
    let total = 0;
    for (const [id, { size }] of this.pieces) {
      sum.addScaledVector(this.centre(id), size);
      total += size;
    }
    return total > 0 ? sum.divideScalar(total) : sum;
  }

  hit(ray: THREE.Ray) {
    return this.physics.raycast(vec3(ray.origin), vec3(ray.direction));
  }

  /** Only a pinching hand may tear. A blade or a spatula strains jelly just as far, but carries it. */
  step(dt: number, canTear: boolean): void {
    this.physics.step(dt);
    this.runTears(dt, canTear);
    for (const impact of this.physics.drainImpacts()) {
      const piece = this.pieces.get(impact.bodyId);
      if (!piece || impact.against === "tool") continue;
      const point = new THREE.Vector3(...impact.point);
      this.audio.impact(impact.speed, piece.size, this.view.pan(point));
      if (impact.speed > 5) this.view.jolt(0.012 * piece.size);
    }
    for (const [id, { state, surface }] of this.pieces) {
      if (!state.velocity.some((v) => v !== 0)) continue;
      deformSurface(state.shape, state.position, surface);
      this.stage.updateBody(id);
    }
  }

  private runTears(dt: number, canTear: boolean): void {
    for (const tear of this.physics.drainTears()) {
      if (!canTear) continue;
      const piece = this.pieces.get(tear.bodyId);
      if (!piece) continue;
      const seed = Math.floor(Math.random() * 1e6);
      const parts = this.cut(tear.bodyId, { origin: tear.point, normal: tear.direction, roughness: 0.07, seed }, true);
      if (parts.length === 0) continue;
      const point = new THREE.Vector3(...tear.point);
      this.fronts.push({ point, radius: 0.1 });
      this.audio.tear(piece.size, this.view.pan(point));
      this.stage.splash(tear.point, [0, 1, 0], 0.35 * Math.sqrt(piece.size), piece.flavour);
    }
    for (const front of this.fronts) {
      front.radius += TEAR_SPEED * dt;
      const { x, y, z } = front.point;
      this.physics.releaseWelds((a, b, c) => (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2 < front.radius ** 2);
    }
    for (let i = this.fronts.length - 1; i >= 0; i--) if (this.fronts[i]!.radius > TEAR_REACH) this.fronts.splice(i, 1);
  }

  /** How much the jelly is jiggling, 0 to 1. */
  get energy(): number {
    let sum = 0;
    let count = 0;
    for (const { state } of this.pieces.values()) {
      for (const v of state.velocity) sum += v * v;
      count += state.velocity.length / 3;
    }
    return Math.min(1, Math.sqrt(sum / Math.max(1, count)) / 5);
  }
}
