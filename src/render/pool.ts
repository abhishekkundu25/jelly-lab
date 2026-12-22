import * as THREE from "three";
import type { Loose } from "../liquid/loose";
import { PUDDLE_CELLS, PUDDLE_HALF, type Puddle } from "../liquid/puddle";
import { TO_KEY } from "./environment";
import { mediumUniforms } from "./media";
import { clear, floatTarget, PointPass, ScreenPass, shader } from "./passes";
import opticsChunk from "./shaders/optics.glsl?raw";
import poolFragment from "./shaders/pool.frag.glsl?raw";
import lightVertex from "./shaders/poollight.vert.glsl?raw";
import photonFragment from "./shaders/photon.frag.glsl?raw";

const CELL = (2 * PUDDLE_HALF) / PUDDLE_CELLS;
/** Texels across a cell. The curves between the cells are drawn at this resolution. */
const FINE = 5;
/** The maps cover a multiple of so many cells, so that they seldom change their size. */
const BLOCK = 16;
/** Cells across a tile, for which the greatest height near it is known. Divides a block. */
const TILE = 4;
/** Cells around the puddle that its light can reach. */
const AROUND = 5;
/** Liquid climbs this much where it meets jelly, and rings of cells under the jelly that carry its surface on. */
const CLIMB = 0.05, RINGS = 2;

/** Loose liquid lifts the puddle from as far above it, by a part of its volume. */
const FOOT = 0.16, LIFT = 0.6;
/** As in optics.glsl. */
const SWELL = 0.02;

