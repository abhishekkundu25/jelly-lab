// The little of WebGL 2 that the picture needs. A browser can lose the graphics chip and get it back empty. So everything is
// made there when it is first used, and again after a loss. Only `Gpu` knows what it has made. All others hold on to the
// objects here, which can belong to several pictures at once.

/** How the numbers of a texture are kept on the chip, and what they are filled with. */
type Format = readonly [inside: number, outside: number, type: number];
export const BYTES: Format = [/* RGBA8 */ 0x8058, /* RGBA */ 0x1908, /* UNSIGNED_BYTE */ 0x1401];
/** The colours of a picture for the screen. They are read as amounts of light. */
export const COLOURS: Format = [/* SRGB8_ALPHA8 */ 0x8c43, 0x1908, 0x1401];
export const HALVES: Format = [/* RGBA16F */ 0x881a, 0x1908, /* HALF_FLOAT */ 0x140b];
export const HALF_PAIRS: Format = [/* RG16F */ 0x822f, /* RG */ 0x8227, 0x140b];
export const FLOATS: Format = [/* RGBA32F */ 0x8814, 0x1908, /* FLOAT */ 0x1406];
export const SINGLES: Format = [/* R32F */ 0x822e, /* RED */ 0x1903, 0x1406];
const DEPTHS: Format = [/* DEPTH_COMPONENT24 */ 0x81a6, /* DEPTH_COMPONENT */ 0x1902, /* UNSIGNED_INT */ 0x1405];

export interface TextureOptions {
  readonly format: Format;
  /** Whether it is read between its points, and with `copies` also from smaller ones of it, see `Gpu.shrink`. */
  readonly filter?: "nearest" | "linear" | "copies";
  readonly repeats?: boolean;
  /** Has six sides. */
  readonly cube?: boolean;
  /** So many reads at most where it is seen at a flat angle. */
  readonly reads?: number;
  /** The size is halved so many times at most. */
  readonly halvings?: number;
}

export class Texture {
  /** What is in it. Nothing for one that is only drawn into. */
  data: ArrayBufferView | HTMLCanvasElement | null = null;
  /** Whether that has to be sent again, and to a texture of another size. */
  isNew = false;
  isResized = false;
  constructor(public width: number, public height: number, readonly options: TextureOptions) {}

  /** Sends this before it is read again. A canvas has its first row at the top, and a list at the bottom. */
  fill(data: ArrayBufferView | HTMLCanvasElement, width = this.width, height = this.height): this {
    this.isResized ||= width !== this.width || height !== this.height;
    return Object.assign(this, { data, width, height, isNew: true });
  }
}

export interface TargetOptions extends Partial<TextureOptions> {
  /** What is nearer hides what is farther. With `read` a shader can ask how far that is. */
  readonly depth?: "hides" | "read";
  /** So many textures at once. */
  readonly count?: number;
}

/** What can be drawn into. */
export class Target {
  readonly textures: readonly Texture[];
  readonly depth: Texture | null;
  readonly hides: boolean;
  /** Where the picture goes, which can be larger than this. */
  readonly view = { x: 0, y: 0, width: 0, height: 0 };
  /** Gives back what it has on the chip. */
  dispose = (): void => {};

  constructor(public width: number, public height: number, { depth, count = 1, ...options }: TargetOptions = {}) {
    this.textures = Array.from({ length: count }, () => new Texture(width, height, { format: HALVES, filter: "linear", ...options }));
    this.depth = depth === "read" ? new Texture(width, height, { format: DEPTHS }) : null;
    this.hides = depth !== undefined;
    Object.assign(this.view, { width, height });
  }
  get texture(): Texture {
    return this.textures[0]!;
  }

  /** With another size it is empty. */
  setSize(width: number, height: number): void {
    Object.assign(this.view, { x: 0, y: 0, width, height });
    if (width === this.width && height === this.height) return;
    this.dispose();
    for (const one of [this, ...this.textures, ...(this.depth ? [this.depth] : [])]) Object.assign(one, { width, height });
  }
}

type Numbers = Float32Array | Int16Array | Uint16Array | Uint32Array | Uint8Array;

