import type { Camera } from "../core/camera";
import { Box3, Matrix4, Quaternion, Vector3 } from "../core/vector";
import type { Form } from "./forms";
import { List, Shader, Shape, Texture, type Gpu, type Lists, type Uniforms } from "./gl";
import { shader } from "./passes";
import { sharesOfLight } from "./shares";
import thingsVertex from "./shaders/things.vert.glsl?raw";
import thingsFragment from "./shaders/things.frag.glsl?raw";

/** What a thing is made of. Lengths are from 0 to 1. */
export interface Stuff {
  /** As on the screen. */
  readonly colour: number;
  readonly metal?: number;
  readonly rough: number;
  /** How much clear varnish is on it, and how rough that is. */
  readonly coat?: number;
  readonly coatRough?: number;
  readonly picture?: Texture;
  /** Its green says how much of `rough` there is. */
  readonly scratches?: Texture;
  /** Whether its forms have `tints`. */
  readonly isTinted?: boolean;
  readonly hasTwoSides?: boolean;
  /** So dark that no light shows. */
  readonly isBlack?: boolean;
}

/** Amounts of light for a colour on the screen. */
export function lightOf(colour: number): Vector3 {
  const [r, g, b] = [16, 8, 0].map((shift) => {
    const v = ((colour >> shift) & 255) / 255;
    return v < 0.04045 ? v * 0.0773993808 : (v * 0.9478672986 + 0.0521327014) ** 2.4;
  });
  return new Vector3(r, g, b);
}

/** Holds things that move together. */
export class Group {
  isShown = true;
  readonly place = new Vector3();
  readonly turn = new Quaternion();
  readonly world = new Matrix4();
  constructor(private readonly within: Group | null = null) {}

  /** Finds out where it is, after that for the group it is in. */
  settle(): void {
    this.world.compose(this.place, this.turn);
    if (this.within) this.world.multiplyMatrices(this.within.world, this.world);
  }
  isIn(group: Group): boolean {
    return this === group || (this.within?.isIn(group) ?? false);
  }
  /** Whether it shows, with all that it is in. */
  get shows(): boolean {
    return this.isShown && (this.within?.shows ?? true);
  }
}

interface Thing {
  readonly shape: Shape;
  readonly shader: Shader;
  readonly group: Group;
  /** Around its corners, in its group, and a ball around the same middle that holds them all. */
  readonly box: Box3;
  readonly middle: Vector3;
  readonly reach: number;
}

