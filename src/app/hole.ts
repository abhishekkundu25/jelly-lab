import type { Gadget } from "./gadget";
import type { Bench } from "./tool";

export function createHole(_: Bench): Gadget {
  return { on: false, present: false, press: () => false, drag() {}, lift() {}, update() {}, colliders: [], show() {} };
}