/** A list of numbers that goes to the chip as it is. */
export class List {
  /** What has to be sent again. */
  changes: { from: number; count: number }[] = [];

  /** So many numbers belong together. `steady` ones hardly ever change. */
  constructor(public array: Numbers, readonly size: number, readonly steady = false) {}

  /** Tells that these numbers are new. */
  change(from = 0, count = this.array.length - from): void {
    const last = this.changes.at(-1);
    if (last && from >= last.from && from <= last.from + last.count) last.count = Math.max(last.count, from + count - last.from);
    else this.changes.push({ from, count });
  }
}

/** Numbers that many shaders read, like the uniform block of this name in them. */
export class Block {
  readonly list: List;
  constructor(readonly name: string, array: Float32Array | Uint8Array) {
    this.list = new List(array, 1);
  }
}

/** All that a vertex can know. Each has the same place in every program, so that a shape can be drawn with any of them. */
const NAMES = ["position", "normal", "rest", "code", "gap", "colour", "uv", "aTile"] as const;
export type Name = (typeof NAMES)[number];
export type Lists = Partial<Record<Name, List>>;

/** Triangles or points. Without lists the shader finds places for them by their numbers. */
export class Shape {
  isShown = true;
  /** So many times it is drawn, each with the next tile. */
  tiles = 0;

  /** `count` corners or points are drawn. */
  constructor(public count: number, readonly lists: Lists = {}, readonly index: List | null = null, readonly kind: "triangles" | "points" | "lines" = "triangles") {}
}

interface Vector { readonly x: number; readonly y: number; readonly z?: number; readonly w?: number }
interface Matrix { readonly elements: readonly number[] }
export type Value = number | boolean | null | Texture | Vector | Matrix | ArrayLike<number> | readonly Vector[];
/** Whoever changes one knows what it holds: a `Value`. */
export type Uniforms = Record<string, { value: any }>;

export interface ShaderOptions {
  readonly vertex: string;
  readonly fragment: string;
  readonly uniforms: Uniforms;
  readonly defines?: Readonly<Record<string, number>>;
  readonly blocks?: readonly Block[];
  /** Which side of a surface shows. For a shader, the one that shows is always the front. */
  readonly side?: "front" | "back" | "both";
  readonly blend?: keyof typeof BLENDS;
  /** Whether it is hidden by what is nearer, or by what is farther. */
  readonly depth?: "nearest" | "farthest" | "none";
}

const ADD = 0x8006, MAX = 0x8008, ZERO = 0, ONE = 1, SOURCE = 0x0300, REST = /* ONE_MINUS_SRC_ALPHA */ 0x0303;
/** How a colour comes over one that is there: the equation, and what both are multiplied with, for the colour and for alpha. */
const BLENDS = {
  adds: [ADD, ONE, ONE, ONE, ONE],
  /** Keeps the larger number. */
  most: [MAX, ONE, ONE, ONE, ONE],
  covers: [ADD, ONE, REST, ONE, REST],
  /** Light that takes its share off the alpha below it. */
  glows: [ADD, ONE, REST, ZERO, REST],
  dims: [ADD, ZERO, SOURCE, ZERO, SOURCE],
} as const;

export class Shader {
  /** All that has to be set for it besides its numbers. */
  readonly mode: string;
  constructor(readonly options: ShaderOptions) {
    const { side = "front", blend, depth = "nearest" } = options;
    this.mode = `${side} ${blend} ${depth}`;
  }
}

interface Place { readonly at: WebGLUniformLocation; readonly name: string; readonly type: number; readonly numbers: Told }

/** A pair of compiled shaders. Those with the same text share one. */
export class Program {
  /** What can be told to it, or null before its first use. */
  places: Place[] | null = null;
  samplers: { readonly name: string; readonly cube: boolean }[] = [];
  isBroken = false;
  private isThere = false;
  constructor(private readonly gl: WebGL2RenderingContext, readonly handle: WebGLProgram, private readonly done: number | undefined) {}

  /** Whether the compiler has finished with it. Whoever uses it earlier waits, and so does everybody else who uses the chip. */
  isReady(): boolean {
    return (this.isThere ||= this.done === undefined || this.gl.getProgramParameter(this.handle, this.done) === true);
  }
}

