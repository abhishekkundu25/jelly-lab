import type { Vec3 } from "../core/types";
import { lerp, Matrix3, Vector3 } from "../core/vector";
import { List, Shape, type Gpu, type Shader, type Target, type Uniforms } from "./gl";
import { shader } from "./passes";
import stoneVertex from "./shaders/timestone.vert.glsl?raw";
import stoneFragment from "./shaders/timestone.frag.glsl?raw";
import moteVertex from "./shaders/mote.vert.glsl?raw";
import moteFragment from "./shaders/mote.frag.glsl?raw";

/** The time stone, which floats at the pointer inside its rings of light. */
export interface StoneVisual {
  position: Vec3;
  /** Angle of the rings in radians. Goes backwards while time does. */
  turn: number;
  /** 0 = asleep, 1 = time runs backwards at full power. */
  power: number;
}

const MOTES = 230;
const MOTE_SEGMENTS = 7;
/** How far the rings and their glow reach, asleep and at full power. */
const SMALL = 0.4, LARGE = 0.86;

/** Premultiplied light over the picture. Covered pixels lose their alpha, which keeps them out of the lens blur. */
const OVER = { blend: "glows", depth: "none", side: "both" } as const;
/** The corners of a square, and those of all ribbons. */
const SQUARE = new Shape(6, {}, new List(new Uint16Array([0, 1, 3, 0, 3, 2]), 1, true)), RIBBONS = new Shape(MOTES * MOTE_SEGMENTS * 6);

export class TimeStone {
  visual: StoneVisual | null = null;
  private readonly center = new Vector3();
  private readonly goal = new Vector3();
  private readonly stoneUniforms: Uniforms;
  private readonly moteUniforms: Uniforms;
  private readonly stone: Shader;
  private readonly motes: Shader;

  constructor(private readonly shared: Uniforms) {
    this.stoneUniforms = {
      ...shared,
      uCenter: { value: this.center }, uFacing: { value: new Matrix3() }, uExtent: { value: 1 },
      uPixel: { value: 0 }, uTurn: { value: 0 }, uPower: { value: 0 },
    };
    this.moteUniforms = { ...shared, uGoal: { value: this.goal }, uPhase: { value: 0 }, uPower: { value: 0 } };
    this.stone = shader({ vertex: stoneVertex, fragment: stoneFragment, uniforms: this.stoneUniforms, ...OVER });
    this.motes = shader({ vertex: moteVertex, fragment: moteFragment, uniforms: this.moteUniforms, defines: { SEGMENTS: MOTE_SEGMENTS }, ...OVER });
  }

  get power(): number {
    return this.visual?.power ?? 0;
  }

  /** Green light that the stone throws on its surroundings. */
  glow(color: Vector3): Vector3 {
    return color.set(0.06, 1, 0.38).multiplyScalar(this.visual ? 0.02 + 0.75 * this.power : 0);
  }

  draw(gpu: Gpu, picture: Target, jelly: Vector3): void {
    const { visual } = this;
    if (!visual) return;
    const { turn, power } = visual;
    this.goal.copy(jelly);
    this.moteUniforms.uPhase!.value = -turn * 0.055;
    this.moteUniforms.uPower!.value = power;
    const { uEye, uRayY } = this.shared;
    this.center.set(...visual.position);
    const towards = new Vector3().copy(uEye!.value).sub(this.center).normalize();
    const right = new Vector3(0, 1, 0).cross(towards).normalize();
    const up = new Vector3().crossVectors(towards, right);
    this.stoneUniforms.uFacing!.value.set(right.x, up.x, towards.x, right.y, up.y, towards.y, right.z, up.z, towards.z);
    this.stoneUniforms.uExtent!.value = lerp(SMALL, LARGE, power);
    this.stoneUniforms.uPixel!.value = 2 * uRayY!.value.length() / picture.height;
    this.stoneUniforms.uTurn!.value = turn;
    this.stoneUniforms.uPower!.value = power;
    gpu.into(picture);
    if (power > 0.01) gpu.draw(this.motes, RIBBONS);
    gpu.draw(this.stone, SQUARE);
  }
}
