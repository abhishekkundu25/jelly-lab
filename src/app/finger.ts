import * as THREE from "three";
import type { ToolCollider } from "../core/types";
import type { ToolVisual } from "../render";
import { vec3 } from "./lab";
import type { Bench, Tool } from "./tool";

const RADIUS = 0.15;
const HOVER = 0.28;
const DEPTH = 0.55;

export function createFinger({ lab, view, audio }: Bench): Tool {
  const position = new THREE.Vector3(0, 3, 0);
  const goal = position.clone();
  const velocity = new THREE.Vector3();
  let press: { anchor: THREE.Vector3; inward: THREE.Vector3; held: number } | null = null;
  let placed = false;
  let learned = false;
  let visual: ToolVisual = { type: "none" };
  let colliders: ToolCollider[] = [];

  return {
    hint: "Press the jelly to poke it",
    slice: 0,
    get learned() {
      return learned;
    },
    get visual() {
      return visual;
    },
    get colliders() {
      return colliders;
    },
    get squish() {
      return press ? Math.min(1, velocity.length() / 6) : 0;
    },
    press(at) {
      const ray = view.ray(at.x, at.y);
      const hit = lab.hit(ray);
      if (!hit) return false;
      const normal = new THREE.Vector3(...hit.normal);
      const inward = ray.direction.clone().addScaledVector(normal, -1.4).normalize();
      press = { anchor: new THREE.Vector3(...hit.point), inward, held: 0 };
      if (!placed) position.copy(press.anchor).addScaledVector(inward, -HOVER);
      audio.poke(0.7, view.pan(press.anchor));
      learned = true;
      return true;
    },
    drag(at) {
      if (press) press.anchor.copy(view.onFacingPlane(at.x, at.y, press.anchor));
    },
    lift() {
      if (press && press.held > 0.15) audio.release(0.25, view.pan(position));
      press = null;
    },
    update(dt, at) {
      if (press) {
        press.held += dt;
        const depth = DEPTH * (1 - Math.exp(-9 * press.held));
        goal.copy(press.anchor).addScaledVector(press.inward, depth - RADIUS);
      } else if (at) {
        const ray = view.ray(at.x, at.y);
        const hit = lab.hit(ray);
        const level = hit ? null : view.onLevel(at.x, at.y, 0);
        if (hit) goal.set(...hit.point).addScaledVector(new THREE.Vector3(...hit.normal), HOVER + RADIUS);
        else if (level) goal.copy(level).setY(HOVER + RADIUS);
      }
      goal.y = Math.max(RADIUS, goal.y);
      if (!at && !press) {
        placed = false;
        visual = { type: "none" };
        colliders = [];
        return;
      }
      const before = position.clone();
      if (placed || press) position.lerp(goal, 1 - Math.exp(-26 * dt));
      else position.copy(goal);
      placed = true;
      velocity.copy(position).sub(before).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 25);
      visual = { type: "finger", position: vec3(position), radius: RADIUS, pressed: press !== null };
      colliders = press ? [{ type: "sphere", center: vec3(position), velocity: vec3(velocity), radius: RADIUS }] : [];
    },
  };
}
