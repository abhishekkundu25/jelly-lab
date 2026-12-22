import * as THREE from "three";
import { MOST, type Loose } from "../liquid/loose";
import { MODULE } from "../wasm/skin";

/** Edge of the cells in which the surface is looked for, in gaps. The kernel of a particle grows with it. */
const FINE = 0.6, COARSE = 0.75;
/** The surface ends this far off jelly, or the jelly behind it would be drawn wrongly. */
const OFF = 0.008;
const MOST_VERTICES = 60000, MOST_BLOCKS = 5000;
/** Vertices of jelly that the kernel takes at once. CHUNK in native/skin/src/jelly.rs. */
const CHUNK = 4096;
/** Edge of the cells in which jelly next to a particle is looked for, in gaps. */
const NEAR = 1.2;
/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;

/** The functions of native/skin/src/lib.rs. */
interface Kernel {
  readonly memory: WebAssembly.Memory;
  make(particles: number, vertices: number, blocks: number): number;
  begin(count: number, edge: number): void;
  add_jelly(count: number): void;
  wrap(cell: number, off: number): void;
}

/** What the surface is made of. The lists are the memory of the kernel, so nothing is copied on the way to the GPU. */
export type Surface = Pick<Loose, "count" | "place" | "volume" | "kind" | "wall">;

/** With how far its particles are apart. */
type Divided = Surface & Pick<Loose, "gap">;

/** The surface of a piece of jelly. */
export interface Jelly {
  readonly position: Float32Array;
  readonly normal: Float32Array;
}

/** Finds the surface of loose liquid, see native/skin. */
export class Mesher {
  readonly position: Float32Array;
  readonly normal: Int16Array;
  readonly code: Float32Array;
  readonly index: Uint32Array;
  vertices = 0;
  indices = 0;
  /** Whether `code` has changed. */
  recoded = false;
  /** Lowest and highest corner of a box around it. */
  readonly corners: Float32Array;
  private readonly kernel: Kernel;
  private readonly place: Float32Array;
  private readonly volume: Float32Array;
  private readonly kind: Uint8Array;
  private readonly wall: Float32Array;
  private readonly state: Uint32Array;
  private readonly jellyPlace: Float32Array;
  private readonly jellyNormal: Float32Array;

  /** `codes` has the code of a vertex for each kind of liquid. */
  constructor(particles: number, codes: readonly number[]) {
    const module = new WebAssembly.Module(Uint8Array.from(atob(MODULE), (c) => c.charCodeAt(0)));
    this.kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
    const lists = this.kernel.make(particles, MOST_VERTICES, MOST_BLOCKS), { buffer } = this.kernel.memory;
    const [place, volume, kind, wall, position, normal, code, index] = new Uint32Array(buffer, lists, 8) as unknown as number[];
    this.place = new Float32Array(buffer, place, 3 * particles);
    this.volume = new Float32Array(buffer, volume, particles);
    this.kind = new Uint8Array(buffer, kind, particles);
    this.wall = new Float32Array(buffer, wall, 4 * particles);
    this.position = new Float32Array(buffer, position, 3 * MOST_VERTICES);
    this.normal = new Int16Array(buffer, normal, 4 * MOST_VERTICES);
    this.code = new Float32Array(buffer, code, MOST_VERTICES);
    this.index = new Uint32Array(buffer, index, 6 * MOST_VERTICES);
    this.state = new Uint32Array(buffer, lists + 32, 17);
    this.corners = new Float32Array(buffer, lists + 40, 6);
    new Float32Array(buffer, lists + 64, 8).set(codes);
    const [jellyPlace, jellyNormal] = new Uint32Array(buffer, lists + 100, 2);
    this.jellyPlace = new Float32Array(buffer, jellyPlace, 3 * CHUNK);
    this.jellyNormal = new Float32Array(buffer, jellyNormal, 3 * CHUNK);
  }

  /** `jellies` are all that the liquid could touch. */
  wrap({ count, place, volume, kind, wall }: Surface, gap: number, coarse: boolean, jellies: Iterable<Jelly> = []): void {
    const { kernel, jellyPlace, jellyNormal } = this;
    this.place.set(place.subarray(0, 3 * count));
    this.volume.set(volume.subarray(0, count));
    this.kind.set(kind.subarray(0, count));
    this.wall.set(wall.subarray(0, 4 * count));
    kernel.begin(count, NEAR * gap);
    for (const { position, normal } of jellies)
      for (let i = 0; i < position.length; i += 3 * CHUNK) {
        const some = position.subarray(i, i + 3 * CHUNK);
        jellyPlace.set(some);
        jellyNormal.set(normal.subarray(i, i + 3 * CHUNK));
        kernel.add_jelly(some.length / 3);
      }
    kernel.wrap((coarse ? COARSE : FINE) * gap, OFF);
    this.vertices = this.state[0]!;
    this.indices = this.state[1]!;
    this.recoded = this.state[16] !== 0;
  }
}

/** The surface of loose liquid as a mesh. */
export class Skin {
  readonly mesh: THREE.Mesh;
  readonly bounds = new THREE.Box3();
  /** Fewer and larger triangles, for slow devices. */
  coarse = false;
  private readonly mesher: Mesher;

  /** `media` gives the number among the MEDIA for each liquid. */
  constructor(media: readonly number[]) {
    const { position, normal, code, index } = (this.mesher = new Mesher(MOST, media.map((medium) => 1 + DROP + 4 * medium)));
    const geometry = new THREE.BufferGeometry(), place = new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", place);
    geometry.setAttribute("rest", place);
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 4, true).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("code", new THREE.BufferAttribute(code, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("gap", new THREE.BufferAttribute(new Float32Array(MOST_VERTICES).fill(1), 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(geometry);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Returns whether there is or was anything to see. */
  show(loose: Divided, jellies: Iterable<Jelly>): boolean {
    const before = this.mesh.visible, { mesher, mesh: { geometry } } = this;
    this.bounds.makeEmpty();
    if (loose.count > 0) mesher.wrap(loose, loose.gap, this.coarse, jellies);
    this.mesh.visible = loose.count > 0 && mesher.indices > 0;
    if (!this.mesh.visible) return before;
    const [x0, y0, z0, x1, y1, z1] = mesher.corners as unknown as number[];
    this.bounds.min.set(x0!, y0!, z0!);
    this.bounds.max.set(x1!, y1!, z1!);
    geometry.setDrawRange(0, mesher.indices);
    const { position, normal, code } = geometry.attributes as Record<string, THREE.BufferAttribute>;
    send(position!, mesher.vertices);
    send(normal!, mesher.vertices);
    if (mesher.recoded) send(code!, mesher.vertices);
    send(geometry.index!, mesher.indices);
    return true;
  }
}

/** Uploads the first `count` items with the next picture. */
function send(attribute: THREE.BufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
