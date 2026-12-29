import { Matrix4, Vector2, Vector3 } from "../core/vector";
import { TO_KEY } from "./environment";
import type { Cores } from "./cores";
import { mediumUniforms } from "./media";
import type { Pool } from "./pool";
import opticsChunk from "./shaders/optics.glsl?raw";
import mediumChunk from "./shaders/medium.glsl?raw";
import pocketsChunk from "./shaders/pockets.glsl?raw";
import { Shape, Target, type Gpu, type Shader, type Uniforms } from "./gl";
import { ScreenPass, shader } from "./passes";
import type { Things } from "./things";
import lightVertex from "./shaders/lightspace.vert.glsl?raw";
import depthFragment from "./shaders/lightdepth.frag.glsl?raw";
import blockFragment from "./shaders/lightblock.frag.glsl?raw";
import blockHeightFragment from "./shaders/blockheight.frag.glsl?raw";
import surfaceFragment from "./shaders/lightsurface.frag.glsl?raw";
import contactFragment from "./shaders/contact.frag.glsl?raw";
import photonVertex from "./shaders/photon.vert.glsl?raw";
import photonFragment from "./shaders/photon.frag.glsl?raw";
import coverFragment from "./shaders/cover.frag.glsl?raw";
import penumbraFragment from "./shaders/penumbra.frag.glsl?raw";
import shadowChunk from "./shaders/shadow.glsl?raw";
import keyFragment from "./shaders/keymap.frag.glsl?raw";
import ambientFragment from "./shaders/ambient.frag.glsl?raw";
import dryFragment from "./shaders/dry.frag.glsl?raw";
import ambientMixFragment from "./shaders/ambientmix.frag.glsl?raw";

const AMBIENT_SIZE = 256;
/** Blocks across the maps of what stands in the light. Divides every `map` of LightDetail. */
const COVER_SIZE = 64;
const FIRST_BLOCK = 4;
/** Texels across the map of scattered light, which has no detail. */
const SOFT_SIZE = 256;
const WET_SIZE = 768;
const WET_HALF = 7.5;
const DRYING_SECONDS = 7;
const CREEP_RATE = 6;
/** Seconds between two looks at the film while nothing moves, and the longest step it takes. */
const FILM_INTERVAL = 0.1;
const FILM_STEP = 1 / 30;
const TIGHT_BLUR = 0.055;
const WIDE_BLUR = 0.42;
/** Table area covered by the light maps never shrinks below this half size. */
const MIN_HALF = 2;

export interface LightDetail {
  /** Texels across the maps of the direct light. */
  map: number;
  /** Photons across that light: those that refract sharply and those that stand for scattered light. */
  photons: number;
  softPhotons: number;
}

export interface Bounds {
  min: Vector3;
  max: Vector3;
}

/**
 * Everything the light does to the table. All maps share one parametrisation: a point is projected
 * along the light onto y = 0 and looked up by its x and z there.
 */
export class LightMaps {
  readonly region = new Vector3(0, 0, 3);
  readonly depth = new Target(1, 1);
  readonly near = new Target(1, 1, { depth: "hides" });
  readonly key = new Target(1, 1, { filter: "copies" });
  readonly ambient = new Target(AMBIENT_SIZE, AMBIENT_SIZE);
  /** Moist film left on the table. */
  wet = new Target(WET_SIZE, WET_SIZE);
  private wetBefore = new Target(WET_SIZE, WET_SIZE);
  private readonly far = new Target(1, 1, { depth: "hides" });
  private readonly photons = new Target(1, 1);
  private readonly softPhotons = new Target(1, 1);
  private readonly finerCover = new Target(1, 1);
  private readonly cover = new Target(COVER_SIZE, COVER_SIZE);
  private readonly penumbra = new Target(COVER_SIZE, COVER_SIZE);
  private readonly overhead = new Target(AMBIENT_SIZE, AMBIENT_SIZE);
  private readonly blurA = new Target(AMBIENT_SIZE, AMBIENT_SIZE);
  private readonly tight = new Target(AMBIENT_SIZE, AMBIENT_SIZE);
  private readonly wide = new Target(AMBIENT_SIZE, AMBIENT_SIZE);

  private readonly light = { value: new Vector3() };
  private readonly keyLight = TO_KEY.clone().negate();
  private readonly overheadLight = new Vector3(0, -1, 0);
  private readonly depthShader: Shader;
  private readonly blockShader: Shader;
  private readonly blockHeightShader: Shader;
  private readonly nearShader: Shader;
  private readonly farShader: Shader;
  private readonly contactShader: Shader;
  private readonly photonShader: Shader;
  /** Their places are worked out by their numbers. */
  private readonly photonPoints = new Shape(0, {}, null, "points");
  private readonly coverPass: ScreenPass;
  private readonly penumbraPass: ScreenPass;
  private readonly keyPass: ScreenPass;
  private readonly blurPass: ScreenPass;
  private readonly mixPass: ScreenPass;
  private readonly dryPass: ScreenPass;
  private grids = { sharp: 1, soft: 1 };
  /** Seconds since anything moved. */
  private quiet = 0;
  /** Seconds that the film is behind, and how much of them it dries. */
  private due = { time: 0, drying: 0 };

