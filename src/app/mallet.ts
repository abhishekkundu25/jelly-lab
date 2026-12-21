import * as THREE from "three";
import type { ToolVisual } from "../render";
import { type Piece, vec3 } from "./lab";
import type { Bench, Tool } from "./tool";

const SWING_TIME = 0.11;
const RECOVER_TIME = 0.35;
/** Each round cuts every piece in two. */
const ROUNDS = 4;
/** Milliseconds of cutting per frame. The jelly squashes meanwhile and bursts when all cuts are done. */
const CUT_BUDGET = 7;
const SMALLEST = 0.05;
const BURST = 12;

export function createMallet({ lab, view, audio, stage }: Bench): Tool {
  const target = new THREE.Vector3();
  let clock = -1;
  let landed = true;
  let learned = false;
  let visual: ToolVisual = { type: "none" };
  let toCut: { id: number; rounds: number }[] = [];
  let shards: number[] = [];

  function land(): void {
    const struck: number[] = [];
    for (const [id, { surface }] of lab.pieces) {
      const p = surface.position;
      for (let i = 0; i < p.length; i += 30) {
        if (Math.hypot(p[i]! - target.x, p[i + 1]! - target.y, p[i + 2]! - target.z) < 0.55) {
          struck.push(id);
          break;
        }
      }
    }
    toCut = struck.map((id) => ({ id, rounds: ROUNDS }));
    shards = [];
    audio.smash(struck.length > 0 ? 1 : 0.4, view.pan(target));
    view.jolt(0.035);
    lab.physics.impulse(vec3(target), 1.3, [0, -9, 0]);
    const piece = lab.pieces.get(struck[0] ?? -1);
    if (piece) stage.splash(vec3(target), [0, 1, 0], 1, piece.flavour);
  }

  function shatter(): void {
    const start = performance.now();
    while (toCut.length > 0 && performance.now() - start < CUT_BUDGET) {
      const { id, rounds } = toCut.shift()!;
      const parts = halve(id);
      if (parts.length === 0) shards.push(id);
      for (const part of parts) {
        if (rounds > 1) toCut.push({ id: part.state.id, rounds: rounds - 1 });
        else shards.push(part.state.id);
      }
    }
    if (toCut.length === 0) burst();
  }

  function halve(id: number): Piece[] {
    const piece = lab.pieces.get(id);
    if (!piece || piece.size < SMALLEST) return [];
    const angle = Math.random() * Math.PI * 2;
    const normal = new THREE.Vector3(Math.cos(angle), (Math.random() - 0.5) * 1.3, Math.sin(angle)).normalize();
    const p = piece.surface.position;
    const pick = Math.floor((Math.random() * p.length) / 3) * 3;
    const origin = new THREE.Vector3(p[pick], p[pick + 1], p[pick + 2]).lerp(lab.centre(id), 0.72);
    const seed = Math.floor(Math.random() * 1e6);
    return lab.cut(id, { origin: vec3(origin), normal: vec3(normal), roughness: 0.09, seed }, false);
  }

  function burst(): void {
    const present = shards.filter((id) => lab.pieces.has(id));
    shards = [];
    const middle = new THREE.Vector3();
    for (const id of present) middle.addScaledVector(lab.centre(id), 1 / present.length);
    for (const id of present) {
      const out = lab.centre(id).sub(middle).setY(0).normalize().multiplyScalar(BURST * (0.6 + 0.8 * Math.random()));
      out.y = 2 + 5 * Math.random();
      lab.push(id, out);
    }
    if (present.length > 0) lab.physics.blast(vec3(middle.setY(0.2)), 1.6, 5);
  }

  return {
    hint: "Click the jelly to smash it",
    colliders: [],
    squish: 0,
    slice: 0,
    get learned() {
      return learned;
    },
    get visual() {
      return visual;
    },
    press(at) {
      const hit = lab.hit(view.ray(at.x, at.y));
      if (!hit) return false;
      target.set(...hit.point);
      clock = 0;
      landed = false;
      learned = true;
      return true;
    },
    drag() {},
    lift() {},
    update(dt, at) {
      if (toCut.length > 0) shatter();
      if (clock >= 0) {
        clock += dt;
        if (!landed && clock >= SWING_TIME) {
          landed = true;
          land();
        }
        if (clock > SWING_TIME + RECOVER_TIME) clock = -1;
      }
      if (clock < 0 && at) {
        const ray = view.ray(at.x, at.y);
        const hit = lab.hit(ray);
        const level = hit ? new THREE.Vector3(...hit.point) : view.onLevel(at.x, at.y, 0);
        if (level) target.lerp(level, 1 - Math.exp(-22 * dt));
      }
      const swing = clock < 0 ? 0 : clock < SWING_TIME ? (clock / SWING_TIME) ** 2 : Math.max(0, 1 - (clock - SWING_TIME) / RECOVER_TIME) ** 2;
      visual = at || clock >= 0 ? { type: "hammer", position: vec3(target), swing } : { type: "none" };
    },
  };
}
