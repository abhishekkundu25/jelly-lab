import * as THREE from "three";
import common from "./shaders/common.glsl?raw";
import fullscreenVertex from "./shaders/fullscreen.vert.glsl?raw";
import { FLAVOURS } from "./flavours";

/** Number of small lights in table.glsl. */
const GLOWS = 2;

export type Uniforms = Record<string, THREE.IUniform>;

interface ShaderOptions extends Omit<THREE.ShaderMaterialParameters, "vertexShader" | "fragmentShader" | "uniforms"> {
  vertex: string;
  fragment: string;
  uniforms: Uniforms;
}

export function shader({ vertex, fragment, uniforms, defines, ...rest }: ShaderOptions): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: vertex,
    fragmentShader: `${common}\n${fragment}`,
    uniforms,
    defines: { FLAVOURS: FLAVOURS.length, GLOWS, ...defines },
    blending: THREE.NoBlending,
    ...rest,
  });
}

const screenCamera = new THREE.Camera();

function attributeless(count: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setDrawRange(0, count);
  return geometry;
}

/** Draws a full-screen triangle. */
export class ScreenPass {
  readonly material: THREE.RawShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly geometry = attributeless(3);

  constructor(fragment: string, readonly uniforms: Uniforms) {
    this.material = shader({ vertex: fullscreenVertex, fragment, uniforms, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, face = 0): void {
    renderer.setRenderTarget(target, face);
    renderer.render(this.scene, screenCamera);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Draws points whose place is computed from gl_VertexID. */
export class PointPass {
  private readonly scene = new THREE.Scene();
  private readonly geometry = attributeless(0);

  constructor(readonly material: THREE.RawShaderMaterial) {
    const points = new THREE.Points(this.geometry, material);
    points.frustumCulled = false;
    this.scene.add(points);
  }

  get uniforms(): Uniforms {
    return this.material.uniforms;
  }

  setCount(count: number): void {
    this.geometry.setDrawRange(0, count);
  }

  draw(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.scene, screenCamera);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export function floatTarget(width: number, height: number, options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
    ...options,
  });
}

export function clear(
  renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, alpha: number, depth = 1,
): void {
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, alpha);
  renderer.state.buffers.depth.setClear(depth);
  renderer.clear(true, target.depthBuffer, false);
  renderer.state.buffers.depth.setClear(1);
}