type Told = Float32Array | Int32Array;
/** Whether a number that was put into a list is another one than before. */
let isOther = false;
function put(into: Told, at: number, number: number): number {
  const before = into[at];
  into[at] = number;
  if (into[at] !== before) isOther = true;
  return at + 1;
}
function putVector(into: Told, at: number, { x, y, z, w }: Vector): number {
  let next = put(into, put(into, at, x), y);
  if (z !== undefined) next = put(into, next, z);
  return w === undefined ? next : put(into, next, w);
}
/** Writes the numbers of a value into a list. Returns whether any of them has changed. The compiler can leave out the end of a list. */
function write(value: Value, into: Told): boolean {
  isOther = false;
  if (typeof value === "number" || typeof value === "boolean") put(into, 0, +value);
  else if ("elements" in value!) for (let i = 0; i < into.length; i++) put(into, i, value.elements[i]!);
  else if ("x" in value!) putVector(into, 0, value);
  else {
    const list = value as ArrayLike<number | Vector>;
    for (let i = 0, at = 0; i < list.length && at < into.length; i++) {
      const one = list[i]!;
      at = typeof one === "number" ? put(into, at, one) : putVector(into, at, one);
    }
  }
  return isOther;
}

export class Gpu {
  readonly gl: WebGL2RenderingContext;
  /** Programs in the order in which they were sent to the compiler. */
  readonly programs: Program[] = [];
  /** Whether nothing is drawn, and what would be needed is only sent to the compiler. */
  isSending = false;
  /** Whether all is seen in a mirror, which turns shapes inside out. */
  isMirrored = false;
  /** Where the picture is on the canvas. */
  screen = { x: 0, y: 0, width: 1, height: 1 };
  /** Told what the driver says about a program that it cannot make. */
  onFailure = (_says: string): void => {};

  private done: number | undefined;
  // What is on the chip.
  private textures = new WeakMap<Texture, WebGLTexture>();
  private targets = new WeakMap<Target, WebGLFramebuffer>();
  /** With as many bytes as have room in each. */
  private lists = new WeakMap<List, { readonly buffer: WebGLBuffer; room: number }>();
  private shapes = new WeakMap<Shape, WebGLVertexArrayObject>();
  private shaders = new WeakMap<Shader, Program>();
  private known = new Map<string, Program>();
  private blocks: Block[] = [];
  private readonly empty = { flat: new Texture(1, 1, { format: BYTES }), cube: new Texture(1, 1, { format: BYTES, cube: true }) };
  // What the chip was told last.
  private bound: (WebGLTexture | null)[] = [];
  private frame: WebGLFramebuffer | null = null;
  private program: Program | null = null;
  private mode = "";
  private isCut = false;

  constructor(canvas: HTMLCanvasElement) {
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => {
      this.programs.length = 0;
      Object.assign(this, { textures: new WeakMap(), targets: new WeakMap(), lists: new WeakMap(), shapes: new WeakMap(), shaders: new WeakMap(), known: new Map(), blocks: [] });
      this.begin();
    });
    const gl = canvas.getContext("webgl2", { alpha: true, depth: false, stencil: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL 2");
    this.gl = gl;
    this.begin();
  }

  private begin(): void {
    const { gl } = this;
    for (const name of ["EXT_color_buffer_float", "EXT_color_buffer_half_float", "EXT_texture_filter_anisotropic"]) gl.getExtension(name);
    this.done = (gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null)?.COMPLETION_STATUS_KHR;
    this.bound = [];
    this.frame = this.program = null;
    this.mode = "";
    this.isCut = false;
  }

  // What is drawn into.

  /** From now on into all of this one, or onto the page. A cube has sides, and with `copy` it can be a smaller copy of it. */
  into(target: Target | null, side = 0, copy = 0): void {
    const { gl } = this;
    this.aim(target && (this.targets.get(target) ?? this.makeTarget(target)));
    this.cut(null);
    if (target?.texture.options.cube) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + side, this.textures.get(target.texture)!, copy);
    const { x, y, width, height } = target?.view ?? this.screen;
    gl.viewport(x, y, width >> copy, height >> copy);
  }

