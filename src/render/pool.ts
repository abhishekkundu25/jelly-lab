import { Box3, Vector4 } from "../core/vector";
import { PUDDLE_CELL as CELL, PUDDLE_HALF, PUDDLE_TILE, PUDDLE_TILES, type Chart } from "../liquid/puddle";
import { TO_KEY } from "./environment";
import { FLOATS, List, Shape, SINGLES, Target, Texture, type Gpu, type Shader } from "./gl";
import { mediumUniforms } from "./media";
import { ScreenPass, shader } from "./passes";
import opticsChunk from "./shaders/optics.glsl?raw";
import poolFragment from "./shaders/pool.frag.glsl?raw";
import lightVertex from "./shaders/poollight.vert.glsl?raw";
import photonFragment from "./shaders/photon.frag.glsl?raw";

/** Texels across a cell. The curves between the cells are drawn at this resolution. */
const FINE = 5;
/** The same for their light, which is softer. A point is drawn for each of these. */
const LIGHT = 3;

/** The surface of the puddles as the shaders see it, which is smooth however coarse the grid is that they flow on. */
export class Pool {
  /** The smooth depth with its slopes along x and z, and what the liquid absorbs. */
  private readonly shape = new Target(1, 1, { count: 2 });
  /** What is left of the direct light on the stone below and around. */
  private readonly light = new Target(1, 1);
  private readonly cells = new Texture(1, 1, { format: FLOATS });
  private readonly tops = new Texture(1, 1, { format: SINGLES });
  /** Those with liquid near them. A point is drawn for each texel of their light. */
  private readonly tiles = new List(new Uint16Array(2 * PUDDLE_TILES), 2);
  private readonly points = new Shape((LIGHT * PUDDLE_TILE) ** 2, { aTile: this.tiles }, null, "points");
  private readonly shapePass: ScreenPass;
  private readonly lightShader: Shader;
  /** Around all liquid on the table. Empty when there is none. */
  readonly bounds = new Box3();
  readonly uniforms = {
    uPool: { value: this.shape.textures[0]! },
    uPoolDye: { value: this.shape.textures[1]! },
    uPoolLight: { value: this.light.texture },
    /** Where the maps begin on the table, and 1 by their size. */
    uPoolFrame: { value: new Vector4(0, 0, 1, 1) },
    /** Lowest and highest corner of the liquid. */
    uPoolArea: { value: new Vector4() },
    uPoolTop: { value: 0 },
    /** The greatest height in each tile and those around it, so that rays that pass over the puddles cost next to nothing. The maps hold nothing where it is 0. */
    uPoolTops: { value: this.tops },
  };

  /** `media` are the numbers of the liquids, at most four. */
  constructor(private readonly gpu: Gpu, media: readonly number[]) {
    const dyes = Array.from({ length: 4 }, (_, k) => mediumUniforms.uAbsorb.value[media[k] ?? media[0]!]!);
    this.shapePass = new ScreenPass(poolFragment, { uCells: { value: this.cells }, uDyes: { value: dyes } }, { FINE, CELL });
    this.lightShader = shader({
      vertex: `#define PI ${Math.PI}\nprecision highp float;\n${opticsChunk}\n${lightVertex}`, fragment: photonFragment,
      uniforms: { ...this.uniforms, uToKey: { value: TO_KEY }, uTexel: { value: CELL / LIGHT } }, defines: { TILE: LIGHT * PUDDLE_TILE }, blend: "adds", depth: "none",
    });
  }

  get present(): boolean {
    return !this.bounds.isEmpty();
  }

  /** Draws the maps for a chart of the puddles. */
  show(chart: Chart | null): void {
    this.bounds.makeEmpty();
    this.uniforms.uPoolTop.value = 0;
    if (!chart) return;
    const { area, x0, z0, wide, high, top, cells, tops, tiles } = chart, { gpu, shape, light } = this;
    shape.setSize(FINE * wide, FINE * high);
    light.setSize(LIGHT * wide, LIGHT * high);
    this.cells.fill(cells, wide, high);
    this.tops.fill(tops, wide / PUDDLE_TILE, high / PUDDLE_TILE);
    const edge = (cell: number) => cell * CELL - PUDDLE_HALF;
    this.bounds.min.set(edge(area.x0 - 1), 0, edge(area.z0 - 1));
    this.bounds.max.set(edge(area.x1 + 2), top, edge(area.z1 + 2));
    const { min, max } = this.bounds, { uPoolFrame, uPoolArea, uPoolTop } = this.uniforms;
    uPoolFrame.value.set(edge(x0), edge(z0), 1 / (wide * CELL), 1 / (high * CELL));
    uPoolArea.value.set(min.x, min.z, max.x, max.z);
    uPoolTop.value = top;
    this.tiles.array.set(tiles);
    this.tiles.changes = [];
    this.tiles.change(0, tiles.length);
    this.points.tiles = tiles.length / 2;
    // Not tile by tile: two passes that share the list of tiles made the whole frame 3 ms slower in Chrome on a Mac.
    this.shapePass.draw(gpu, shape);
    gpu.clear(light, 0);
    gpu.draw(this.lightShader, this.points);
  }
}
