import * as THREE from "three";
import { CORES, coreField } from "../geometry/core";
import { MOULD_FIELDS } from "../geometry/fields";
import { toRest, toWorld, type Pocket, type Pose, type Side } from "./pocket";

/** A piece of jelly that liquid runs along. */
export interface Solid {
  readonly pocket: Pocket;
  /** Where it is now, where it was before the last step, and how long that took. */
  pose: Pose;
  last: Pose;
  took: number;
  /** No part of it is farther from its middle. */
  readonly reach: number;
  /** Whether liquid that comes into its pocket joins the level there. If not, it runs along the wall of the pocket. */
  takes: boolean;
}

/** The wall next to a place: where dot(normal, p) = far, and how it moves. All in the world. */
export interface Wall {
  readonly normal: readonly [number, number, number];
  readonly far: number;
  readonly speed: readonly [number, number, number];
}

/** How deep a point at rest is in a piece, negative inside, and the cut that is nearest, if no other wall is nearer. */
export function depthIn({ mould, sides }: Pocket, { x, y, z }: THREE.Vector3): { depth: number; side: Side | null } {
  let depth = MOULD_FIELDS[mould].field(x, y, z), side: Side | null = null;
  for (const one of sides) {
    const { normal: n, reach } = one, d = n.x * x + n.y * y + n.z * z - reach;
    if (d > depth) depth = d, side = one;
  }
  return { depth, side };
}

/** How a place in a piece moves. */
export function speedAt({ x, y, z }: THREE.Vector3, { pose, last, took }: Pick<Solid, "pose" | "last" | "took">): THREE.Vector3 {
  if (pose === last) return new THREE.Vector3();
  const { x: u, y: v, z: w } = toRest(pose, x, y, z);
  return new THREE.Vector3(x, y, z).sub(toWorld(last, u, v, w)).divideScalar(took).clampLength(0, 20);
}

/** The jelly next to a place, nearer than `near`, or the number of the piece whose pocket takes in liquid that is there. */
export function findWall(solids: readonly Solid[], x: number, y: number, z: number, near: number, gap: number, crawl: number): Wall | number | null {
  const p = new THREE.Vector3(), g = new THREE.Vector3(), here = new THREE.Vector3(x, y, z);
  let nearest = near, wall: Wall | null = null;
  for (let i = 0; i < solids.length; i++) {
    const one = solids[i]!, { pocket, pose, reach, takes } = one;
    if (here.distanceToSquared(pose.place) > reach ** 2) continue;
    toRest(pose, x, y, z, p);
    const { depth, side } = depthIn(pocket, p);
    if (depth > nearest) continue;
    const e = 0.01, outer = MOULD_FIELDS[pocket.mould].field, inner = coreField(CORES[pocket.mould]);
    const core = pocket.openings.length > 0 && depth < gap ? inner(p.x, p.y, p.z) : 1;
    const inside = !takes && core < 0 && -core > depth;
    const distance = inside ? -core : depth;
    if (distance > nearest) continue;
    if (side && !inside) g.copy(side.normal);
    else {
      const field = inside ? inner : outer, d = field(p.x, p.y, p.z);
      g.set(field(p.x + e, p.y, p.z) - d, field(p.x, p.y + e, p.z) - d, field(p.x, p.y, p.z + e) - d);
      if (inside) g.negate();
    }
    g.applyMatrix3(pose.back.clone().transpose()).normalize();
    // On the liquid in a cup as well as under it. What is too much for a full one runs over its edge.
    if (takes && core < 0 && (depth < -0.2 * gap || (side !== null && g.y > 0.5))) return i;
    nearest = distance;
    const speed = speedAt(here, one);
    if (g.y > 0.7 && !inside) {
      // Nothing stays on top of a jelly: it spreads out until it finds the edge.
      const away = new THREE.Vector3(x - pose.place.x, 0, z - pose.place.z).normalize();
      speed.addScaledVector(away, 0.6 * crawl);
    }
    wall = { normal: [g.x, g.y, g.z], far: g.x * x + g.y * y + g.z * z - distance, speed: [speed.x, speed.y, speed.z] };
  }
  return wall;
}
