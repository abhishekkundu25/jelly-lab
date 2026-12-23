import * as THREE from "three";
import { ScreenPass, type Uniforms } from "./passes";
import cubeFace from "./shaders/cubeface.glsl?raw";
import environmentFragment from "./shaders/environment.frag.glsl?raw";
import softenFragment from "./shaders/soften.frag.glsl?raw";
import stoneFragment from "./shaders/stone.frag.glsl?raw";

/** Unit vector from the table towards the key light. The window in the room is drawn around it. */
export const TO_KEY = new THREE.Vector3(-0.56, 0.64, -0.6).normalize();

const cubeTarget = (size: number) => new THREE.WebGLCubeRenderTarget(size, {
  type: THREE.HalfFloatType,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
});

/** Draws all sides of a cube. */
class CubePass {
  private readonly pass: ScreenPass;

  constructor(readonly target: THREE.WebGLCubeRenderTarget, fragment: string, uniforms: Uniforms) {
    this.pass = new ScreenPass(`${cubeFace}\n${fragment}`, { uFace: { value: 0 }, ...uniforms });
  }

  draw(renderer: THREE.WebGLRenderer): void {
    for (let face = 0; face < 6; face++) {
      this.pass.uniforms.uFace!.value = face;
      this.pass.draw(renderer, this.target, null, face);
    }
  }

  dispose(): void {
    this.target.dispose();
    this.pass.dispose();
  }
}

/** Strips in which the stone is drawn. All at once it is the longest draw of the start, and Windows resets a GPU that is busy for too long. */
const STRIPS = 8;

/** All that is drawn only once and then looked up: the room and the stone of the table. */
export class Room {
  private readonly sharp = new CubePass(cubeTarget(1024), environmentFragment, { uToKey: { value: TO_KEY }, uWindow: { value: 30 }, uTableBelow: { value: false } });
  private readonly dim = new CubePass(cubeTarget(256), environmentFragment, { uToKey: { value: TO_KEY }, uWindow: { value: 9 }, uTableBelow: { value: true } });
  private readonly softened = new CubePass(cubeTarget(64), softenFragment, { uSource: { value: this.dim.target.texture } });
  private readonly stonePass = new ScreenPass(stoneFragment, {});
  private prefiltered: THREE.WebGLRenderTarget | null = null;
  /** Sharp room with full-strength windows, for wet reflections. */
  readonly cube = this.sharp.target;
  /** The same room as a honed surface reflects it. */
  readonly soft = this.softened.target;
  readonly stone = new THREE.WebGLRenderTarget(2048, 2048, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: 8,
  });

  /** With less than all of the size its details are soft, for a computer without a GPU. */
  constructor(private readonly renderer: THREE.WebGLRenderer, size = 1) {
    this.cube.setSize(1024 * size, 1024 * size);
    this.stone.setSize(2048 * size, 2048 * size);
  }

  bake(): void {
    const { renderer, stone } = this, { width, height } = stone;
    for (const pass of [this.sharp, this.dim, this.softened]) pass.draw(renderer);
    for (let i = 0; i < STRIPS; i++) {
      // Its smaller copies are made once, from all of it.
      stone.texture.generateMipmaps = i === STRIPS - 1;
      this.stonePass.draw(renderer, stone, new THREE.Vector4(0, (i * height) / STRIPS, width, height / STRIPS));
      renderer.getContext().flush();
    }
  }

  /** The room whose window strength matches the key light, blurred for the tools. Call `bake` first. */
  prefilter(): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.prefiltered?.dispose();
    this.prefiltered = pmrem.fromCubemap(this.dim.target.texture);
    pmrem.dispose();
    return this.prefiltered.texture;
  }

  dispose(): void {
    for (const one of [this.sharp, this.dim, this.softened, this.stonePass, this.stone, this.prefiltered]) one?.dispose();
  }
}