/** Turns what is above the table into what is seen in it. */
const MIRROR = new Matrix4().set(1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

/** All that stands or moves on the table and is no jelly. */
export class Things {
  /** Lamps, see table.glsl. */
  private readonly lamps = { uLampAt: { value: [new Vector3(), new Vector3()] }, uLamp: { value: [new Vector3(), new Vector3()] } };
  private readonly seen = { uSeen: { value: new Matrix4() }, viewMatrix: { value: new Matrix4() }, projectionMatrix: { value: new Matrix4() } };
  private readonly room: { value: Texture | null } = { value: null };
  private readonly share = { value: sharesOfLight() };
  private readonly groups: Group[] = [];
  private readonly things: Thing[] = [];
  private readonly stuffs: Shader[] = [];

  /** `modelMatrix` is where the thing is that is being drawn. */
  constructor(private readonly modelMatrix: { value: Matrix4 }) {}

  /** The room as rough surfaces mirror it. */
  set light(room: Texture) {
    this.room.value = room;
  }

  group(within: Group | null = null): Group {
    const group = new Group(within);
    this.groups.push(group);
    return group;
  }

  /** Later stuff is drawn later. */
  stuff({ colour, metal = 0, rough, coat = 0, coatRough = 0, picture, scratches, isTinted, hasTwoSides, isBlack }: Stuff): Shader {
    const uniforms: Uniforms = {
      ...this.lamps, ...this.seen, modelMatrix: this.modelMatrix, uRoom: this.room, uShare: this.share,
      uColour: { value: lightOf(colour) }, uMetal: { value: metal }, uRough: { value: rough }, uCoat: { value: coat }, uCoatRough: { value: coatRough },
      uPicture: { value: picture ?? null }, uScratches: { value: scratches ?? null },
    };
    const has = { PICTURE: picture, SCRATCHED: scratches, TINTED: isTinted, COATED: coat > 0, BOTH_SIDES: hasTwoSides, BLACK: isBlack };
    const defines = Object.fromEntries(Object.entries(has).flatMap(([name, value]) => (value ? [[name, 1]] : [])));
    const made = shader({ vertex: thingsVertex, fragment: thingsFragment, uniforms, defines, side: hasTwoSides ? "both" : "front" });
    this.stuffs.push(made);
    return made;
  }

  add({ position, normal, uv, tints, index }: Form, stuff: Shader, group: Group): void {
    const lists: Lists = { position: new List(position, 3, true), normal: new List(normal, 3, true), uv: new List(uv, 2, true) }, corners = position.length / 3;
    if (stuff.options.defines!.TINTED) lists.colour = new List(tints ?? new Float32Array(position.length).fill(1), 3, true);
    const box = new Box3().setFromArray(position), middle = box.getCenter(new Vector3()), at = new Vector3();
    let reach = 0;
    for (let i = 0; i < position.length; i += 3) reach = Math.max(reach, at.fromArray(position, i).distanceTo(middle));
    const shape = new Shape(index?.length ?? corners, lists, index && new List(corners < 65535 ? Uint16Array.from(index) : Uint32Array.from(index), 1, true));
    this.things.push({ shape, shader: stuff, group, box, middle, reach });
    this.things.sort((a, b) => this.stuffs.indexOf(a.shader) - this.stuffs.indexOf(b.shader));
  }

  /** Call it after a group has moved. */
  settle(): void {
    for (const group of this.groups) group.settle();
  }

  /** Around all that is in a group and in those within it. */
  boxOf(whole: Group): Box3 {
    const all = new Box3(), corner = new Vector3();
    for (const { box: { min, max }, group } of this.things)
      if (group.isIn(whole)) for (let i = 0; i < 8; i++) all.expandByPoint(corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(group.world));
    return all;
  }

  /** Lights the things with two lamps, whose colours are how much they shine. */
  draw(gpu: Gpu, { view, projection }: Camera, lampsAt: readonly Vector3[], lamps: readonly Vector3[], isMirrored = false): void {
    const { uSeen, viewMatrix, projectionMatrix } = this.seen, { uLampAt, uLamp } = this.lamps, through = isMirrored ? new Matrix4().multiplyMatrices(view, MIRROR) : view;
    viewMatrix.value = view;
    projectionMatrix.value = projection;
    lampsAt.forEach((at, i) => uLampAt.value[i]!.copy(at).applyMatrix4(through));
    lamps.forEach((lamp, i) => uLamp.value[i]!.copy(lamp).multiplyScalar(Math.PI));
    gpu.isMirrored = isMirrored;
    for (const { shape, shader, group } of this.things) {
      if (!group.shows && !gpu.isSending) continue;
      this.modelMatrix.value = group.world;
      uSeen.value.multiplyMatrices(through, group.world);
      gpu.draw(shader, shape);
    }
    gpu.isMirrored = false;
  }

  /**
   * Draws what stands in the light with a shader of the light maps. It leaves out what lies wholly farther than 1 from the
   * middle of the table along an axis, and always did: those parts throw no shadow.
   */
  cast(gpu: Gpu, shader: Shader): void {
    const at = new Vector3();
    for (const { shape, group, middle, reach } of this.things) {
      at.copy(middle).applyMatrix4(group.world);
      if (!gpu.isSending && (!group.shows || Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z)) > 1 + reach)) continue;
      this.modelMatrix.value = group.world;
      gpu.draw(shader, shape);
    }
  }
}