  private aim(frame: WebGLFramebuffer | null): void {
    if (frame !== this.frame) this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, (this.frame = frame));
  }

  /** Black, with this alpha, and with nothing nearer than this depth. */
  clear(target: Target, alpha: number, depth = 1): void {
    const { gl } = this;
    this.into(target);
    gl.clearColor(0, 0, 0, alpha);
    gl.clearDepth(depth);
    // It clears only what may be drawn.
    gl.depthMask(true);
    this.mode = "";
    gl.clear(target.hides ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT);
  }

  /** Only these pixels change until the next `into`, counted from the lower left. */
  cut(area: Required<Vector> | null): void {
    const { gl } = this;
    if (this.isCut !== !!area) (this.isCut = !!area) ? gl.enable(gl.SCISSOR_TEST) : gl.disable(gl.SCISSOR_TEST);
    if (area) gl.scissor(area.x, area.y, area.z, area.w);
  }

  /** Makes the smaller copies of what was drawn. */
  shrink({ texture }: Target): void {
    if (this.isSending) return;
    this.bind(texture, 0);
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.generateMipmap(this.kindOf(texture));
  }

  private makeTarget(target: Target): WebGLFramebuffer {
    const { gl, targets } = this, { textures, depth, width, height } = target, frame = gl.createFramebuffer();
    let hidden: WebGLRenderbuffer | null = null;
    targets.set(target, frame);
    const handles = textures.map((one) => this.makeTexture(one)), far = depth && this.makeTexture(depth);
    this.aim(frame);
    handles.forEach((handle, i) => target.texture.options.cube || gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, handle, 0));
    if (textures.length > 1) gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, far, 0);
    else if (target.hides) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, (hidden = gl.createRenderbuffer()));
      gl.renderbufferStorage(gl.RENDERBUFFER, DEPTHS[0], width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, hidden);
    }
    target.dispose = () => {
      // What was made before a loss is gone already.
      if (targets !== this.targets || !targets.delete(target)) return;
      if (this.frame === frame) this.aim(null);
      gl.deleteFramebuffer(frame);
      gl.deleteRenderbuffer(hidden);
      for (const one of depth ? [...textures, depth] : textures) {
        gl.deleteTexture(this.textures.get(one) ?? null);
        this.textures.delete(one);
      }
    };
    return frame;
  }

  // Textures.

  private kindOf({ options: { cube } }: Texture): number {
    return cube ? this.gl.TEXTURE_CUBE_MAP : this.gl.TEXTURE_2D;
  }

  private makeTexture(texture: Texture, unit = 0): WebGLTexture {
    const { gl } = this, { width, height, options: { format, filter = "nearest", repeats, reads, halvings = Infinity } } = texture, kind = this.kindOf(texture);
    const before = this.textures.get(texture), handle = gl.createTexture();
    if (before) gl.deleteTexture(before);
    this.textures.set(texture, handle);
    Object.assign(texture, { isNew: texture.data !== null, isResized: false });
    this.hold(kind, handle, unit);
    const near = filter === "nearest" ? gl.NEAREST : gl.LINEAR, wrap = repeats ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    for (const [name, value] of [[gl.TEXTURE_MAG_FILTER, near], [gl.TEXTURE_MIN_FILTER, filter === "copies" ? gl.LINEAR_MIPMAP_LINEAR : near], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]] as const)
      gl.texParameteri(kind, name, value);
    const flat = reads && gl.getExtension("EXT_texture_filter_anisotropic");
    if (flat) gl.texParameterf(kind, flat.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(reads, gl.getParameter(flat.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    gl.texStorage2D(kind, filter === "copies" ? 1 + Math.min(halvings, Math.floor(Math.log2(Math.max(width, height)))) : 1, format[0], width, height);
    return handle;
  }

  /** Lets shaders read it from this unit. The others keep what they have, since they can be for the same draw. */
  private bind(texture: Texture, unit: number): void {
    const known = this.textures.get(texture), handle = known && !texture.isResized ? known : this.makeTexture(texture, unit);
    if (this.bound[unit] !== handle || texture.isNew) this.hold(this.kindOf(texture), handle, unit);
    if (texture.isNew) this.send(texture);
  }

  private hold(kind: number, handle: WebGLTexture, unit: number): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(kind, (this.bound[unit] = handle));
  }

  /** Fills the texture that is held. */
  private send(texture: Texture): void {
    const { gl } = this, { data, width, height, options: { format: [, outside, type], filter } } = texture;
    texture.isNew = false;
    if (ArrayBuffer.isView(data)) return gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, outside, type, data);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, outside, type, data!);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (filter === "copies") gl.generateMipmap(gl.TEXTURE_2D);
  }

  // Programs.

  private programOf(shader: Shader): Program {
    const known = this.shaders.get(shader), program = known ?? this.compile(shader.options);
    if (!known) this.shaders.set(shader, program);
    return program;
  }

  private compile({ vertex, fragment, defines = {} }: ShaderOptions): Program {
    const { gl } = this, head = `#version 300 es\n${Object.entries(defines).map(([name, value]) => `#define ${name} ${value}\n`).join("")}`;
    const text = head + vertex + head + fragment, known = this.known.get(text);
    if (known) return known;
    const program = new Program(gl, gl.createProgram(), this.done);
    for (const [kind, body] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, head + body);
      gl.compileShader(shader);
      gl.attachShader(program.handle, shader);
    }
    NAMES.forEach((name, i) => gl.bindAttribLocation(program.handle, i, name));
    gl.linkProgram(program.handle);
    this.known.set(text, program);
    this.programs.push(program);
    return program;
  }

  /** Asks what can be told to a program, which waits for the compiler. Returns whether it can be used. */
  private look(program: Program, { blocks = [] }: ShaderOptions): boolean {
    const { gl } = this, { handle } = program;
    program.places = [];
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      program.isBroken = true;
      const says = [gl.getProgramInfoLog(handle), ...(gl.getAttachedShaders(handle) ?? []).map((shader) => gl.getShaderInfoLog(shader))];
      if (!gl.isContextLost()) this.onFailure(says.map((text) => text?.trim()).filter(Boolean).join("\n") || "A program did not link.");
      return false;
    }
    for (const shader of gl.getAttachedShaders(handle) ?? []) gl.deleteShader(shader);
    this.use(program);
    for (let i = 0, count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number; i < count; i++) {
      const { name: whole, type, size } = gl.getActiveUniform(handle, i)!, name = whole.replace("[0]", ""), at = gl.getUniformLocation(handle, whole);
      // Those of a block have none.
      if (!at) continue;
      if (type === gl.SAMPLER_2D || type === gl.SAMPLER_CUBE) gl.uniform1i(at, program.samplers.push({ name, cube: type === gl.SAMPLER_CUBE }) - 1);
      else program.places.push({ at, name, type, numbers: new ([gl.INT, gl.BOOL, gl.INT_VEC2].includes(type as 0x1404) ? Int32Array : Float32Array)(size * this.sizeOf(type)) });
    }
    for (const block of blocks) {
      const at = gl.getUniformBlockIndex(handle, block.name);
      if (at !== gl.INVALID_INDEX) gl.uniformBlockBinding(handle, at, this.pointOf(block));
    }
    return true;
  }

  private sizeOf(type: number): number {
    const { gl } = this;
    return { [gl.FLOAT_VEC2]: 2, [gl.INT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4, [gl.FLOAT_MAT3]: 9, [gl.FLOAT_MAT4]: 16 }[type] ?? 1;
  }

  private use(program: Program): void {
    if (program !== this.program) this.gl.useProgram((this.program = program).handle);
  }

  /** Each block has a point of its own, where all programs find it. */
  private pointOf(block: Block): number {
    const known = this.blocks.indexOf(block), { gl } = this;
    if (known >= 0) return known;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, this.blocks.length, this.sendList(block.list, gl.UNIFORM_BUFFER));
    return this.blocks.push(block) - 1;
  }

  private tell({ places, samplers }: Program, { uniforms, blocks = [] }: ShaderOptions): void {
    const { gl } = this;
    for (const { at, name, type, numbers } of places!) {
      // A program begins with zeros, like the list.
      if (!write(uniforms[name]!.value as Value, numbers)) continue;
      if (type === gl.FLOAT) gl.uniform1fv(at, numbers);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, numbers);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, numbers);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, numbers);
      else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, numbers);
      else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, numbers);
      else if (type === gl.INT_VEC2) gl.uniform2iv(at, numbers);
      else gl.uniform1iv(at, numbers);
    }
    samplers.forEach(({ name, cube }, unit) => this.bind((uniforms[name]!.value as Texture | null) ?? this.empty[cube ? "cube" : "flat"], unit));
    for (const { list } of blocks) if (list.changes.length > 0) this.sendList(list, gl.UNIFORM_BUFFER);
  }

  // Shapes.

  /** Brings what is there up to date, and leaves it bound if that was needed. */
  private sendList(list: List, kind: number): WebGLBuffer {
    const { gl } = this, { array, changes, steady } = list, known = this.lists.get(list);
    if (known && changes.length === 0) return known.buffer;
    const made = known ?? { buffer: gl.createBuffer(), room: 0 };
    if (!known) this.lists.set(list, made);
    gl.bindBuffer(kind, made.buffer);
    if (made.room !== array.byteLength) gl.bufferData(kind, array, steady ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW), (made.room = array.byteLength);
    else for (const { from, count } of changes) gl.bufferSubData(kind, from * array.BYTES_PER_ELEMENT, array, from, count);
    list.changes = [];
    return made.buffer;
  }

  private bindShape(shape: Shape): void {
    const { gl } = this, { lists, index } = shape, known = this.shapes.get(shape), points = known ?? gl.createVertexArray();
    if (!known) this.shapes.set(shape, points);
    gl.bindVertexArray(points);
    NAMES.forEach((name, place) => {
      const list = lists[name];
      if (!list) return;
      const buffer = this.sendList(list, gl.ARRAY_BUFFER);
      if (known) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const type = list.array instanceof Float32Array ? gl.FLOAT : list.array instanceof Int16Array ? gl.SHORT : gl.UNSIGNED_SHORT;
      gl.enableVertexAttribArray(place);
      // Directions come as whole numbers for parts of 1.
      gl.vertexAttribPointer(place, list.size, type, type === gl.SHORT, 0, 0);
      if (name === "aTile") gl.vertexAttribDivisor(place, 1);
    });
    if (!index) return;
    const buffer = this.sendList(index, gl.ELEMENT_ARRAY_BUFFER);
    if (!known) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
  }

  private setMode({ mode, options: { side = "front", blend, depth = "nearest" } }: Shader): void {
    const { gl } = this, key = `${mode}${this.isMirrored}`;
    if (key === this.mode) return;
    this.mode = key;
    side === "both" ? gl.disable(gl.CULL_FACE) : gl.enable(gl.CULL_FACE);
    gl.frontFace((side === "back") !== this.isMirrored ? gl.CW : gl.CCW);
    if (blend) {
      const [equation, from, to, fromAlpha, toAlpha] = BLENDS[blend];
      gl.enable(gl.BLEND);
      gl.blendEquation(equation);
      gl.blendFuncSeparate(from, to, fromAlpha, toAlpha);
    } else gl.disable(gl.BLEND);
    depth === "none" ? gl.disable(gl.DEPTH_TEST) : gl.enable(gl.DEPTH_TEST);
    gl.depthMask(depth !== "none");
    gl.depthFunc(depth === "farthest" ? gl.GREATER : gl.LEQUAL);
  }

  draw(shader: Shader, shape: Shape): void {
    const { gl } = this, program = this.programOf(shader), { count, index, kind: what, tiles } = shape;
    if (this.isSending || !shape.isShown || count === 0) return;
    if (program.isBroken || (!program.places && !this.look(program, shader.options))) return;
    this.use(program);
    this.tell(program, shader.options);
    this.setMode(shader);
    this.bindShape(shape);
    const kind = what === "points" ? gl.POINTS : what === "lines" ? gl.LINES : gl.TRIANGLES;
    if (index) gl.drawElements(kind, count, index.array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    else if (shape.lists.aTile) gl.drawArraysInstanced(kind, 0, count, tiles);
    else gl.drawArrays(kind, 0, count);
  }
}
