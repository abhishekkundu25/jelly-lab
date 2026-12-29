import { Vector3, Vector4 } from "../core/vector";
import { BYTES, Target, type Gpu, type Texture, type Uniforms } from "./gl";
import { ScreenPass } from "./passes";
import cubeFace from "./shaders/cubeface.glsl?raw";
import environmentFragment from "./shaders/environment.frag.glsl?raw";
import roughFragment from "./shaders/rough.frag.glsl?raw";
import softenFragment from "./shaders/soften.frag.glsl?raw";
import stoneFragment from "./shaders/stone.frag.glsl?raw";

/** Unit vector from the table towards the key light. The window in the room is drawn around it. */
export const TO_KEY = new Vector3(-0.56, 0.64, -0.6).normalize();

/** `halvings` is for one whose copies are drawn one by one. */
const cubeTarget = (size: number, halvings?: number) => new Target(size, size, { cube: true, filter: "copies", halvings });

/** Draws all sides of a cube. */
class CubePass {
  private readonly pass: ScreenPass;

  constructor(readonly target: Target, fragment: string, readonly uniforms: Uniforms, defines: Record<string, number> = {}) {
    this.pass = new ScreenPass(`${cubeFace}\n${fragment}`, { ...uniforms, uFace: { value: 0 } }, defines);
  }

  /** Into all of it, or into one of its smaller copies. */
  draw(gpu: Gpu, copy = 0): void {
    for (let face = 0; face < 6; face++) {
      this.pass.uniforms.uFace!.value = face;
      this.pass.draw(gpu, this.target, null, face, copy);
    }
  }
}

/** Strips in which the stone is drawn. All at once it is the longest draw of the start, and Windows resets a GPU that is busy for too long. */
const STRIPS = 8;

/** The last copy of the room for rough surfaces, how many of them are made of all points of a small room, and how many reads the others take. */
const ROUGHEST = 5, SUMMED = 3, READS = 256;

/** All that is drawn only once and then looked up: the room and the stone of the table. */
export class Room {
  private readonly sharp = new CubePass(cubeTarget(1024), environmentFragment, { uToKey: { value: TO_KEY }, uWindow: { value: 30 }, uTableBelow: { value: false } });
  private readonly dim = new CubePass(cubeTarget(256), environmentFragment, { uToKey: { value: TO_KEY }, uWindow: { value: 9 }, uTableBelow: { value: true } });
  /** Nobody reads smaller copies of this one. */
  private readonly softened = new CubePass(new Target(64, 64, { cube: true }), softenFragment, { uSource: { value: this.dim.target.texture } });
  private readonly stonePass = new ScreenPass(stoneFragment, {});
  /** The room as rough surfaces mirror it: from a mirror to the roughest one, in copies of half the size each. */
  private readonly mirrored = cubeTarget(256, ROUGHEST);
  private readonly sampled = new CubePass(this.mirrored, roughFragment, { uSource: { value: this.dim.target.texture }, uRough: { value: 0 }, uSpread: { value: 0 } });
  private readonly summed = new CubePass(this.mirrored, roughFragment, { uSource: { value: this.dim.target.texture }, uRough: { value: 0 }, uCopy: { value: 4 }, uAcross: { value: 16 } }, { EVEN: 1 });
  /** Sharp room with full-strength windows, for wet reflections. */
  readonly cube = this.sharp.target;
  /** The same room as a honed surface reflects it. */
  readonly soft = this.softened.target;
  readonly stone = new Target(2048, 2048, { format: BYTES, filter: "copies", repeats: true, reads: 8 });

  /** With less than all of the size its details are soft, for a computer without a GPU. */
  constructor(private readonly gpu: Gpu, size = 1) {
    this.cube.setSize(1024 * size, 1024 * size);
    this.stone.setSize(2048 * size, 2048 * size);
  }

  bake(): void {
    const { gpu, stone } = this, { width, height } = stone;
    for (const pass of [this.sharp, this.dim]) {
      pass.draw(gpu);
      gpu.shrink(pass.target);
    }
    this.softened.draw(gpu);
    for (let i = 0; i < STRIPS; i++) {
      this.stonePass.draw(gpu, stone, new Vector4(0, (i * height) / STRIPS, width, height / STRIPS));
      gpu.gl.flush();
    }
    gpu.shrink(stone);
  }

  /** The room whose window strength matches the key light, blurred for the tools. Call `bake` first. */
  prefilter(): Texture {
    for (let copy = 0; copy <= ROUGHEST; copy++) {
      const rough = 1 - Math.sqrt(1 - copy / ROUGHEST), pass = copy > ROUGHEST - SUMMED ? this.summed : this.sampled;
      pass.uniforms.uRough!.value = rough;
      // Each read takes the copy whose points are as large as the part of the sky that it stands for.
      if (pass === this.sampled) pass.uniforms.uSpread!.value = rough > 0 ? 8 + 0.5 * Math.log2(6 / (READS * rough ** 4)) + 0.5 : 0;
      pass.draw(this.gpu, copy);
    }
    return this.mirrored.texture;
  }
}