  /** `modelMatrix` is where the thing is that is being drawn. */
  constructor(private readonly gpu: Gpu, cores: Cores, pool: Pool, modelMatrix: { value: Matrix4 }) {
    const uRegion = { value: this.region };
    const jelly: Uniforms = { uLight: this.light, uRegion, modelMatrix: { value: new Matrix4() } }, things: Uniforms = { ...jelly, modelMatrix };
    const additive = { blend: "adds", depth: "none" } as const;
    this.depthShader = shader({
      vertex: lightVertex, fragment: `${mediumChunk}\n${pocketsChunk}\n${depthFragment}`, defines: { JELLY: 1 }, side: "both",
      uniforms: { ...jelly, ...mediumUniforms }, blocks: [cores.block], ...additive,
    });
    this.blockShader = shader({ vertex: lightVertex, fragment: blockFragment, side: "both", uniforms: things, ...additive });
    // The projection onto the ground mirrors winding: BackSide keeps the faces turned to the light.
    this.nearShader = shader({
      vertex: lightVertex, fragment: surfaceFragment, defines: { JELLY: 1 }, uniforms: jelly, side: "back",
    });
    this.farShader = shader({
      vertex: lightVertex, fragment: surfaceFragment, defines: { JELLY: 1 }, uniforms: jelly, side: "front",
      depth: "farthest",
    });
    this.blockHeightShader = shader({
      vertex: lightVertex, fragment: blockHeightFragment, uniforms: things, side: "both", depth: "farthest",
    });
    this.contactShader = shader({
      vertex: lightVertex, fragment: `${mediumChunk}\n${contactFragment}`, defines: { JELLY: 1 }, side: "both",
      uniforms: {
        ...jelly,
        uLight: { value: this.overheadLight },
        uRegion: { value: new Vector3(0, 0, WET_HALF) },
        ...mediumUniforms,
      },
      blend: "most", depth: "none",
    });
    this.photonShader = shader({
      vertex: photonVertex, fragment: photonFragment, ...additive,
      uniforms: {
        uLight: this.light, uRegion,
        uDepth: { value: this.depth.texture }, uNear: { value: this.near.texture }, uFar: { value: this.far.texture },
        uGrid: { value: 1 }, uScattered: { value: false }, uShrink: { value: 1 }, uMapSize: { value: 1 },
      },
    });
    const uDepth = { value: this.depth.texture }, uFar = { value: this.far.texture };
    this.coverPass = new ScreenPass(coverFragment, {
      uDepth, uFiner: { value: null }, uFirst: { value: true }, uBlock: { value: 1 },
    });
    this.penumbraPass = new ScreenPass(`${shadowChunk}\n${penumbraFragment}`, {
      uRegion, uCover: { value: this.cover.texture }, uTop: { value: 0 },
    }, { COVER_SIZE });
    this.keyPass = new ScreenPass(`${shadowChunk}\n${keyFragment}`, {
      uRegion, uDepth, uFar, uPhotons: { value: this.photons.texture }, uSoftPhotons: { value: this.softPhotons.texture },
      uPenumbra: { value: this.penumbra.texture },
    }, { COVER_SIZE });
    this.blurPass = new ScreenPass(ambientFragment, {
      uSource: { value: null }, uStep: { value: new Vector2() }, uFirst: { value: false },
    });
    this.mixPass = new ScreenPass(ambientMixFragment, {
      uTight: { value: this.tight.texture }, uWide: { value: this.wide.texture },
    });
    this.dryPass = new ScreenPass(`${opticsChunk}\n${dryFragment}`, { ...pool.uniforms, uFilm: { value: null }, uCreep: { value: 0 }, uDried: { value: 0 } });
    this.clearWet();
  }

  setDetail({ map, photons, softPhotons }: LightDetail): void {
    for (const target of [this.depth, this.near, this.far, this.key, this.photons]) target.setSize(map, map);
    this.softPhotons.setSize(SOFT_SIZE, SOFT_SIZE);
    this.finerCover.setSize(map / FIRST_BLOCK, map / FIRST_BLOCK);
    this.photonShader.options.uniforms.uMapSize!.value = map;
    this.grids = { sharp: photons, soft: softPhotons };
  }

  clearWet(): void {
    this.gpu.clear(this.wet, 0);
    this.gpu.clear(this.wetBefore, 0);
  }

