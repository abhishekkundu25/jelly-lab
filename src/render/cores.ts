import * as THREE from "three";
import type { MouldId } from "../core/types";
import { CORES, MOST_BLOBS } from "../geometry/core";
import type { PocketView } from "../liquid";
import { mediumIndex, type Flavour } from "./flavours";
import type { Grain } from "./media";

/** No more pieces show their pocket at once. The number of one has four bits in the code of a vertex, and 0 is none. */
export const MOST_CORES = 15;
/** Different pockets among them: one for each jelly on the table. */
export const MOST_MOULDS = 3;

interface Slot {
  readonly slot: number;
  readonly form: number;
  readonly grain: Grain;
  readonly medium: number;
}

const zeros = () => new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);

/** What the shaders need to know about the liquid in jelly, see pockets.glsl. The pocket itself is only a formula there. */
export class Cores {
  /** As matrices, because three.js sends lists of numbers again with every draw. */
  readonly block = new THREE.UniformsGroup().setName("Pockets");
  /** Two for each form: the places of its blobs, and their radii. */
  private readonly forms = Array.from({ length: 2 * MOST_MOULDS }, zeros);
  /** One for each slot: directions in the world turned into those at rest, with the form, the liquid and how full it is, and the level. */
  private readonly states = Array.from({ length: MOST_CORES }, zeros);
  private readonly slots = new Map<number, Slot>();
  private readonly formNames: (string | null)[] = Array.from({ length: MOST_MOULDS }, () => null);

  constructor() {
    for (const matrix of [...this.forms, ...this.states]) this.block.add(new THREE.Uniform(matrix));
  }

  /** Returns the number of the pocket, from 1 on, or 0 when there is no place for it. */
  add(id: number, mould: MouldId, grain: Grain, liquid: Flavour): number {
    const taken = new Set([...this.slots.values()].map(({ slot }) => slot));
    const slot = this.states.findIndex((_, i) => !taken.has(i));
    const form = this.formOf(mould, grain);
    if (slot < 0 || form < 0) return 0;
    this.slots.set(id, { slot, form, grain, medium: mediumIndex(liquid) });
    return slot + 1;
  }

  remove(id: number): void {
    this.slots.delete(id);
  }

  private formOf(mould: MouldId, { middle: [x, y, z], scale }: Grain): number {
    const name = [mould, x, y, z, scale].join(" "), known = this.formNames.indexOf(name);
    if (known >= 0) return known;
    const used = new Set([...this.slots.values()].map(({ form }) => form));
    const form = this.formNames.findIndex((_, i) => !used.has(i));
    if (form < 0) return form;
    this.formNames[form] = name;
    const places = this.forms[2 * form]!.elements, radii = this.forms[2 * form + 1]!.elements;
    for (let i = 0; i < MOST_BLOBS; i++) {
      const blob = CORES[mould][i];
      const [bx, by, bz] = blob?.at ?? [0, 0, 0], [rx, ry, rz] = blob?.radii ?? [0, 0, 0];
      [(bx - x) * scale, (by - y) * scale, (bz - z) * scale, (blob?.major ?? 0) * scale].forEach((v, k) => (places[4 * i + k] = v));
      [rx * scale, ry * scale, rz * scale, 0].forEach((v, k) => (radii[4 * i + k] = v));
    }
    const box = new THREE.Box3(), corner = new THREE.Vector3();
    for (const { at, radii: [rx, ry, rz], major = 0 } of CORES[mould])
      for (const side of [-1, 1]) box.expandByPoint(corner.set(rx + major, ry, rz + major).multiplyScalar(side).add(new THREE.Vector3(...at)));
    const middle = box.getCenter(new THREE.Vector3());
    const reach = Math.max(...CORES[mould].map(({ at, radii, major = 0 }) => middle.distanceTo(new THREE.Vector3(...at)) + major + Math.max(...radii)));
    [(middle.x - x) * scale, (middle.y - y) * scale, (middle.z - z) * scale, 1.03 * reach * scale].forEach((v, k) => (places[12 + k] = v));
    return form;
  }

  /** Call it when the liquid has moved. */
  update(viewOf: (id: number) => PocketView | undefined): void {
    for (const [id, { slot, form, grain: { middle: [x, y, z], scale }, medium }] of this.slots) {
      const view = viewOf(id);
      if (!view) continue;
      const { pose: { back, middle }, up, level, full } = view, b = back.elements, to = this.states[slot]!.elements;
      for (let k = 0; k < 9; k++) to[k + Math.floor(k / 3)] = b[k]! * scale;
      to[3] = form;
      to[7] = medium;
      to[11] = full;
      to[12] = up.x / scale;
      to[13] = up.y / scale;
      to[14] = up.z / scale;
      // From heights over the middle of the piece to heights over the middle of the pattern.
      to[15] = level + up.x * (middle.x - x) + up.y * (middle.y - y) + up.z * (middle.z - z);
    }
  }
}
