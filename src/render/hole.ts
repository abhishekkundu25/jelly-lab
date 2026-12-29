import type { Vec3 } from "../core/types";
import { clamp, Vector3, Vector4, type Matrix4 } from "../core/vector";
import { Target, type Gpu, type Uniforms } from "./gl";
import { ScreenPass } from "./passes";
import opticsChunk from "./shaders/optics.glsl?raw";
import tableChunk from "./shaders/table.glsl?raw";
import copyFragment from "./shaders/copy.frag.glsl?raw";
import holeFragment from "./shaders/hole.frag.glsl?raw";

/** Everything about the black hole that shows. */
export interface HoleVisual {
  center: Vec3;
  /** Radius of the black disc. 0.3 when fully open, less while it opens and closes. */
  radius: number;
  /** 0 to 1, how much it is swallowing right now. The disc of hot matter flares. */
  feeding: number;
}

/** The black disc is this much larger than the horizon, because light that passes close by is caught too. */
const SHADOW = 2.6;
/** Radius around the hole, in horizon radii, where light bends. REACH in the shader. */
const REACH = 14.3;

/** Gravitational lens and hot disc, drawn over a finished picture. Only the pixels near the hole are touched. */
export class Hole {
  visual: HoleVisual | null = null;
  private readonly before = new Target(1, 1);
  private readonly copy = new ScreenPass(copyFragment, { uSource: { value: null } });
  private readonly bend: ScreenPass;
  private clock = 0;

  constructor(private readonly shared: Uniforms) {
    this.bend = new ScreenPass(`${opticsChunk}\n${tableChunk}\n${holeFragment}`, {
      ...shared,
      uSource: { value: this.before.texture },
      uCenter: { value: new Vector3() }, uHorizon: { value: 1 }, uFeeding: { value: 0 }, uClock: { value: 0 },
    });
  }

  /** Orange light that the disc throws on its surroundings. */
  glow(color: Vector3): Vector3 {
    const { radius, feeding } = this.visual ?? { radius: 0, feeding: 0 };
    return color.set(1, 0.42, 0.13).multiplyScalar((radius / 0.3) ** 2 * (0.16 + 0.5 * feeding));
  }

  draw(gpu: Gpu, picture: Target, dt: number): void {
    const { visual } = this;
    if (!visual || visual.radius < 0.004) return;
    const { uCenter, uHorizon, uFeeding, uClock } = this.bend.uniforms;
    this.clock = (this.clock + dt * (1 + 1.2 * visual.feeding)) % 1000;
    uCenter!.value.set(...visual.center);
    uHorizon!.value = visual.radius / SHADOW;
    uFeeding!.value = visual.feeding;
    uClock!.value = this.clock;
    const area = this.area(uCenter!.value, REACH * uHorizon!.value, picture.width, picture.height);
    if (area.z <= 0 || area.w <= 0) return;
    this.before.setSize(picture.width, picture.height);
    // Bent rays land outside the area too, so the copy has to be whole.
    this.copy.uniforms.uSource!.value = picture.texture;
    this.copy.draw(gpu, this.before);
    this.bend.draw(gpu, picture, area);
  }

  /** Rectangle of pixels that holds a ball in the world. */
  private area(center: Vector3, reach: number, width: number, height: number): Vector4 {
    let left = 1, right = -1, low = 1, high = -1;
    const corner = new Vector4();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? reach : -reach, i & 2 ? reach : -reach, i & 4 ? reach : -reach, 1);
      corner.x += center.x;
      corner.y += center.y;
      corner.z += center.z;
      corner.applyMatrix4(this.shared.uViewProjection!.value as Matrix4);
      if (corner.w < 0.1) return new Vector4(0, 0, width, height);
      left = Math.min(left, corner.x / corner.w), right = Math.max(right, corner.x / corner.w);
      low = Math.min(low, corner.y / corner.w), high = Math.max(high, corner.y / corner.w);
    }
    const pixel = (v: number, size: number) => Math.round(clamp(v * 0.5 + 0.5, 0, 1) * size);
    const x = pixel(left, width), y = pixel(low, height);
    return new Vector4(x, y, pixel(right, width) - x, pixel(high, height) - y);
  }
}