/** The surface of the puddles as the shaders see it, which is smooth however coarse the grid is that they flow on. */
export class Pool {
  /** The smooth depth with its slopes along x and z, and what the liquid absorbs. */
  private readonly shape = floatTarget(1, 1, { count: 2 });
  /** What is left of the direct light on the stone below and around. */
  private readonly light = floatTarget(1, 1);
  private cells = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  private readonly tops = new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType);
  private readonly shapePass: ScreenPass;
  private readonly lightPass: PointPass;
  /** Around all liquid on the table. Empty when there is none. */
  readonly bounds = new THREE.Box3();
  readonly uniforms = {
    uPool: { value: this.shape.textures[0]! },
    uPoolDye: { value: this.shape.textures[1]! },
    uPoolLight: { value: this.light.texture },
    /** Where the maps begin on the table, and 1 by their size. */
    uPoolFrame: { value: new THREE.Vector4(0, 0, 1, 1) },
    /** Lowest and highest corner of the liquid. */
    uPoolArea: { value: new THREE.Vector4() },
    uPoolTop: { value: 0 },
    /** The greatest height in each tile and those around it, so that rays that pass over the puddles cost next to nothing. */
    uPoolTops: { value: this.tops },
  };

  /** `media` are the numbers of the liquids, at most four. */
  constructor(private readonly renderer: THREE.WebGLRenderer, media: readonly number[]) {
    const dyes = Array.from({ length: 4 }, (_, k) => mediumUniforms.uAbsorb.value[media[k] ?? media[0]!]!);
    this.shapePass = new ScreenPass(poolFragment, { uCells: { value: null }, uDyes: { value: dyes } }, { FINE, CELL });
    this.lightPass = new PointPass(shader({
      vertex: `#define PI ${Math.PI}\nprecision highp float;\n${opticsChunk}\n${lightVertex}`, fragment: photonFragment,
      uniforms: { ...this.uniforms, uToKey: { value: TO_KEY }, uTexel: { value: CELL / FINE } },
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false,
    }));
  }

  get present(): boolean {
    return !this.bounds.isEmpty();
  }

  /** Loose liquid that touches the puddle lifts its surface, so that a stream stands on a foot and not in a sharp corner. */
  show({ area, depths, blocked }: Pick<Puddle, "area" | "depths" | "blocked">, loose?: Pick<Loose, "count" | "place" | "volume" | "kind">): void {
    this.bounds.makeEmpty();
    this.uniforms.uPoolTop.value = 0;
    if (!area) return;
    const whole = (cells: number) => BLOCK * Math.ceil(cells / BLOCK);
    const wide = whole(area.x1 - area.x0 + 1 + 2 * AROUND), high = whole(area.z1 - area.z0 + 1 + 2 * AROUND);
    const x0 = area.x0 - AROUND, z0 = area.z0 - AROUND;
    if (this.cells.image.width !== wide || this.cells.image.height !== high) {
      this.cells.dispose();
      this.cells = new THREE.DataTexture(new Float32Array(4 * wide * high), wide, high, THREE.RGBAFormat, THREE.FloatType);
      this.tops.dispose();
      this.tops.image = { data: new Float32Array((wide * high) / TILE ** 2), width: wide / TILE, height: high / TILE };
      for (const target of [this.shape, this.light]) target.setSize(FINE * wide, FINE * high);
    }
    const cells = this.cells.image.data as Float32Array;
    cells.fill(0);
    for (let j = area.z0; j <= area.z1; j++)
      for (let i = area.x0; i <= area.x1; i++) {
        const at = 4 * (i - x0 + wide * (j - z0)), from = i + PUDDLE_CELLS * j;
        depths.forEach((list, k) => (cells[at + k] = list[from]!));
      }
    const flat = cells.slice();
    for (let i = 0; loose && i < loose.count; i++) {
      const a = Math.floor((loose.place[3 * i]! + PUDDLE_HALF) / CELL) - x0, b = Math.floor((loose.place[3 * i + 2]! + PUDDLE_HALF) / CELL) - z0;
      if (a < AROUND || b < AROUND || a >= wide - AROUND || b >= high - AROUND) continue;
      const at = 4 * (a + wide * b), near = 1 - (loose.place[3 * i + 1]! - depthOf(flat, at)) / FOOT;
      if (near > 0) cells[at + loose.kind[i]!]! += (LIFT * Math.min(near, 1) * loose.volume[i]!) / CELL ** 2;
    }
    this.reachUnder(cells, wide, high, x0, z0, blocked);
    smooth(cells, 4, wide, high);
    smooth(cells, 4 * wide, high, wide);
    const top = this.findTops(cells, wide);
    if (top === 0) return;
    this.cells.needsUpdate = true;
    const edge = (cell: number) => cell * CELL - PUDDLE_HALF;
    this.bounds.set(new THREE.Vector3(edge(area.x0 - 1), 0, edge(area.z0 - 1)), new THREE.Vector3(edge(area.x1 + 2), top, edge(area.z1 + 2)));
    const { min, max } = this.bounds, { uPoolFrame, uPoolArea, uPoolTop } = this.uniforms;
    uPoolFrame.value.set(edge(x0), edge(z0), 1 / (wide * CELL), 1 / (high * CELL));
    uPoolArea.value.set(min.x, min.z, max.x, max.z);
    uPoolTop.value = max.y;
    this.shapePass.uniforms.uCells!.value = this.cells;
    this.shapePass.draw(this.renderer, this.shape);
    this.lightPass.setCount(this.light.width * this.light.height);
    clear(this.renderer, this.light, 0);
    this.lightPass.draw(this.renderer);
  }

  /** Returns the greatest height of all. */
  private findTops(cells: Float32Array, wide: number): number {
    const { data, width, height } = this.tops.image as { data: Float32Array; width: number; height: number };
    data.fill(0);
    let top = 0;
    for (let cell = 0; cell < cells.length / 4; cell++) {
      const depth = depthOf(cells, 4 * cell);
      if (depth === 0) continue;
      top = Math.max(top, depth + SWELL);
      const a = Math.floor((cell % wide) / TILE), b = Math.floor(cell / wide / TILE);
      for (let j = Math.max(0, b - 1); j <= Math.min(height - 1, b + 1); j++)
        for (let i = Math.max(0, a - 1); i <= Math.min(width - 1, a + 1); i++) data[i + width * j] = Math.max(data[i + width * j]!, depth + SWELL);
    }
    this.tops.needsUpdate = true;
    return top;
  }

  /** Carries the surface on below the edge of jelly that stands in it, or it would end in a rim before the jelly. */
  private reachUnder(cells: Float32Array, wide: number, high: number, x0: number, z0: number, blocked: Uint8Array): void {
    const isWet = (at: number) => depthOf(cells, at) > 0;
    for (let ring = 0; ring < RINGS; ring++) {
      const found: [number, number[]][] = [];
      for (let j = 1; j < high - 1; j++)
        for (let i = 1; i < wide - 1; i++) {
          const at = 4 * (i + wide * j);
          if (blocked[i + x0 + PUDDLE_CELLS * (j + z0)] !== 1 || isWet(at)) continue;
          const sum = [0, 0, 0, 0];
          let count = 0;
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) {
              const beside = at + 4 * (a + wide * b);
              if (!isWet(beside)) continue;
              count++;
              for (let k = 0; k < 4; k++) sum[k]! += cells[beside + k]!;
            }
          if (count > 0) found.push([at, sum.map((v) => v / count)]);
        }
      for (const [at, mean] of found) {
        const depth = mean.reduce((sum, v) => sum + v, 0), climb = ring === 0 ? CLIMB * Math.min(1, depth / CLIMB) : 0;
        for (let k = 0; k < 4; k++) cells[at + k] = mean[k]! * (1 + climb / depth);
      }
    }
  }

  dispose(): void {
    this.cells.dispose();
    this.tops.dispose();
    this.shape.dispose();
    this.light.dispose();
    this.shapePass.dispose();
    this.lightPass.dispose();
  }
}

const depthOf = (cells: Float32Array, at: number): number => cells[at]! + cells[at + 1]! + cells[at + 2]! + cells[at + 3]!;

/** Blends each cell with the two beside it, `step` numbers away, in a row of `length`, of which there are `rows`. Fronts move from cell to cell, which would show as ripples. */
function smooth(cells: Float32Array, step: number, length: number, rows: number): void {
  const between = step === 4 ? 4 * length : 4;
  for (let row = 0; row < rows; row++)
    for (let k = 0; k < 4; k++) {
      let before = 0;
      for (let i = 0, at = row * between + k; i < length; i++, at += step) {
        const here = cells[at]!, after = i + 1 < length ? cells[at + step]! : 0;
        cells[at] = 0.25 * before + 0.5 * here + 0.25 * after;
        before = here;
      }
    }
}
