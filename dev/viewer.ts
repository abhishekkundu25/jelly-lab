import { Camera } from "../src/core/camera.ts";
import { Matrix4, Vector3 } from "../src/core/vector.ts";
import { BYTES, Gpu, List, Shader, Shape, Target, type Lists } from "../src/render/gl.ts";
import { SCREEN } from "../src/render/passes.ts";

const VERTEX = `
precision highp float;
in vec3 position;
in vec3 normal;
in vec3 colour;
out vec3 vPlace;
out vec3 vNormal;
out vec3 vColour;
uniform mat4 uTogether;
void main() {
  vPlace = position;
  vNormal = normal;
  vColour = colour;
  gl_Position = uTogether * vec4(position, 1.0);
}`;
/** One sun and a sky, and a highlight that shows every dent. */
const FRAGMENT = `
precision highp float;
in vec3 vPlace;
in vec3 vNormal;
in vec3 vColour;
out vec4 outColor;
uniform vec3 uEye;
uniform float uGloss;
uniform bool uFlat;
void main() {
#ifdef LINES
  outColor = vec4(vColour, 1.0);
#else
  vec3 n = normalize(uFlat ? cross(dFdx(vPlace), dFdy(vPlace)) : vNormal), eye = normalize(uEye - vPlace), sun = normalize(vec3(3.0, 5.0, 2.0));
  n *= sign(dot(n, eye)) < 0.0 && uFlat ? -1.0 : 1.0;
  vec3 c = vColour * (0.35 + 0.25 * n.y + 0.7 * max(dot(n, sun), 0.0));
  float shine = pow(max(dot(n, normalize(sun + eye)), 0.0), 2.0 / max(uGloss * uGloss, 1e-3));
  float strip = smoothstep(0.86, 0.9, dot(reflect(-eye, n), normalize(vec3(-6.0, 5.0, 4.0))));
  outColor = vec4(sqrt(c + 0.5 * shine + 0.25 * strip), 1.0);
#endif
}`;

/** Puts the picture on the page, over a plain colour. */
const SHOW = {
  vertex: "void main() { gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }",
  fragment: "precision highp float; uniform sampler2D uPicture; uniform vec3 uGround; out vec4 outColor; void main() { vec4 c = texelFetch(uPicture, ivec2(gl_FragCoord.xy), 0); outColor = vec4(mix(uGround, c.rgb, c.a), 1.0); }",
};

export interface Solid {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Three numbers for each corner, or for all. */
  readonly colour: ArrayLike<number>;
  readonly indices: Uint32Array;
}

/** Shows jelly as plain solids, for pages that look at shapes and at movement. */
export class Viewer {
  readonly canvas = document.createElement("canvas");
  private readonly gpu: Gpu;
  private readonly picture: Target;
  private readonly page: Shader;
  private readonly shapes = new Map<unknown, { readonly shape: Shape; readonly lists: Lists }>();
  private readonly uniforms = { uTogether: { value: new Matrix4() }, uEye: { value: new Vector3() }, uGloss: { value: 0.18 }, uFlat: { value: false } };
  private readonly solid = new Shader({ vertex: VERTEX, fragment: FRAGMENT, uniforms: this.uniforms, side: "both" });
  private readonly lines = new Shader({ vertex: VERTEX, fragment: FRAGMENT, uniforms: this.uniforms, defines: { LINES: 1 } });

  constructor(readonly camera: Camera, ground: Vector3, { gloss = 0.18, isFlat = false } = {}) {
    const width = Math.round(innerWidth * devicePixelRatio), height = Math.round(innerHeight * devicePixelRatio);
    Object.assign(this.canvas, { width, height });
    this.canvas.style.cssText = "display:block;width:100vw;height:100vh";
    document.body.prepend(this.canvas);
    this.gpu = new Gpu(this.canvas);
    this.gpu.screen = { x: 0, y: 0, width, height };
    this.picture = new Target(width, height, { format: BYTES, depth: "hides" });
    this.page = new Shader({ ...SHOW, uniforms: { uPicture: { value: this.picture.texture }, uGround: { value: ground } }, depth: "none" });
    this.uniforms.uGloss.value = gloss;
    this.uniforms.uFlat.value = isFlat;
  }

  /** Shows a solid from now on, or as it is by now. */
  show(name: unknown, { position, normal, colour, indices }: Solid): void {
    const known = this.shapes.get(name);
    if (!known) {
      const all = colour.length === position.length ? Float32Array.from(colour) : Float32Array.from(position, (_, i) => colour[i % 3]!);
      const lists = { position: new List(position, 3), normal: new List(normal, 3), colour: new List(all, 3, true) };
      return void this.shapes.set(name, { shape: new Shape(indices.length, lists, new List(indices, 1, true)), lists });
    }
    known.lists.position!.change();
    known.lists.normal!.change();
  }
  /** Pairs of points. */
  showLines(name: unknown, points: readonly number[], colour: readonly [number, number, number]): void {
    const position = new Float32Array(points), lists = { position: new List(position, 3, true), colour: new List(Float32Array.from(position, (_, i) => colour[i % 3]!), 3, true) };
    this.shapes.set(name, { shape: new Shape(points.length / 3, lists, null, "lines"), lists });
  }
  hide(name: unknown): void {
    this.shapes.delete(name);
  }

  draw(): void {
    const { gpu, uniforms, camera } = this;
    uniforms.uTogether.value.multiplyMatrices(camera.projection, camera.view);
    uniforms.uEye.value.copy(camera.position);
    gpu.clear(this.picture, 0);
    for (const { shape } of this.shapes.values()) gpu.draw(shape.kind === "lines" ? this.lines : this.solid, shape);
    gpu.into(null);
    gpu.draw(this.page, SCREEN);
  }
}

/** Which way each corner faces, worked out from the triangles around it. */
export function facing(position: Float32Array, indices: Uint32Array, out: Float32Array): void {
  out.fill(0);
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()] as const;
  for (let i = 0; i < indices.length; i += 3) {
    const at = [3 * indices[i]!, 3 * indices[i + 1]!, 3 * indices[i + 2]!] as const;
    b.fromArray(position, at[1]);
    n.crossVectors(c.fromArray(position, at[2]).sub(b), a.fromArray(position, at[0]).sub(b));
    for (const o of at) (out[o]! += n.x), (out[o + 1]! += n.y), (out[o + 2]! += n.z);
  }
  for (let o = 0; o < out.length; o += 3) n.fromArray(out, o).normalize().writeTo(out, o);
}
