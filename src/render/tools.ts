import * as THREE from "three";
import type { Vec3 } from "../core/types";
import { Grinder } from "./grinder";

export type ToolVisual =
  | { type: "none" }
  | { type: "finger"; position: Vec3; radius: number; pressed: boolean }
  /** `edge` is the middle of the cutting edge, the handle extends along -along, and `rise` points from edge to spine. */
  | { type: "knife"; edge: Vec3; along: Vec3; rise: Vec3; length: number }
  | { type: "hammer"; position: Vec3; swing: number }
  | { type: "spatula"; position: Vec3; yaw: number };

const UP = new THREE.Vector3(0, 1, 0);

function woodTexture(light: string, dark: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1024;
  const context = canvas.getContext("2d")!;
  context.fillStyle = light;
  context.fillRect(0, 0, 256, 1024);
  context.strokeStyle = dark;
  for (let i = 0; i < 150; i++) {
    const x = Math.random() * 256;
    const bend = 10 * (Math.random() - 0.5);
    context.globalAlpha = 0.05 + 0.16 * Math.random();
    context.lineWidth = 0.6 + 2.4 * Math.random();
    context.beginPath();
    context.moveTo(x, -10);
    context.bezierCurveTo(x + bend, 340, x - bend, 680, x + bend * 0.5, 1034);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function brushedTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#a6a6a6";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const shade = 110 + 130 * Math.random();
    context.fillStyle = `rgba(${shade},${shade},${shade},0.22)`;
    context.fillRect(Math.random() * 512, 0, 0.6 + Math.random(), 512);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Colour of a used steel blade over its length and height: grind line, bright edge, fine scratches. */
function bladeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 512;
  const context = canvas.getContext("2d")!;
  const face = context.createLinearGradient(0, 0, 0, 512);
  const stops: [number, string][] = [[0, "#8f9294"], [0.08, "#d2d5d7"], [0.3, "#b9bdc0"], [0.55, "#92979b"], [0.72, "#6f7478"], [0.735, "#c9cdd0"], [0.86, "#a4a9ad"], [0.915, "#8a8f93"], [0.925, "#f4f6f7"], [1, "#ffffff"]];
  for (const [at, colour] of stops) face.addColorStop(at, colour);
  context.fillStyle = face;
  context.fillRect(0, 0, 2048, 512);
  const sheen = context.createLinearGradient(0, 0, 2048, 260);
  for (const [at, strength] of [[0, 0.25], [0.22, 0], [0.34, 0.3], [0.45, 0.02], [0.7, 0.2], [0.82, 0], [1, 0.3]] as const) sheen.addColorStop(at, `rgba(20,24,28,${strength})`);
  context.fillStyle = sheen;
  context.fillRect(0, 0, 2048, 512);
  for (let i = 0; i < 5200; i++) {
    const shade = Math.random() < 0.5 ? 30 : 255;
    context.fillStyle = `rgba(${shade},${shade},${shade},${0.05 * Math.random()})`;
    context.fillRect(Math.random() * 2048, Math.random() * 512 - 160, 0.7 + Math.random(), 120 + 260 * Math.random());
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Straight cutting edge on y = 0 from x = -0.5 to 0.5, spine curving down to the tip at +x. */
function bladeGeometry(length: number): THREE.BufferGeometry {
  const COLUMNS = 72, ROWS = 20;
  const height = 0.62, thickness = 0.026;
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const side of [1, -1]) {
    const base = positions.length / 3;
    for (let c = 0; c <= COLUMNS; c++) {
      const u = c / COLUMNS;
      const drop = Math.max(0, (u - 0.62) / 0.38);
      const top = height * (1 - 0.06 * u) * Math.sqrt(Math.max(1 - drop ** 2.4, 0.0004));
      for (let r = 0; r <= ROWS; r++) {
        const v = (r / ROWS) ** 1.6;
        const y = v * top;
        const bevel = Math.min(1, y / 0.05);
        const half = 0.5 * thickness * (0.12 * bevel + 0.88 * Math.min(1, y / 0.42)) * (1 - 0.5 * drop);
        positions.push((u - 0.5) * length, y, side * half);
        // The faces are ground slightly hollow. Real geometry this thin would reflect as one flat tone.
        const lean = y < 0.05 ? -0.42 : -0.26 + 0.3 * Math.min(1, y / 0.55);
        const norm = Math.hypot(lean, 1);
        normals.push(0, lean / norm, side / norm);
        uvs.push(u, y / height);
      }
    }
    for (let c = 0; c < COLUMNS; c++) {
      for (let r = 0; r < ROWS; r++) {
        const a = base + c * (ROWS + 1) + r, b = a + ROWS + 1;
        if (side > 0) indices.push(a, b, a + 1, b, b + 1, a + 1);
        else indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const back = (COLUMNS + 1) * (ROWS + 1);
  for (let c = 0; c < COLUMNS; c++) {
    const a = c * (ROWS + 1) + ROWS, b = a + ROWS + 1;
    indices.push(a, b, a + back, b, b + back, a + back);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** Tapered bar with rounded cross-section, along +y from 0 to `length`. */
function grip(length: number, width: number, depth: number, swell: number): THREE.BufferGeometry {
  const geometry = new THREE.CapsuleGeometry(0.5, 1, 14, 32, 24);
  const p = geometry.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 1) / 2;
    const cap = Math.min(1, Math.min(t, 1 - t) * 11);
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x, z) || 1;
    const round = Math.sqrt(1 - (1 - cap) ** 2);
    const shape = round * (1 + swell * Math.sin(Math.PI * t) - 0.12 * t);
    p.setXYZ(i, (x / r) * 0.5 * width * shape * (r > 1e-3 ? 1 : 0), t * length, (z / r) * 0.5 * depth * shape * (r > 1e-3 ? 1 : 0));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Unit sphere below that flows into a slightly narrower sleeve above. */
function fingertipGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * 1.75;
    profile.push(new THREE.Vector2(Math.sin(a), -Math.cos(a)));
  }
  for (const [x, y] of [[0.955, 0.4], [0.92, 0.7], [0.885, 1.1], [0.86, 1.45], [0.82, 1.56], [0.74, 1.61], [0, 1.62]]) profile.push(new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, 56);
}

function plateGeometry(): THREE.BufferGeometry {
  const w = 0.42, l = 0.62, r = 0.12;
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, l);
  shape.lineTo(w - r, l);
  shape.quadraticCurveTo(w, l, w, l - r);
  shape.lineTo(w * 0.86, -l + 0.2);
  shape.quadraticCurveTo(w * 0.8, -l, 0.14, -l - 0.05);
  shape.lineTo(-0.14, -l - 0.05);
  shape.quadraticCurveTo(-w * 0.8, -l, -w * 0.86, -l + 0.2);
  shape.lineTo(-w, l - r);
  shape.quadraticCurveTo(-w, l, -w + r, l);
  for (const x of [-0.17, 0, 0.17]) {
    const slot = new THREE.Path();
    slot.absarc(x, 0.3, 0.032, 0, Math.PI, false);
    slot.absarc(x, -0.25, 0.032, Math.PI, 2 * Math.PI, false);
    shape.holes.push(slot);
  }
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 16 });
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position!;
  const normal = geometry.attributes.normal!;
  // Slightly dished, so that it mirrors a gradient and not one flat tone.
  for (let i = 0; i < normal.count; i++) {
    if (normal.getY(i) < 0.9) continue;
    const dished = new THREE.Vector3(position.getX(i) * -0.5, 1, position.getZ(i) * -0.45).normalize();
    normal.setXYZ(i, dished.x, dished.y, dished.z);
  }
  return geometry;
}

export class Tools {
  readonly scene = new THREE.Scene();
  readonly grinder = new Grinder();
  /** The small lights of table.glsl, for the things in this scene. */
  readonly lights = [new THREE.PointLight(0, 0), new THREE.PointLight(0, 0)] as const;
  private readonly finger = new THREE.Group();
  private readonly fingertip: THREE.Mesh;
  private readonly knife = new THREE.Group();
  private readonly blade: THREE.Mesh;
  private readonly knifeHandle = new THREE.Group();
  private readonly hammer = new THREE.Group();
  private readonly spatula = new THREE.Group();
  private bladeLength = 0;
  private readonly textures: THREE.Texture[] = [];

  constructor(environment: THREE.Texture) {
    this.scene.environment = environment;
    const beech = woodTexture("#d3a772", "#7d4d22");
    const walnut = woodTexture("#4a2e1d", "#170b05");
    const brushed = brushedTexture();
    const ground = bladeTexture();
    this.textures.push(beech, walnut, brushed, ground);
    const polished = new THREE.MeshPhysicalMaterial({ color: 0xf0f3f5, map: brushed, metalness: 1, roughness: 0.24 });
    const steel = new THREE.MeshPhysicalMaterial({ color: 0xcfd1d3, metalness: 1, roughness: 0.24 });
    const dark = new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 });
    const pale = new THREE.MeshPhysicalMaterial({ map: beech, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.4 });
    const silicone = new THREE.MeshPhysicalMaterial({ color: 0xe9c6b4, roughness: 0.46, sheen: 0.6, sheenRoughness: 0.5, sheenColor: 0xffe6d8, clearcoat: 0.15, clearcoatRoughness: 0.45 });
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) => {
      const object = new THREE.Mesh(geometry, material);
      parent.add(object);
      return object;
    };

    this.fingertip = mesh(fingertipGeometry(), silicone, this.finger);
    mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.26, 40).translate(0, 1.7, 0), steel, this.finger);
    mesh(grip(11, 1.15, 1.15, 0.12).translate(0, 1.75, 0), pale, this.finger);

    const blade = new THREE.MeshPhysicalMaterial({ map: ground, metalness: 1, roughness: 0.16 });
    this.blade = mesh(new THREE.BufferGeometry(), blade, this.knife);
    this.knife.add(this.knifeHandle);
    mesh(new THREE.BoxGeometry(0.12, 0.3, 0.075).translate(-0.05, 0.44, 0), steel, this.knifeHandle);
    mesh(grip(1.55, 0.27, 0.16, 0.1).rotateZ(Math.PI / 2).translate(-0.09, 0.44, 0), dark, this.knifeHandle);
    for (const x of [-0.4, -0.8, -1.2]) {
      mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.172, 20).rotateX(Math.PI / 2).translate(x, 0.44, 0), steel, this.knifeHandle);
    }

    const head = new THREE.LatheGeometry([[0, 0], [0.33, 0], [0.365, 0.015], [0.38, 0.05], [0.395, 0.45], [0.38, 0.85], [0.365, 0.885], [0.33, 0.9], [0, 0.9]].map(([x, y]) => new THREE.Vector2(x, y)), 56);
    mesh(head, pale, this.hammer);
    mesh(grip(3.4, 0.2, 0.16, 0.15).rotateX(Math.PI / 2).translate(0, 0.45, -0.46), pale, this.hammer);

    mesh(plateGeometry(), polished, this.spatula);
    const neck = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.012, 0.55), new THREE.Vector3(0, 0.03, 0.8), new THREE.Vector3(0, 0.3, 1.08), new THREE.Vector3(0, 0.75, 1.5)]);
    mesh(new THREE.TubeGeometry(neck, 32, 0.035, 12), steel, this.spatula);
    mesh(grip(1.9, 0.2, 0.15, 0.12).rotateX(0.82).translate(0, 0.7, 1.45), dark, this.spatula);
    this.scene.add(this.finger, this.knife, this.hammer, this.spatula, this.grinder.group, ...this.lights);
    this.set({ type: "none" });
  }

  /** Whether anything of the scene shows. */
  get present(): boolean {
    return this.scene.children.some((object) => object.visible && object instanceof THREE.Group);
  }

  /** Where the things that show are. */
  *boxes(): Iterable<THREE.Box3> {
    for (const group of [this.finger, this.knife, this.hammer, this.spatula, this.grinder.group])
      if (group.visible) yield new THREE.Box3().setFromObject(group);
  }

  get inHand(): boolean {
    return [this.finger, this.knife, this.hammer, this.spatula].some((group) => group.visible);
  }

  set(tool: ToolVisual): void {
    this.finger.visible = tool.type === "finger";
    this.knife.visible = tool.type === "knife";
    this.hammer.visible = tool.type === "hammer";
    this.spatula.visible = tool.type === "spatula";
    if (tool.type === "finger") {
      this.finger.position.set(...tool.position);
      this.finger.scale.setScalar(tool.radius);
      this.finger.rotation.set(0.32, 0, -0.3);
      this.fingertip.scale.set(tool.pressed ? 1.04 : 1, tool.pressed ? 0.95 : 1, tool.pressed ? 1.04 : 1);
    } else if (tool.type === "knife") {
      this.setBlade(tool.length);
      const along = new THREE.Vector3(...tool.along);
      const rise = new THREE.Vector3(...tool.rise);
      const normal = new THREE.Vector3().crossVectors(along, rise);
      this.knife.matrixAutoUpdate = false;
      this.knife.matrix.makeBasis(along, rise, normal).setPosition(...tool.edge);
    } else if (tool.type === "hammer") {
      const lift = 1 - tool.swing;
      this.hammer.rotation.order = "YXZ";
      this.hammer.rotation.set(-0.95 * lift, 0.65, 0);
      this.hammer.position.set(...tool.position).addScaledVector(UP, 0.75 * lift);
    } else if (tool.type === "spatula") {
      this.spatula.position.set(...tool.position);
      this.spatula.rotation.y = tool.yaw;
    }
  }

  /** Only to have every material drawn once. */
  showAll(): void {
    this.setBlade(1);
    for (const group of [this.finger, this.knife, this.hammer, this.spatula]) group.visible = true;
  }

  private setBlade(length: number): void {
    if (length === this.bladeLength) return;
    this.bladeLength = length;
    this.blade.geometry.dispose();
    this.blade.geometry = bladeGeometry(length);
    this.knifeHandle.position.x = -length / 2;
  }

  dispose(): void {
    this.grinder.dispose();
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    for (const texture of this.textures) texture.dispose();
  }
}