  /**
   * Lets the film dry for as long as it takes when nothing moves, now and then. Returns whether it has changed.
   * Call `cast` first when something has moved.
   */
  dry(jelly: readonly Shape[], moved: boolean, dt: number, drying: number): boolean {
    this.quiet = moved ? 0 : this.quiet + dt;
    if (this.quiet > DRYING_SECONDS) return false;
    this.due.time += dt;
    this.due.drying += drying;
    if (!moved && this.due.time < FILM_INTERVAL) return false;
    const steps = Math.max(1, Math.ceil(this.due.time / FILM_STEP - 0.01));
    const { uFilm, uCreep, uDried } = this.dryPass.uniforms;
    uCreep!.value = 1 - Math.exp((-CREEP_RATE * this.due.time) / steps);
    uDried!.value = this.due.drying / steps / DRYING_SECONDS;
    for (let i = 0; i < steps; i++) {
      [this.wet, this.wetBefore] = [this.wetBefore, this.wet];
      uFilm!.value = this.wetBefore.texture;
      this.dryPass.draw(this.gpu, this.wet);
    }
    this.drawJelly(jelly, this.contactShader);
    this.due = { time: 0, drying: 0 };
    return true;
  }

  /** Nothing that casts a shadow is higher than `top`. */
  cast(jelly: readonly Shape[], things: Things, bounds: Bounds, top: number): void {
    this.fit(bounds);
    this.light.value.copy(this.keyLight);
    const { gpu } = this;
    gpu.clear(this.depth, 0);
    this.drawJelly(jelly, this.depthShader);
    things.cast(gpu, this.blockShader);
    gpu.clear(this.near, 0);
    this.drawJelly(jelly, this.nearShader);
    gpu.clear(this.far, -1, 0);
    this.drawJelly(jelly, this.farShader);
    things.cast(gpu, this.blockHeightShader);
    this.throwPhotons(this.photons, this.grids.sharp, false);
    this.throwPhotons(this.softPhotons, this.grids.soft, true);
    this.findCover(this.finerCover, true, FIRST_BLOCK);
    this.findCover(this.cover, false, this.finerCover.width / COVER_SIZE);
    this.penumbraPass.uniforms.uTop!.value = top;
    this.penumbraPass.draw(this.gpu, this.penumbra);
    this.keyPass.draw(gpu, this.key);
    gpu.shrink(this.key);

    this.light.value.copy(this.overheadLight);
    gpu.clear(this.overhead, 0);
    this.drawJelly(jelly, this.depthShader);
    things.cast(gpu, this.blockShader);
    this.blur(this.overhead, this.tight, TIGHT_BLUR, true);
    this.blur(this.tight, this.wide, WIDE_BLUR, false);
    this.mixPass.draw(this.gpu, this.ambient);
  }

  private findCover(target: Target, first: boolean, block: number): void {
    const { uFiner, uFirst, uBlock } = this.coverPass.uniforms;
    uFiner!.value = first ? null : this.finerCover.texture;
    uFirst!.value = first;
    uBlock!.value = block;
    this.coverPass.draw(this.gpu, target);
  }

  private throwPhotons(target: Target, grid: number, scattered: boolean): void {
    const { uGrid, uScattered, uShrink } = this.photonShader.options.uniforms;
    uGrid!.value = grid;
    uScattered!.value = scattered;
    uShrink!.value = this.photons.width / target.width;
    this.photonPoints.count = grid ** 2;
    this.gpu.clear(target, 0);
    this.gpu.draw(this.photonShader, this.photonPoints);
  }

  private fit({ min, max }: Bounds): void {
    const lean = Math.max(max.y, 0);
    const shiftX = (-TO_KEY.x / TO_KEY.y) * lean;
    const shiftZ = (-TO_KEY.z / TO_KEY.y) * lean;
    const x0 = Math.min(min.x, min.x + shiftX), x1 = Math.max(max.x, max.x + shiftX);
    const z0 = Math.min(min.z, min.z + shiftZ), z1 = Math.max(max.z, max.z + shiftZ);
    const needed = Math.max(MIN_HALF, Math.max(x1 - x0, z1 - z0) / 2 + 0.9);
    const half = needed > this.region.z || needed < this.region.z - 0.75 ? Math.ceil(needed * 2) / 2 : this.region.z;
    this.region.set(Math.round((x0 + x1) * 2) / 4, Math.round((z0 + z1) * 2) / 4, Math.min(half, 9));
  }

  private drawJelly(jelly: readonly Shape[], shader: Shader): void {
    for (const shape of jelly) this.gpu.draw(shader, shape);
  }

  private blur(from: Target, to: Target, sigma: number, first: boolean): void {
    const { uSource, uStep, uFirst } = this.blurPass.uniforms;
    const step = sigma / 3.46 / (2 * this.region.z);
    uSource!.value = from.texture;
    uStep!.value.set(step, 0);
    uFirst!.value = first;
    this.blurPass.draw(this.gpu, this.blurA);
    uSource!.value = this.blurA.texture;
    uStep!.value.set(0, step);
    uFirst!.value = false;
    this.blurPass.draw(this.gpu, to);
  }
}
