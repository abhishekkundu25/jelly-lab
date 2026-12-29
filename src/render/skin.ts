import { Box3 } from "../core/vector";
import { MOST } from "../liquid/loose";
import { Mesher, MOST_VERTICES, MOTION, type Divided, type Jelly } from "../liquid/mesher";
import type { Mesh } from "../liquid/messages";
import type { Film } from "../liquid/remote";
import { List, Shape } from "./gl";

/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;
/** Liquid is not drawn below this height. */
const LOWEST = 0.003;

/** The surface of loose liquid as a mesh. */
export class Skin {
  readonly shape: Shape;
  readonly bounds = new Box3();
  private readonly mesher: Mesher;
  private readonly lists;
  /** For each liquid, the code of a vertex. */
  private readonly codes: readonly number[];
  /** The mesh of another thread that the lists hold, instead of that of the mesher here. */
  private guest: Mesh | null = null;
  /** The liquid that all codes are of, if there is only one. */
  private kind = -1;

  /** `media` gives the number among the MEDIA for each liquid. */
  constructor(media: readonly number[]) {
    this.codes = media.map((medium) => 1 + DROP + 4 * medium);
    const { position, normal, code, index } = (this.mesher = new Mesher(MOST, this.codes));
    const { position: place, index: corners, ...others } = (this.lists = { position: new List(position, 3), normal: new List(normal, 4), code: new List(code, 1), index: new List(index, 1) });
    this.shape = new Shape(0, { position: place, rest: place, gap: new List(new Float32Array(MOST_VERTICES).fill(1), 1, true), ...others }, corners);
  }

  /** Returns whether there is or was anything to see. */
  show(loose: Divided, jellies: Iterable<Jelly>, coarse: boolean): boolean {
    const before = this.shape.count > 0, { mesher, shape, lists: { position, normal, code, index } } = this;
    this.bounds.makeEmpty();
    if (this.guest) mesher.forgetCodes();
    this.guest = null;
    if (loose.count > 0) mesher.wrap(loose, loose.gap, coarse, jellies);
    shape.count = loose.count > 0 ? mesher.indices : 0;
    if (shape.count === 0) return before;
    const [x0, y0, z0, x1, y1, z1] = mesher.corners as unknown as number[];
    this.bounds.min.set(x0!, y0!, z0!);
    this.bounds.max.set(x1!, y1!, z1!);
    send(position, mesher.vertices);
    send(normal, mesher.vertices);
    if (mesher.recoded) send(code, mesher.vertices);
    send(index, mesher.indices);
    return true;
  }

  /** Shows a surface that another thread has made, where it is by now. Returns whether there is or was anything to see. */
  place(film: Film): boolean {
    const before = this.shape.count > 0, { mesh } = film, { vertices, indices, block, kind } = mesh, { shape, lists: { position, normal, code, index }, mesher, bounds } = this;
    bounds.makeEmpty();
    if (!this.guest) this.kind = -1;
    shape.count = indices;
    if (indices === 0) {
      this.guest = mesh;
      return before;
    }
    if (this.guest !== mesh) {
      this.guest = mesh;
      mesher.index.set(new Uint32Array(block, (12 + MOTION) * vertices, indices));
      mesher.normal.set(new Int16Array(block, (12 + MOTION) * vertices + 4 * indices, 4 * vertices));
      send(normal, vertices);
      send(index, indices);
      if (typeof kind !== "number") {
        for (let v = 0; v < vertices; v++) mesher.code[v] = this.codes[kind[v]!]!;
        send(code, vertices);
      } else if (kind !== this.kind) {
        mesher.code.fill(this.codes[kind]!);
        send(code, MOST_VERTICES);
      }
      this.kind = typeof kind === "number" ? kind : -1;
    }
    carry(film, mesher.position, bounds);
    send(position, vertices);
    return true;
  }
}

/** Uploads the first `count` items with the next picture. */
function send(list: List, count: number): void {
  list.changes = [];
  list.change(0, count * list.size);
}

/** Moves each vertex as far as it has gone since: by its own speed, and with the jelly that it clings to. */
function carry({ mesh: { vertices, block }, ahead, moves }: Film, to: Float32Array, { min, max }: Box3): void {
  const from = new Float32Array(block, 0, 3 * vertices), motion = new Float32Array(block, 12 * vertices, (MOTION / 4) * vertices), bytes = new Uint8Array(block, 12 * vertices, MOTION * vertices);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let v = 0, i = 0, m = 0; v < vertices; v++, i += 3, m += 4) {
    const px = from[i]!, py = from[i + 1]!, pz = from[i + 2]!;
    let x = px + ahead * motion[m]!, y = py + ahead * motion[m + 1]!, z = pz + ahead * motion[m + 2]!;
    for (let k = 4 * m + 12; k < 4 * m + 14; k++) {
      const much = bytes[k + 2]! / 255, at = 12 * bytes[k]!;
      if (much === 0) continue;
      x += much * (moves[at]! * px + moves[at + 1]! * py + moves[at + 2]! * pz + moves[at + 3]!);
      y += much * (moves[at + 4]! * px + moves[at + 5]! * py + moves[at + 6]! * pz + moves[at + 7]!);
      z += much * (moves[at + 8]! * px + moves[at + 9]! * py + moves[at + 10]! * pz + moves[at + 11]!);
    }
    // Not into the table.
    if (y < py && y < LOWEST) y = Math.min(py, LOWEST);
    to[i] = x;
    to[i + 1] = y;
    to[i + 2] = z;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  min.set(x0, y0, z0);
  max.set(x1, y1, z1);
}
