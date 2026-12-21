import type { Bench } from "./tool";
import type { Gadget } from "./gadget";
import * as THREE from "three";

const HEIGHT = 1.25;
/** Pull back to the middle of the room, and how fast drifting jelly comes to rest. */
const SPRING = 1.1, DRAG = 0.55;
/** Upward speed that frees jelly from the wet table. */
const LIFT_OFF = 5;

/** Switches gravity off. Jelly drifts, wobbles and bumps into itself. */
export function createFloat({ lab, audio }: Bench): Gadget {
  const gravity = lab.physics.gravity;
  /** Pieces that have left the table. */
  let free = new Set<number>();
  let on = false;

  return {
    get on() {
      return on;
    },
    set on(value) {
      if (value === on) return;
      on = value;
      free = new Set();
      lab.physics.gravity = on ? 0 : gravity;
      audio.gravity(on);
    },
    present: false,
    press: () => false,
    drag() {},
    lift() {},
    colliders: [],
    show() {},
    update(dt) {
      if (!on || dt === 0) return;
      for (const id of lab.pieces.keys()) {
        const centre = lab.centre(id);
        const push = lab.velocity(id).multiplyScalar(-DRAG * dt);
        if (!free.has(id)) {
          push.y += LIFT_OFF * (0.7 + 0.6 * Math.random());
          push.add(new THREE.Vector3().randomDirection().setY(0).multiplyScalar(0.8));
          free.add(id);
        }
        push.x -= 0.4 * SPRING * centre.x * dt;
        push.y += SPRING * (HEIGHT + 0.35 * Math.sin(id * 2.4) - centre.y) * dt;
        push.z -= 0.4 * SPRING * centre.z * dt;
        lab.push(id, push);
      }
    },
  };
}
